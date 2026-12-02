"""게임별 도시 수·실행 수용량과 기존 규칙을 검사하는 기능"""
import copy
import io
import itertools
import json
import os
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from city import ai
from city.logic import game_turn
from common import http
from common.http import HttpError
from god import main
from god.game import GameConfig
from god.simulation import DECISION_OF, GodService
from god_helpers import running_server
from test_god_game import new_game, play, fixed_city, claims_for
from test_god_kubernetes import FakeAPI, city_request
from god.kubernetes import CityPool


class CityCountRules(unittest.TestCase):
    def test_strict_configuration_and_roles(self):
        self.assertEqual(GameConfig().n_cities, 5)
        for n, m in itertools.product((5, 6, 7), (1, 2)):
            g = new_game(n_cities=n, mafia_count=m)
            self.assertEqual(set(g.roles), set(range(1, n + 1)))
            self.assertEqual(len(g.citizens), n - m)
            self.assertEqual(list(g.roles.values()).count("colleague"), m - 1)
            self.assertEqual(g.state()["config"]["n_cities"], n)
            for c in g.citizens:
                self.assertEqual(set(g.suspicion[c]), {str(o) for o in g.roles if o != c})
        for v in (None, True, False, 5.0, "5", 0, 4, 8, 10**100, [], {}, float("nan")):
            for construct in (lambda: GameConfig(n_cities=v),
                              lambda: GameConfig.parse({"game_id": 1, "n_cities": v})):
                with self.subTest(value=v), self.assertRaises(HttpError) as e:
                    construct()
                self.assertEqual(e.exception.status, 422)
        for m in (None, True, 1.0, "1", 0, 3, 4):
            with self.subTest(mafia=m), self.assertRaises(HttpError):
                GameConfig(n_cities=7, mafia_count=m)

    def test_omitted_count_matches_explicit_default(self):
        for kind, connection in itertools.product(("majority", "wary"), ("all", "ring")):
            a = new_game(citizen_type=kind, connection=connection)
            b = new_game(n_cities=5, citizen_type=kind, connection=connection)
            while not a.game_over:
                self.assertEqual(play(a, fixed_city()), play(b, fixed_city()))
            self.assertEqual(a.state(), b.state())

    def test_connections_and_previous_turn_snapshot(self):
        for n, connection in itertools.product((5, 6, 7), ("all", "ring")):
            g = new_game(n_cities=n, connection=connection)
            expected = (set(range(1, n + 1)) - {g.player} if connection == "all" else
                        {(g.player - 2) % n + 1, g.player % n + 1})
            self.assertEqual(g.receivers(), {str(c) for c in expected if c in g.citizens})
            first = play(g, fixed_city(decision=lambda c, r: "evacuate" if c % 2 else "stay"))
            prev = {r["city"]: r["decision"] for r in first["cities"]}
            city = fixed_city(decision=lambda c, r: "stay")
            play(g, city)
            for c, req in city.calls:
                expected = (set(g.roles) - {c} if connection == "all" else {(c - 2) % n + 1, c % n + 1})
                self.assertEqual(set(req["received"]), {str(x) for x in expected})
                for sender, msg in req["received"].items():
                    if int(sender) in g.citizens:
                        self.assertEqual(msg["claim"], prev[int(sender)])
                self.assertEqual(set(req), {"turn", "hint", "received", "shared", "suspicion"})
                self.assertEqual(req["hint"], first["next_hints"][str(c)])

    def test_sharing_modes_and_only_participant_contradictions(self):
        for n, mode in itertools.product((5, 6, 7), ("all", "pairs", "none")):
            g = new_game(n_cities=n, share_mode=mode, share_pairs=100)
            announced = copy.deepcopy(g.pairs)
            claims = {str(c): {"claim": "stay" if i % 2 else "evacuate"} for i, c in enumerate(g.citizens)}
            city = fixed_city()
            result = play(g, city, claims)
            expected = list(itertools.combinations(g.citizens, 2)) if mode != "none" else []
            self.assertEqual({tuple(s["pair"]) for s in result["sharing"]}, set(expected))
            self.assertEqual([s["pair"] for s in result["sharing"]], announced)
            for share in result["sharing"]:
                a, b = map(str, share["pair"])
                self.assertEqual(bool(share["contradictions"]), claims[a] != claims[b])
                self.assertTrue(all(x["city"] == g.player for x in share["contradictions"]))
            for c, req in city.calls:
                self.assertEqual(req["shared"], [s for s in result["sharing"] if c in s["pair"]])

    def test_majority_threshold_and_caught_priority(self):
        for n, m in itertools.product((5, 6, 7), (1, 2)):
            for votes in ((n - m) // 2, (n - m) // 2 + 1):
                g = new_game(n_cities=n, mafia_count=m, max_turns=1)
                targets = {c: g.player if i < votes else g.citizens[(i + 1) % len(g.citizens)]
                           for i, c in enumerate(g.citizens)}
                city = fixed_city(suspicion=lambda c, req: {k: 100 if int(k) == targets[c] else 0 for k in req["suspicion"]})
                r = play(g, city)
                self.assertEqual(set(r["vote"]["ballots"]), {str(c) for c in g.citizens})
                caught = votes * 2 > len(g.citizens)
                self.assertEqual(r["vote"]["caught"], caught)
                self.assertEqual(r["end_reason"], "caught" if caught else "turns_done")
                if not caught:
                    self.assertIsNone(r["vote"]["accused"])

    def test_citizen_accusation_does_not_remove_city(self):
        for n in (5, 6, 7):
            g = new_game(n_cities=n)
            target = g.citizens[0]
            def suspicion(c, req):
                other = target if c != target else g.player
                return {k: 100 if int(k) == other else 0 for k in req["suspicion"]}
            result = play(g, fixed_city(suspicion=suspicion))
            self.assertEqual(result["vote"]["accused"], target)
            self.assertFalse(result["game_over"])
            self.assertIn(target, g.citizens)

    def test_tied_votes_stay_valid_and_seeded(self):
        for n, m in itertools.product((5, 6, 7), (1, 2)):
            def run():
                g = new_game(n_cities=n, mafia_count=m)
                r = play(g, fixed_city(suspicion=lambda c, req: dict.fromkeys(req["suspicion"], 60)))
                for c, target in r["vote"]["ballots"].items():
                    self.assertNotEqual(int(c), target)
                    self.assertIn(target, g.roles)
                return r
            self.assertEqual(run(), run())

    def test_city_turn_matrix_outcomes_and_accuracy(self):
        for n, m, limit in itertools.product((5, 6, 7), (1, 2), (1, 7, 20)):
            count = n - m
            for wrong_count in (0, count // 2, count // 2 + 1, count):
                g = new_game(n_cities=n, mafia_count=m, max_turns=limit, citizen_type="majority")
                wrong = set(g.citizens[:wrong_count])
                answer = DECISION_OF[g.truth]
                city = fixed_city(decision=lambda c, req: ("stay" if answer == "evacuate" else "evacuate") if c in wrong else answer)
                for t in range(1, limit + 1):
                    r = play(g, city)
                    self.assertEqual(r["game_over"], t == limit)
                self.assertEqual(len(city.calls), count * limit)
                self.assertEqual(len(r["cities"]), n)
                self.assertAlmostEqual(r["accuracy"], (count - wrong_count) / count)
                expected = "perfect_win" if wrong_count == count else "win" if wrong_count * 2 > count else "loss"
                self.assertEqual((r["outcome"], r["end_reason"]), (expected, "turns_done"))
                with self.assertRaises(HttpError):
                    play(g, city)

    def test_rule_city_seed_reproducibility_and_independent_counts(self):
        def city(c, req):
            d, s, r = game_turn(req["hint"], req["received"], req["shared"], req["suspicion"])
            return {"decision": d, "suspicion": s, "reason": r}
        for n, kind, connection, seed in itertools.product((5, 6, 7), ("wary", "majority"), ("all", "ring"), (1, 42)):
            a = new_game(n_cities=n, citizen_type=kind, connection=connection, seed=seed)
            b = new_game(n_cities=n, citizen_type=kind, connection=connection, seed=seed)
            while not a.game_over:
                self.assertEqual(play(a, city), play(b, city))
        a, b = new_game(n_cities=5), new_game(n_cities=7)
        play(a, fixed_city())
        self.assertEqual((len(a.roles), len(b.roles), b.turn), (5, 7, 0))


class CityCountRuntime(unittest.TestCase):
    def test_fixed_capacity_rejections_preserve_active_game(self):
        with patch.object(main, "game", None), patch.object(main, "city_pool", None), patch.object(main, "N_CITIES", 5):
            main.start_game({"game_id": 1})
            old = main.game
            for n, status in ((6, 503), (7, 503), (8, 422), (True, 422), (None, 422)):
                with self.assertRaises(HttpError) as e:
                    main.start_game({"game_id": 2, "n_cities": n})
                self.assertEqual(e.exception.status, status)
                self.assertIs(main.game, old)

    def test_fixed_seven_capacity_uses_only_requested_addresses(self):
        for n in (5, 6, 7):
            urls = []
            def transport(method, url, req, timeout=1):
                urls.append(url)
                return {"decision": "stay", "suspicion": None, "reason": None}
            with patch.object(main, "game", None), patch.object(main, "city_pool", None), patch.object(main, "N_CITIES", 7), patch.object(main, "service", GodService(transport)):
                main.start_game({"game_id": 1, "n_cities": n, "player": "bot", "citizen_type": "majority", "max_turns": 1})
                result = main.play_turn({"turn": 1, "claims": {}}, "1")
                self.assertEqual(set(urls), {f"http://city-{c}:8000/turn" for c in main.game.citizens})
                self.assertEqual(len(result["cities"]), n)

    def test_dynamic_rejections_do_not_touch_existing_resources(self):
        api = FakeAPI()
        pool = CityPool(api, "city:test", transport=city_request, max_cities=5)
        with patch.object(main, "game", None), patch.object(main, "city_pool", pool):
            main.start_game({"game_id": 1})
            old, resources, calls = main.game, copy.deepcopy(api.objects), len(api.calls)
            for n, status in ((6, 503), (7, 503), (4, 422), (5.0, 422)):
                with self.assertRaises(HttpError) as e:
                    main.start_game({"game_id": 2, "n_cities": n})
                self.assertEqual(e.exception.status, status)
                self.assertIs(main.game, old)
                self.assertEqual(api.objects, resources)
                self.assertEqual(len(api.calls), calls)

    def test_http_count_round_trip_and_status_contract(self):
        transport = GodService(lambda method, url, req, timeout=1: {"decision": "stay", "suspicion": None, "reason": None})
        with patch.object(main, "game", None), patch.object(main, "city_pool", None), patch.object(main, "N_CITIES", 7), patch.object(main, "service", transport), patch.object(http.BaseHTTPRequestHandler, "log_message"), patch.object(http.traceback, "print_exc"), running_server(main.GAME_ROUTES) as url:
            state = http.request("POST", url + "/games", {"game_id": 1, "n_cities": 7, "max_turns": 1, "citizen_type": "majority", "player": "bot"})
            self.assertEqual(state["config"]["n_cities"], 7)
            r = http.request("POST", url + "/games/1/turns", {"turn": 1, "claims": {}})
            self.assertEqual(len(r["cities"]), 7)
            self.assertEqual(http.request("GET", url + "/games/1")["config"]["n_cities"], 7)
            for n, capacity, status in ((None, 7, 422), (6, 5, 503), (7, 5, 503)):
                with patch.object(main, "N_CITIES", capacity), self.assertRaises(HTTPError) as error:
                    http.request("POST", url + "/games", {"game_id": 2, "n_cities": n})
                self.assertEqual(error.exception.code, status)
                error.exception.close()
                self.assertEqual(main.game.game_id, 1)


class CityCountAI(unittest.TestCase):
    def test_mock_api_city_keys_counts_and_private_inputs(self):
        for n, m, limit in itertools.product((5, 6, 7), (1, 2), (1, 7, 20)):
            g = new_game(n_cities=n, mafia_count=m, max_turns=limit, citizen_type="ai", player="bot", memory="full")
            seen = []
            def provider(req, **kw):
                messages = json.loads(req.data)["messages"]
                self.assertEqual([x["role"] for x in messages], ["system", "user"])
                user = messages[1]["content"]
                suspicion = json.loads(user.split("직전 내 의심도 (0~100): ")[1].split("\n")[0])
                self.assertEqual(len(suspicion), n - 1)
                self.assertNotIn("1~5", messages[0]["content"])
                for forbidden in ("next_hints", "roles", "truth", "past_hints", "다른 도시의 비공개", "주민응답표식"):
                    self.assertNotIn(forbidden, user)
                seen.append(messages)
                text = json.dumps({"decision": "stay", "suspicion": dict.fromkeys(suspicion, 0), "reason": "주민응답표식: 아직은 기다릴래."})
                return io.BytesIO(json.dumps({"choices": [{"message": {"content": text}, "finish_reason": "stop"}]}).encode())
            def city(c, req):
                self.assertEqual(set(req["suspicion"]), {str(o) for o in g.roles if o != c})
                self.assertEqual(req["hint"], g.hints[str(c)])
                self.assertEqual(req["shared"], [s for s in sharing if c in s["pair"]])
                d, s, r = ai.ai_turn(req["personality"], req["hint"], req["received"], req["shared"], req["suspicion"])
                return {"decision": d, "suspicion": s, "reason": r}
            # 봇은 각 시민에게 같은 주장을 하므로 공유 모순은 없다.
            with patch.dict(os.environ, {"LLM_API_KEY": "unit-test-placeholder", "LLM_MODEL": "test", "LLM_BASE_URL": "https://test.invalid/v1", "LLM_JSON_MODE": "none", "LLM_REASONING_EFFORT": "", "LLM_TIMEOUT": "30"}), patch.object(ai.urllib.request, "urlopen", side_effect=provider) as send, self.assertLogs(ai.log, "INFO") as logs:
                while not g.game_over:
                    sharing = [{"pair": p, "contradictions": []} for p in g.pairs]
                    play(g, city)
            self.assertEqual(send.call_count, (n - m) * limit)
            self.assertEqual(sum(r.ai_outcome == "success" for r in logs.records), (n - m) * limit)
            self.assertFalse(any(r.ai_outcome == "fallback" for r in logs.records))
            self.assertEqual(len({id(msg) for msg in seen}), len(seen))
            self.assertEqual(g.end_reason, "turns_done")

    def test_variable_city_fallback_keeps_rule_results(self):
        for n in (5, 6, 7):
            g = new_game(n_cities=n)
            req = {"hint": "danger", "received": {}, "shared": [], "suspicion": g.suspicion[g.citizens[0]]}
            with patch.object(ai.urllib.request, "urlopen", side_effect=AssertionError("외부 API 금지")):
                result = ai.ai_turn("suspicious", **req, llm=lambda _: "invalid")
            self.assertEqual(result[:2], game_turn(**req)[:2])


if __name__ == "__main__":
    unittest.main()
