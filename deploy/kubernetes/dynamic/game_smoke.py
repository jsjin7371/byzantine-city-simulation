"""이미 생성한 게임의 health·전체 턴·종료 상태를 검사하는 기능"""
from common.http import request
from god.game import TURNS, N


def run():
    """설정된 시민의 실제 HTTP 판단으로 모든 턴을 완료하는 기능"""
    url = "http://god:8000"
    initial = request("GET", url + "/games/1", timeout=10)
    if initial["turn"] != 0 or initial["config"]["citizen_type"] != "majority":
        raise RuntimeError("Create a fresh majority game 1 before running this script")
    n = initial["config"].get("n_cities", N)
    limit = initial["config"].get("max_turns", TURNS)
    if initial["config"]["player"] != "bot":
        raise RuntimeError("Smoke requires a bot player")
    health = request("GET", url + "/health", timeout=10)
    if health != {"ok": True, "cities": {str(c): True for c in range(1, n + 1)}}:
        raise RuntimeError(f"City health mismatch: {health}")
    results = []
    for turn in range(1, limit + 1):
        result = request("POST", url + "/games/1/turns", {"turn": turn, "claims": {}}, timeout=120)
        if (result["turn"] != turn or result["truth"] != initial["truth"]
                or sorted(c["city"] for c in result["cities"]) != list(range(1, n + 1))
                or result["game_over"] is not (turn == limit)):
            raise RuntimeError(f"Invalid turn {turn}: {result}")
        citizens = [c for c in result["cities"] if c["role"] == "citizen"]
        answer = {"danger": "evacuate", "safe": "stay"}[result["truth"]]
        if result["accuracy"] != sum(c["decision"] == answer for c in citizens) / len(citizens):
            raise RuntimeError("Incorrect citizen accuracy")
        results.append(result)
    final = request("GET", url + "/games/1", timeout=10)
    if not final["game_over"] or final["turn"] != limit or final["outcome"] != results[-1]["outcome"]:
        raise RuntimeError("Final state mismatch")
    if request("GET", url + "/health", timeout=10) != {"ok": True, "cities": {}}:
        raise RuntimeError("Dynamic City addresses remain after game completion")
    # 생성 이름을 제외한 전체 결과를 출력해 재생성 전후의 재현성을 비교한다.
    import hashlib
    import json
    digest = hashlib.sha256(json.dumps(results, sort_keys=True).encode()).hexdigest()
    print(f"Dynamic Kubernetes smoke passed: {n} cities, {limit} game turns; result sha256={digest}")

    return results


if __name__ == "__main__":
    run()
