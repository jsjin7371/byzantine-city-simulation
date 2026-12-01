"""Compose의 서비스별 네트워크 경계와 기존 공개 포트를 검사하는 기능"""
import argparse
import json
from pathlib import Path
import subprocess


def check(config, n_cities=5):
    """허용된 네트워크 소속과 외부 LLM 경로를 확인하는 기능"""
    expected = {"frontend": {"web"}, "api": {"web", "db", "engine"},
                "mysql": {"db"}, "god": {"engine", "default"}}
    expected.update({f"city-{i}": {"default"} for i in range(1, n_cities + 1)})
    for service, networks in expected.items():
        if set(config["services"][service]["networks"]) != networks:
            raise ValueError(f"Unexpected networks for {service}")
    networks = config["networks"]
    if not networks["db"].get("internal") or not networks["engine"].get("internal"):
        raise ValueError("DB and engine links must be internal")
    if networks["web"].get("internal"):
        raise ValueError("Web network must retain host port access")
    if networks["default"].get("internal"):
        raise ValueError("City network must retain external LLM access")
    for name, service in config["services"].items():
        ports = service.get("ports", [])
        if name not in ("frontend", "api", "mysql") and ports:
            raise ValueError(f"Unexpected published ports for {name}")
        if any(port.get("host_ip") != "127.0.0.1" for port in ports):
            raise ValueError(f"Non-loopback published port for {name}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--overlay", type=Path)
    parser.add_argument("--cities", type=int, choices=(5, 7), default=5)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    command = ["docker", "compose", "-f", str(root / "docker-compose.yml")]
    if args.overlay:
        command += ["-f", str(args.overlay.resolve())]
    config = json.loads(subprocess.check_output([*command, "config", "--format", "json"]))
    check(config, args.cities)
    print(f"Compose network configuration passed: {args.cities} Cities; credentials not printed")
