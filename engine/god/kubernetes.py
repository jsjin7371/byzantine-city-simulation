"""전용 namespace에서 게임별 City Pod와 Service를 관리하는 기능"""
import json
import os
import re
from pathlib import Path
import ssl
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4

from common.http import request
from god.game import MAX_GAME_CITIES, N

NAMESPACE = "byzantine-engine-dynamic"
OWNER_LABEL = "byzantine-engine/run"
MANAGED_LABEL = "app.kubernetes.io/managed-by"
TOKEN_DIR = Path("/var/run/secrets/kubernetes.io/serviceaccount")
# AI 시민용 LLM 설정을 담은 Secret. City Pod가 직접 읽고 God은 값을 모른다.
# optional이라 Secret이 없으면 키 없이 떠서 City가 가짜 LLM을 쓴다 (Compose에서 .env를 비운 것과 같음).
LLM_SECRET = "city-llm"
LLM_ENV = ("LLM_API_KEY", "LLM_BASE_URL", "LLM_MODEL", "LLM_JSON_MODE", "LLM_REASONING_EFFORT", "LLM_TIMEOUT")
# 용도별 최소 도시 수. 이름 앞에도 붙인다. 게임은 기존대로 5개, 실험(/run)은 ring 이웃 조건인 3개부터.
MIN_CITIES = {"game": N, "run": 3}


def validate_namespace(namespace):
    """엔진 전용 namespace 이름만 허용하는 기능"""
    if (not isinstance(namespace, str) or len(namespace) > 63
            or re.fullmatch(r"byzantine-engine-[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", namespace) is None):
        raise ValueError("Kubernetes namespace must use the byzantine-engine- prefix")
    return namespace


class KubernetesAPI:
    """마운트된 ServiceAccount로 전용 namespace의 API를 호출하는 기능"""

    def __init__(self, namespace=NAMESPACE):
        self.namespace = validate_namespace(namespace)
        self.context = ssl.create_default_context(cafile=str(TOKEN_DIR / "ca.crt"))

    def __call__(self, method, kind, name="", body=None):
        """Pod와 Service에 한정해 JSON 요청을 보내는 기능"""
        if kind not in ("pods", "services"):
            raise ValueError("Unsupported Kubernetes resource")
        if body is not None and kind in ("pods", "services") and method == "POST":
            if body.get("metadata", {}).get("namespace") != self.namespace:
                raise ValueError("Kubernetes resource namespace mismatch")
        path = f"/api/v1/namespaces/{self.namespace}/{kind}" + (f"/{name}" if name else "")
        token = (TOKEN_DIR / "token").read_text().strip()
        req = Request("https://kubernetes.default.svc" + path, method=method,
                      data=None if body is None else json.dumps(body).encode(),
                      headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        try:
            with urlopen(req, context=self.context, timeout=5) as response:
                return json.load(response)
        except HTTPError as exc:
            status = exc.code
            exc.close()
            if status == 404 and method == "GET":
                return None
            raise RuntimeError(f"Kubernetes {method} {path}: HTTP {status}") from None


class CityPool:
    """한 게임(또는 실험)에 필요한 City의 생성·준비·삭제를 관리하는 기능"""

    def __init__(self, api, image, timeout=90, transport=request, max_cities=MAX_GAME_CITIES, namespace=NAMESPACE,
                 kind="game"):
        if type(max_cities) is not int or not N <= max_cities <= MAX_GAME_CITIES:
            raise ValueError(f"CITY_MAX_CITIES must be an integer in {N}..{MAX_GAME_CITIES}")
        if kind not in MIN_CITIES:
            raise ValueError("CityPool kind must be game or run")
        self.namespace = validate_namespace(namespace)
        self.kind, self.min_cities = kind, MIN_CITIES[kind]
        self.max_cities = max_cities
        self.api, self.image, self.timeout, self.transport = api, image, timeout, transport
        self.resources = []
        self.urls = {}
        self.owner = None

    def start(self, game_id, n_cities=N):
        """설정 검증 후 요청한 City의 생성·준비·health를 확인하는 기능"""
        if type(game_id) is not int or game_id < 1:
            raise ValueError("game_id must be an integer >= 1")
        if type(n_cities) is not int or not self.min_cities <= n_cities <= self.max_cities:
            raise ValueError(f"n_cities must be an integer in {self.min_cities}..{self.max_cities}")
        self.cleanup()
        self.owner = uuid4().hex
        labels = {MANAGED_LABEL: "god-dynamic", OWNER_LABEL: self.owner}
        try:
            for city in range(1, n_cities + 1):
                name = f"{self.kind}-{self.owner[:12]}-city-{city}"
                metadata = {"name": name, "namespace": self.namespace, "labels": labels,
                            "annotations": {f"byzantine-engine/{self.kind}-id": str(game_id)}}
                selector = {OWNER_LABEL: self.owner, "byzantine-engine/city": str(city)}
                service = {"apiVersion": "v1", "kind": "Service", "metadata": metadata,
                           "spec": {"selector": selector, "ports": [{"port": 8000, "targetPort": 8000}]}}
                pod = {"apiVersion": "v1", "kind": "Pod",
                       "metadata": {**metadata, "labels": {**labels, **selector}},
                       "spec": {"automountServiceAccountToken": False, "restartPolicy": "Never",
                                "terminationGracePeriodSeconds": 2,
                                "containers": [{"name": "city", "image": self.image,
                                                "imagePullPolicy": "IfNotPresent",
                                                "env": [{"name": "CITY_ID", "value": str(city)}] + [
                                                    {"name": key, "valueFrom": {"secretKeyRef": {
                                                        "name": LLM_SECRET, "key": key, "optional": True}}}
                                                    for key in LLM_ENV],
                                                "ports": [{"containerPort": 8000}],
                                                "readinessProbe": {"httpGet": {"path": "/health", "port": 8000},
                                                                   "periodSeconds": 2, "timeoutSeconds": 2},
                                                "resources": {"requests": {"cpu": "50m", "memory": "32Mi"},
                                                              "limits": {"cpu": "500m", "memory": "128Mi"}}}]}}
                for kind, body in (("services", service), ("pods", pod)):
                    # 생성 응답이 유실된 자원도 소유 라벨을 확인해 정리한다.
                    self.resources.append((kind, name))
                    self.api("POST", kind, body=body)
                self.urls[city] = f"http://{name}:8000"
            self._wait_ready()
        except Exception as exc:
            try:
                self.cleanup()
            except Exception as cleanup_error:
                raise RuntimeError(f"City creation failed: {exc}; cleanup failed: {cleanup_error}") from exc
            raise RuntimeError(f"City creation failed: {exc}") from exc

    def _wait_ready(self):
        """제한 시간 안에 모든 Pod의 Ready와 City 식별자를 확인하는 기능"""
        deadline = time.monotonic() + self.timeout
        pending = dict(self.urls)
        while pending and time.monotonic() < deadline:
            for city, url in list(pending.items()):
                name = url.removeprefix("http://").split(":")[0]
                pod = self.api("GET", "pods", name)
                if pod is None or pod.get("status", {}).get("phase") in ("Failed", "Succeeded"):
                    raise RuntimeError(f"City {city} Pod unavailable")
                ready = any(c.get("type") == "Ready" and c.get("status") == "True"
                            for c in pod.get("status", {}).get("conditions", []))
                if ready:
                    try:
                        reply = self.transport("GET", url + "/health", timeout=1)
                        if reply == {"city": city, "ok": True}:
                            del pending[city]
                    except (OSError, ValueError):
                        pass
            if pending:
                time.sleep(0.2)
        if pending:
            raise TimeoutError(f"City readiness timed out: {sorted(pending)}")

    def cleanup(self):
        """소유 라벨과 UID를 확인해 해당 게임 자원만 삭제하는 기능"""
        self.urls = {}
        errors = []
        for kind, name in list(reversed(self.resources)):
            try:
                obj = self.api("GET", kind, name)
                if obj is not None:
                    metadata = obj["metadata"]
                    labels = metadata.get("labels", {})
                    if (metadata.get("namespace") != self.namespace
                            or labels.get(OWNER_LABEL) != self.owner or labels.get(MANAGED_LABEL) != "god-dynamic"):
                        raise RuntimeError(f"Refusing to delete foreign {kind}/{name}")
                    self.api("DELETE", kind, name, {"apiVersion": "v1", "kind": "DeleteOptions",
                                                   "preconditions": {"uid": metadata["uid"]}})
                    deadline = time.monotonic() + 15
                    while self.api("GET", kind, name) is not None:
                        if time.monotonic() >= deadline:
                            raise TimeoutError(f"Deletion timed out: {kind}/{name}")
                        time.sleep(0.2)
                self.resources.remove((kind, name))
            except Exception as exc:
                errors.append(str(exc))
        if errors:
            raise RuntimeError("; ".join(errors))


def configured_pool(kind="game"):
    """환경 변수로 Kubernetes 실행 모드를 선택하는 기능. kind는 게임(game)과 실험(run) 중 무엇에 쓸지"""
    mode = os.getenv("CITY_RUNTIME", "compose")
    if mode == "compose":
        return None
    if mode != "kubernetes":
        raise ValueError("CITY_RUNTIME must be compose or kubernetes")
    namespace = (TOKEN_DIR / "namespace").read_text().strip()
    expected = validate_namespace(os.getenv("CITY_NAMESPACE", NAMESPACE))
    if namespace != expected:
        raise ValueError(f"Kubernetes mode requires namespace {expected}")
    return CityPool(KubernetesAPI(expected), os.environ["CITY_IMAGE"],
                    max_cities=int(os.getenv("CITY_MAX_CITIES", str(MAX_GAME_CITIES))), namespace=expected, kind=kind)
