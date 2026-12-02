"""가변 CityPool의 수용량·정리·health·namespace 격리를 검사하는 기능"""
import copy
import itertools
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.http import HttpError
from god import main
from god.game import Game, GameConfig
from god.kubernetes import CityPool, KubernetesAPI, NAMESPACE, OWNER_LABEL, validate_namespace
from god.simulation import GodService
from test_god_kubernetes import FakeAPI, city_request


class VariablePoolTests(unittest.TestCase):
    def test_counts_ids_selectors_and_cleanup(self):
        for n in (5, 6, 7):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request)
            pool.start(1, n)
            self.assertEqual(set(pool.urls), set(range(1, n + 1)))
            for kind in ("pods", "services"):
                self.assertEqual(sum(k == kind for k, _ in api.objects), n)
            for city, url in pool.urls.items():
                name = url.removeprefix("http://").split(":")[0]
                pod = api.objects["pods", name]
                env = pod["spec"]["containers"][0]["env"]
                self.assertEqual(env[0], {"name": "CITY_ID", "value": str(city)})
                # LLM 설정은 값 없이 Secret 참조만 넣고, Secret이 없어도 Pod가 뜨도록 optional로 둔다.
                # City(engine/city/ai.py)가 읽는 LLM 설정 전부
                self.assertEqual([e["name"] for e in env[1:]], ["LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL", "LLM_JSON_MODE",
                                                                "LLM_REASONING_EFFORT", "LLM_TIMEOUT"])
                for e in env[1:]:
                    self.assertNotIn("value", e)
                    self.assertEqual(e["valueFrom"]["secretKeyRef"],
                                     {"name": "city-llm", "key": e["name"], "optional": True})
                self.assertEqual(pod["metadata"]["namespace"], NAMESPACE)
                self.assertEqual(api.objects["services", name]["spec"]["selector"][OWNER_LABEL], pool.owner)
            pool.cleanup()
            self.assertFalse(api.objects)
            self.assertFalse(pool.resources)
            self.assertFalse(pool.urls)

    def test_direct_invalid_input_never_cleans_existing_resources(self):
        api = FakeAPI()
        pool = CityPool(api, "city:test", transport=city_request)
        pool.start(1, 7)
        before = copy.deepcopy(api.objects), copy.deepcopy(pool.urls), len(api.calls)
        for value in (None, True, False, "6", 6.0, 0, 4, 8, [], {}):
            with self.subTest(value=value), self.assertRaises(ValueError):
                pool.start(2, value)
            self.assertEqual((api.objects, pool.urls, len(api.calls)), before)
        for game_id in (None, True, "2", 0):
            with self.assertRaises(ValueError):
                pool.start(game_id, 5)
            self.assertEqual((api.objects, pool.urls, len(api.calls)), before)

    def test_run_kind_names_annotation_and_three_city_minimum(self):
        """실험용 Pool은 run- 이름으로 3~7개를 만들고, 게임용은 기존대로 5개 미만을 거부한다."""
        for n in (3, 4, 7):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request, kind="run")
            pool.start(9, n)
            self.assertEqual(set(pool.urls), set(range(1, n + 1)))
            for (kind, name), obj in api.objects.items():
                self.assertTrue(name.startswith(f"run-{pool.owner[:12]}-city-"))
                self.assertEqual(obj["metadata"]["annotations"], {"byzantine-engine/run-id": "9"})
            pool.cleanup()
            self.assertFalse(api.objects)
        for kind, values in (("run", (2, 8)), ("game", (3, 4))):
            pool = CityPool(FakeAPI(), "city:test", transport=city_request, kind=kind)
            for value in values:
                with self.subTest(kind=kind, value=value), self.assertRaisesRegex(ValueError, "n_cities"):
                    pool.start(1, value)
        with self.assertRaisesRegex(ValueError, "kind"):
            CityPool(FakeAPI(), "city:test", kind="experiment")

    def test_creation_failure_and_lost_response_clean_every_count(self):
        for n in (5, 6, 7):
            for failure in (1, 2, 2 * n):
                api = FakeAPI()
                api.fail_create = failure
                pool = CityPool(api, "city:test", transport=city_request)
                with self.assertRaises(RuntimeError):
                    pool.start(1, n)
                self.assertFalse(api.objects)
                self.assertFalse(pool.resources)
                self.assertFalse(pool.urls)

    def test_ready_and_wrong_health_failures_clean_six_and_seven(self):
        for n, ready in itertools.product((6, 7), (True, False)):
            api = FakeAPI()
            api.ready = ready
            pool = CityPool(api, "city:test", timeout=.001,
                            transport=lambda *a, **k: {"ok": True, "city": 999})
            with patch("god.kubernetes.time.sleep"), self.assertRaises(RuntimeError):
                pool.start(1, n)
            self.assertFalse(api.objects)
            self.assertFalse(pool.resources)

    def test_failed_deletion_retains_tracking_and_blocks_replacement(self):
        for n in (6, 7):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request)
            pool.start(1, n)
            api.fail_delete = True
            with self.assertRaises(RuntimeError):
                pool.start(2, 5)
            self.assertEqual(api.creates, 2 * n)
            self.assertEqual(len(pool.resources), 2 * n)
            api.fail_delete = False
            pool.start(2, 5)
            self.assertEqual(len(api.objects), 10)
            pool.cleanup()

    def test_foreign_namespace_and_owner_are_never_deleted(self):
        for field, value in (("namespace", "default"), ("owner", "another-game")):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request)
            pool.start(1, 7)
            key = next(iter(api.objects))
            meta = api.objects[key]["metadata"]
            if field == "namespace":
                meta[field] = value
            else:
                meta["labels"][OWNER_LABEL] = value
            with self.assertRaisesRegex(RuntimeError, "Refusing to delete foreign"):
                pool.cleanup()
            self.assertEqual(set(api.objects), {key})
            self.assertFalse(any(m == "DELETE" and (k, name) == key for m, k, name, _ in api.calls))

    def test_uid_precondition_prevents_deleting_replaced_object(self):
        api = FakeAPI()
        pool = CityPool(api, "city:test", transport=city_request)
        pool.start(1, 7)
        def replaced(method, kind, name="", body=None):
            if method == "DELETE":
                api.objects[kind, name]["metadata"]["uid"] = "replacement"
            return api(method, kind, name, body)
        pool.api = replaced
        with self.assertRaisesRegex(RuntimeError, "UID conflict"):
            pool.cleanup()
        self.assertEqual(len(api.objects), 14)
        self.assertEqual(len(pool.resources), 14)

    def test_dedicated_namespace_validation_and_api_body_guard(self):
        namespace = "byzantine-engine-pool-test"
        self.assertEqual(validate_namespace(namespace), namespace)
        for invalid in ("default", "kube-system", "other", "byzantine-engine-../default", "byzantine-engine-A", "byzantine-engine-" + "a" * 60):
            with self.assertRaises(ValueError):
                validate_namespace(invalid)
        with patch("god.kubernetes.ssl.create_default_context"):
            api = KubernetesAPI(namespace)
        with self.assertRaisesRegex(ValueError, "namespace mismatch"):
            api("POST", "pods", body={"metadata": {"namespace": "default"}})
        fake = FakeAPI()
        pool = CityPool(fake, "city:test", transport=city_request, namespace=namespace)
        pool.start(1, 6)
        self.assertTrue(all(o["metadata"]["namespace"] == namespace for o in fake.objects.values()))
        pool.cleanup()


class VariableRuntimeTests(unittest.TestCase):
    def test_full_dynamic_matrix_matches_fixed_and_cleans(self):
        for n, m, limit in itertools.product((5, 6, 7), (1, 2), (1, 7, 20)):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request)
            body = {"game_id": 1, "seed": 42, "player": "bot", "citizen_type": "majority",
                    "n_cities": n, "mafia_count": m, "max_turns": limit}
            reference = Game(*GameConfig.parse(body))
            with patch.object(main, "city_pool", pool), patch.object(main, "game", None), patch.object(main, "service", GodService(city_request)), patch.object(main, "request", city_request):
                self.assertEqual(main.health(None), {"ok": True, "cities": {}})
                self.assertEqual(main.start_game(body), reference.state())
                self.assertEqual(main.health(None), {"ok": True, "cities": {c: True for c in range(1, n + 1)}})
                for t in range(1, limit + 1):
                    req = {"turn": t, "claims": {}}
                    expected = reference.play(req, lambda c, r: city_request("POST", "", r))
                    self.assertEqual(main.play_turn(req, "1"), expected)
                    self.assertEqual(len(api.objects), 0 if t == limit else 2 * n)
                self.assertEqual(main.health(None), {"ok": True, "cities": {}})
                self.assertEqual(main.get_game(None, "1"), reference.state())

    def test_runtime_capacity_rejection_preserves_game_and_pool(self):
        api = FakeAPI()
        pool = CityPool(api, "city:test", transport=city_request, max_cities=6)
        with patch.object(main, "city_pool", pool), patch.object(main, "game", None):
            main.start_game({"game_id": 1, "n_cities": 6})
            old, objects, calls = main.game, copy.deepcopy(api.objects), len(api.calls)
            for n, status in ((7, 503), (8, 422), (False, 422)):
                with self.assertRaises(HttpError) as e:
                    main.start_game({"game_id": 2, "n_cities": n})
                self.assertEqual(e.exception.status, status)
                self.assertIs(main.game, old)
                self.assertEqual(api.objects, objects)
                self.assertEqual(len(api.calls), calls)

    def test_replacement_caught_and_transport_failure_clean_actual_counts(self):
        for n in (5, 6, 7):
            api = FakeAPI()
            pool = CityPool(api, "city:test", transport=city_request)
            with patch.object(main, "city_pool", pool), patch.object(main, "game", None), patch.object(main, "service", GodService(city_request)):
                main.start_game({"game_id": 1, "n_cities": n, "player": "bot"})
                first = set(api.objects)
                main.start_game({"game_id": 2, "n_cities": n, "player": "bot"})
                self.assertTrue(first.isdisjoint(api.objects))
                def caught(url, req, timeout):
                    return {"decision": "stay", "suspicion": {k: 100 if int(k) == main.game.player else 0 for k in req["suspicion"]}, "reason": None}
                with patch.object(main.service, "_post", side_effect=caught):
                    self.assertEqual(main.play_turn({"turn": 1, "claims": {}}, "2")["end_reason"], "caught")
                self.assertFalse(api.objects)
                main.start_game({"game_id": 3, "n_cities": n, "player": "bot"})
                with patch.object(main.service, "_post", side_effect=OSError("offline")), self.assertRaises(RuntimeError):
                    main.play_turn({"turn": 1, "claims": {}}, "3")
                self.assertIsNone(main.game)
                self.assertFalse(api.objects)

    def test_health_reports_wrong_city_and_seven_city_failure(self):
        pool = CityPool(FakeAPI(), "city:test", transport=city_request)
        pool.start(1, 7)
        def unhealthy(method, url, **kw):
            if url == pool.urls[7] + "/health":
                raise OSError("offline")
            if url == pool.urls[6] + "/health":
                return {"ok": True, "city": 5}
            return city_request(method, url, **kw)
        with patch.object(main, "city_pool", pool), patch.object(main, "request", unhealthy):
            health = main.health(None)
        self.assertEqual(health, {"ok": True, "cities": {c: c <= 5 for c in range(1, 8)}})


if __name__ == "__main__":
    unittest.main()
