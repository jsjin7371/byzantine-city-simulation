"""웹 실험(/run)이 실험마다 City를 만들어 모든 턴 결과를 api로 보내는지 검사하는 기능

God Pod 안에서 실행한다. 결과는 God의 API_URL(검사에서는 테스트용 수신기)에서 다시 읽어 확인한다.
예) kubectl exec -i deployment/god -- python - 3 7 < run_smoke.py
"""
import os
import sys
import time

from common.http import request

GOD_URL = "http://god:8000"


def run(counts, turns=5, first_id=None):
    """도시 수마다 실험을 하나씩 실행하고 저장된 턴을 확인하는 기능"""
    api_url = os.getenv("API_URL", "http://api:8000").rstrip("/")
    # God은 한 번 시도한 실험 ID를 다시 받지 않으므로 다시 실행해도 겹치지 않게 시각으로 시작한다.
    first_id = int(time.time()) if first_id is None else first_id
    for offset, n in enumerate(counts):
        experiment_id = first_id + offset
        body = {"experiment_id": experiment_id, "turns": turns, "n_cities": n, "byzantine_count": 1, "seed": 42}
        reply = request("POST", GOD_URL + "/run", body, timeout=300)
        if reply != {"ok": True}:
            raise RuntimeError(f"experiment {experiment_id} failed: {reply}")
        stored = request("GET", f"{api_url}/experiments/{experiment_id}/turns", timeout=10)["turns"]
        if ([t["turn"] for t in stored] != list(range(1, turns + 1))
                or any([c["city"] for c in t["cities"]] != list(range(1, n + 1)) for t in stored)):
            raise RuntimeError(f"experiment {experiment_id} stored unexpected turns")
        print(f"Dynamic Kubernetes run smoke passed: experiment {experiment_id}, {n} cities, {turns} turns stored")
    return True


if __name__ == "__main__":
    run([int(arg) for arg in sys.argv[1:]] or [3, 7])
