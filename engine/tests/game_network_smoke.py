"""고정 City 환경의 가변 게임 HTTP 통신과 반복 실행을 검사하는 기능"""
import argparse
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path.cwd()))

from common.http import request


def run(n_cities, max_turns=7, mafia_count=1, game_id=100, transport=request):
    """규칙 기반 게임을 두 번 실행해 전체 결과의 재현성을 검사하는 기능"""
    url = "http://god:8000"
    health = transport("GET", url + "/health", timeout=30)
    if health.get("ok") is not True or any(health.get("cities", {}).get(str(c)) is not True
                                          for c in range(1, n_cities + 1)):
        raise RuntimeError("City health mismatch")
    runs = []
    for _ in range(2):
        initial = transport("POST", url + "/games", {
            "game_id": game_id, "n_cities": n_cities, "mafia_count": mafia_count,
            "max_turns": max_turns, "player": "bot", "citizen_type": "majority", "seed": 42,
        }, timeout=180)
        if (initial["config"]["n_cities"] != n_cities or initial["turn"] != 0
                or set(initial["roles"]) != {str(c) for c in range(1, n_cities + 1)}):
            raise RuntimeError("Initial state mismatch")
        results = []
        for t in range(1, max_turns + 1):
            result = transport("POST", url + f"/games/{game_id}/turns", {"turn": t, "claims": {}}, timeout=30)
            citizens = [c for c in result["cities"] if c["role"] == "citizen"]
            answer = {"danger": "evacuate", "safe": "stay"}[initial["truth"]]
            if (result["turn"] != t or result["truth"] != initial["truth"]
                    or [c["city"] for c in result["cities"]] != list(range(1, n_cities + 1))
                    or len(citizens) != n_cities - mafia_count
                    or result["accuracy"] != sum(c["decision"] == answer for c in citizens) / len(citizens)
                    or result["game_over"] is not (t == max_turns)):
                raise RuntimeError(f"Invalid game turn {t}")
            results.append(result)
        final = transport("GET", url + f"/games/{game_id}")
        if (final["turn"] != max_turns or final["game_over"] is not True
                or final["end_reason"] != "turns_done" or final["outcome"] != results[-1]["outcome"]):
            raise RuntimeError("Final state mismatch")
        runs.append(results)
    if runs[0] != runs[1]:
        raise RuntimeError("Rule game seed reproduction mismatch")
    digest = hashlib.sha256(json.dumps(runs[0], sort_keys=True).encode()).hexdigest()
    print(f"Game HTTP smoke passed: cities={n_cities}, mafia={mafia_count}, turns={max_turns}, sha256={digest}")
    return runs[0]


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--n-cities", type=int, nargs="+", choices=(5, 6, 7), default=[5])
    parser.add_argument("--turns", type=int, nargs="+", choices=range(1, 21), default=[7])
    args = parser.parse_args()
    for n in args.n_cities:
        for m in (1, 2):
            for turns in args.turns:
                run(n, turns, m)
