"""동적 Kubernetes smoke의 가변 도시 수·종료·health 판정을 검사하는 기능"""
import contextlib
import importlib.util
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "engine"), str(ROOT / "engine/tests")]
from god import main
from god.kubernetes import CityPool
from god.simulation import GodService
from test_god_kubernetes import FakeAPI, city_request

spec = importlib.util.spec_from_file_location("dynamic_smoke", Path(__file__).parent / "dynamic/game_smoke.py")
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class DynamicSmokeTests(unittest.TestCase):
    def run_smoke(self, n, limit, fault=None):
        api = FakeAPI()
        pool = CityPool(api, "city:test", transport=city_request)
        def transport(method, url, data=None, timeout=1):
            if url.endswith("/health"):
                result = main.health(None)
                result["cities"] = {str(c): v for c, v in result["cities"].items()}
                if fault == "health" and result["cities"]:
                    result["cities"][str(n)] = False
                return result
            if method == "POST":
                result = main.play_turn(data, "1")
                if fault == "accuracy":
                    result["accuracy"] = -1
                return result
            return main.get_game(None, "1")
        with patch.object(main, "game", None), patch.object(main, "city_pool", pool), patch.object(main, "service", GodService(city_request)), patch.object(main, "request", city_request), patch.object(smoke, "request", transport):
            main.start_game({"game_id": 1, "n_cities": n, "max_turns": limit, "player": "bot", "citizen_type": "majority", "seed": 42})
            with contextlib.redirect_stdout(io.StringIO()):
                result = smoke.run()
            self.assertFalse(api.objects)
            return result

    def test_five_six_seven_and_configured_turns(self):
        for n in (5, 6, 7):
            for limit in (1, 7, 20):
                with self.subTest(n=n, limit=limit):
                    self.assertEqual(len(self.run_smoke(n, limit)), limit)

    def test_unhealthy_extra_city_and_wrong_accuracy_are_rejected(self):
        for fault in ("health", "accuracy"):
            with self.subTest(fault=fault), self.assertRaises(RuntimeError):
                self.run_smoke(7, 1, fault)


if __name__ == "__main__":
    unittest.main()
