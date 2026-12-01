# Compose 서비스 네트워크

서비스 이름과 기존 HTTP 주소는 유지하며 통신 경계에 따라 bridge를 나눕니다.

| 네트워크 | 서비스 | 용도 |
|---|---|---|
| web | frontend, api | Nginx `/api/` 프록시와 호스트 공개 포트 |
| db (internal) | api, mysql | DB 연결 |
| engine (internal) | api, god | 게임·실험 요청 및 God의 턴 결과 전송 |
| default | god, city-* | City HTTP 요청 및 외부 LLM 접근 |

City 세그먼트는 Compose 기본 네트워크입니다. 네트워크를 따로 지정하지 않는 확장 City 6·7도 자동 참여합니다.
기본 City 수·이미지·환경변수·볼륨·서비스 이름과 실행 명령은 유지합니다.
검사 수신기는 api를 대체하므로 God의 결과 전송 경로도 유지됩니다.

db·engine의 `internal`은 해당 네트워크의 외부 경로를 제한합니다. 여러 네트워크에 연결된 api·god 전체의 외부 접근을 차단하는 설정은 아닙니다.
City 네트워크에는 `internal`을 적용하지 않아 OpenAI 호환 LLM 서버로 나갈 수 있습니다. 실제 API 사용에는 별도 키·사용량 관리가 필요합니다.

이 설정은 공유 네트워크의 직접 연결을 줄이며 방향별 방화벽은 아닙니다.
같은 세그먼트의 통신은 양방향이고 City끼리도 연결할 수 있지만, 현재 City는 다른 City를 직접 호출하지 않고 God이 메시지를 중계합니다.
frontend가 api를 통해 요청하는 정상 경로, 여러 네트워크를 가진 서비스의 애플리케이션 프록시, Docker 호스트 접근을 통한 우회까지 막지는 않습니다.

기존 포트 선언은 `127.0.0.1:8080`(웹), `:8000`(API), `:3307`(MySQL)로 유지합니다.
MySQL은 internal 네트워크만 사용하므로 Docker 환경에 따라 호스트 포트가 게시되지 않습니다. DB 관리에는 `docker compose exec mysql`을 사용합니다.
God·City 포트는 공개하지 않습니다. 공개 웹/API 포트는 다른 세그먼트의 컨테이너에서도 직접 IP 또는 Docker Desktop의 `host.docker.internal` 경로로 접근할 수 있어 차단 대상으로 보지 않습니다.
운영 환경의 포트 제거·인증·호스트 방화벽·외부 목적지 제한은 별도 배포 협의 사항입니다.

```powershell
docker compose config --quiet
python engine/tests/compose_network_check.py
docker compose up --build -d
```

7개 확장 파일이 있는 브랜치에서는 다음처럼 병합 설정을 검사합니다.

```powershell
python engine/tests/compose_network_check.py --overlay deploy/docker-compose.cities-7.yml --cities 7
```

네트워크 변경 적용 시 Compose가 컨테이너를 재생성할 수 있으므로 진행 중 실험·게임이 없을 때 적용합니다.
MySQL의 기존 `mysql-data` 볼륨을 삭제하지 않습니다. 실제 검증은 별도 프로젝트명·테스트 DB 볼륨을 사용하고 소유권 확인 후 해당 테스트 자원만 정리합니다.

Compose 네트워크와 Kubernetes namespace는 서로 다른 경계입니다. 이 구성은 Kubernetes NetworkPolicy를 만들지 않습니다.
NetworkPolicy는 배포 담당자와 CNI의 정책 지원·DNS·God의 Kubernetes API 접근·LLM egress 요구사항을 확인한 뒤 별도 논의합니다.
