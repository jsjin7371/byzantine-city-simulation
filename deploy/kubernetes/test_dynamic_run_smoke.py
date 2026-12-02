"""동적 Kubernetes 실험 smoke의 도시 수·저장 턴 판정을 검사하는 기능"""
import contextlib
import copy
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
from test_god_kubernetes import FakeAPI, RunTransport

spec = importlib.util.spec_from_file_location("dynamic_run_smoke", Path(__file__).parent / "dynamic/run_smoke.py")
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class Receiver(RunTransport):
    """God이 보낸 턴을 실험 ID별로 모아 두는 테스트용 api"""

    def __init__(self):
        super().__init__()
        self.stored = {}

    def __call__(self, method, url, data=None, timeout=1):
        if "/internal/experiments/" in url:
            self.stored.setdefault(int(url.split("/")[-2]), []).append(copy.deepcopy(data))
        return super().__call__(method, url, data, timeout)


class DynamicRunSmokeTests(unittest.TestCase):
    def run_smoke(self, counts, fault=None):
        api, receiver = FakeAPI(), Receiver()
        pool = CityPool(api, "city:test", transport=receiver, kind="run")

        def transport(method, url, data=None, timeout=1):
            if url.endswith("/run"):
                return main.run(data)
            turns = receiver.stored.get(int(url.split("/")[-2]), [])
            if fault == "missing":
                turns = turns[:-1]
            return {"turns": turns}

        with patch.object(main, "run_pool", pool), patch.object(main, "service", GodService(receiver)), \
                patch("god.simulation.N_CITIES", 7), patch.object(smoke, "request", transport), \
                contextlib.redirect_stdout(io.StringIO()):
            result = smoke.run(counts, first_id=1)
        self.assertFalse(api.objects)
        return result

    def test_three_and_seven_cities(self):
        self.assertTrue(self.run_smoke([3, 7]))

    def test_missing_turn_is_rejected(self):
        with self.assertRaisesRegex(RuntimeError, "unexpected turns"):
            self.run_smoke([3], fault="missing")


if __name__ == "__main__":
    unittest.main()
