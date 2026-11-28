"""City 중단 검사에서 전체 상태 조회 대기나 실험 재시도가 발생하지 않는지 확인한다."""
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from http.server import HTTPServer
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import network_smoke
from common import http
import network_receiver


class NetworkSmokeTests(unittest.TestCase):
    def test_stopped_city_check_skips_god_health_and_sends_run_once(self):
        """도시 중단 검사는 신 상태 조회를 건너뛰고 실험 요청을 한 번만 보낸다."""
        calls = []

        def request(method, url, data=None, timeout=1):
            calls.append((method, url))
            if url == "http://api:8000/health":
                return {"ok": True}
            if url == "http://god:8000/run":
                raw = json.dumps({"error": "experiment 8 failed; city 3 initialization: unavailable"}).encode()
                raise HTTPError(url, 500, "Internal Server Error", {}, io.BytesIO(raw))
            if url == "http://api:8000/experiments/8/turns":
                return {"turns": []}
            raise AssertionError(f"unexpected request: {method} {url}")

        with patch.object(sys, "argv", ["network_smoke.py", "--expect-city-down", "3"]), \
                patch.object(network_smoke, "request", request), patch("builtins.print"):
            network_smoke.main()
        self.assertEqual(calls, [("GET", "http://api:8000/health"), ("POST", "http://god:8000/run"),
                                 ("GET", "http://api:8000/experiments/8/turns")])

    def test_stopped_city_check_rejects_unexpected_success(self):
        """도시가 멈췄는데 실험이 성공하면 검사를 실패로 처리한다."""
        with patch.object(sys, "argv", ["network_smoke.py", "--expect-city-down", "3"]), \
                patch.object(network_smoke, "request", return_value={"ok": True}) as request:
            with self.assertRaisesRegex(RuntimeError, "expected initialization failure"):
                network_smoke.main()
        self.assertEqual(request.call_count, 2)


    def test_variable_experiment_script_and_game_script_against_rules(self):
        """확장 스크립트가 가변 City 응답·정확도·재현성을 검사하는 기능"""
        from god.game import Game, GameConfig
        from city.logic import game_turn
        import game_network_smoke

        game = None
        def transport(method, url, data=None, timeout=1):
            nonlocal game
            if url.endswith("/health"):
                return {"ok": True, "cities": {str(c): True for c in range(1, 8)}}
            if url.endswith("/games"):
                game = Game(*GameConfig.parse(data))
                return game.state()
            if method == "POST":
                def city(c, r):
                    d, s, reason = game_turn(r["hint"], r["received"], r["shared"], r["suspicion"])
                    return {"decision": d, "suspicion": s, "reason": reason}
                return game.play(data, city)
            return game.state()
        with patch("builtins.print"):
            for n in (5, 6, 7):
                self.assertEqual(len(game_network_smoke.run(n, 1, transport=transport)), 1)


class ReceiverCountTests(unittest.TestCase):
    def setUp(self):
        for target in (patch.object(network_receiver, "turns", {}), patch.object(network_receiver, "N_CITIES", 7),
                       patch.object(network_receiver.BaseHTTPRequestHandler, "log_message")):
            target.start()
            self.addCleanup(target.stop)
        self.server = HTTPServer(("127.0.0.1", 0), network_receiver.Handler)
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(self.stop, thread)
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def stop(self, thread):
        self.server.shutdown()
        self.server.server_close()
        thread.join(timeout=2)

    def body(self, n, turn=1):
        return {"turn": turn, "truth": "safe", "accuracy": 1,
                "cities": [{"city": c, "decision": "stay"} for c in range(1, n + 1)]}

    def test_three_through_seven_are_stored(self):
        for n in range(3, 8):
            self.assertEqual(http.request("POST", self.url + f"/internal/experiments/{n}/turns", self.body(n))["ok"], True)
            self.assertEqual(len(http.request("GET", self.url + f"/experiments/{n}/turns")["turns"][0]["cities"]), n)

    def test_bad_accuracy_ids_count_and_mid_experiment_changes_fail(self):
        path = self.url + "/internal/experiments/1/turns"
        http.request("POST", path, self.body(6))
        bad = [self.body(7, 2), self.body(8, 2), dict(self.body(6, 2), accuracy=.5)]
        ids = self.body(6, 2)
        ids["cities"][-1]["city"] = 1
        bad.append(ids)
        for body in bad:
            with self.assertRaises(HTTPError) as error:
                http.request("POST", path, body)
            self.assertEqual(error.exception.code, 422)
            error.exception.close()
        self.assertEqual(len(http.request("GET", self.url + "/experiments/1/turns")["turns"]), 1)


if __name__ == "__main__":
    unittest.main()
