# Software Center 자동 동기화

[Sync Software Center](https://github.com/threedowon/dowon-dashboard/actions/workflows/software-center.yml)는 main에서 매시 23분(UTC)에 동기화를 시도합니다. GitHub의 예약 실행은 지연될 수 있습니다. 배포 직후 실행하려면 [DFESTA 연동 요청](DFESTA-SOFTWARE-PROMPT.md)의 5번을 적용합니다. 정기 실행만 사용하는 경우 DFESTA에 추가 토큰을 설정할 필요가 없습니다.

## 최초 설정

Dashboard의 [Settings → Secrets and variables → Actions](https://github.com/threedowon/dowon-dashboard/settings/secrets/actions)에서 아래 값을 등록합니다. 개인 PC의 Git 인증 정보나 Wrangler 로그인 세션은 사용하지 않습니다.

| 구분 | 이름 | 범위 |
|---|---|---|
| Variable | `SOFTWARE_APP_ID` | Dowon Software Release Reader 앱 ID |
| Secret | `SOFTWARE_APP_PRIVATE_KEY` | dfesta-japan에만 설치한 비공개 GitHub App의 PEM 키. Contents 읽기만 허용 |
| Secret | `SOFTWARE_ALERT_KEY` | Dashboard Worker의 동명 시크릿과 일치하는 알림 전용 키 |
| Secret | `SOFTWARE_R2_TOKEN` | dowon-dashboard-transfers 버킷으로 제한한 Cloudflare R2 Object Read & Write API 토큰. Cloudflare 계정 소유 토큰 값 사용 |
| Variable | `CLOUDFLARE_ACCOUNT_ID` | 해당 버킷이 있는 Cloudflare 계정 ID |

버킷에는 다른 비공개 파일도 있으므로 main 변경 권한을 제한합니다. 토큰은 채팅, 소스, 빌드 산출물에 넣지 않습니다. 현재 운영 버킷의 `software/dfesta-japan/windows-tools/index.json`을 읽을 수 없으면 새 목록으로 덮어쓰지 않고 중단합니다.

## 실행 및 확인

1. Actions에서 Sync Software Center → Run workflow → main을 선택합니다. `check_only`를 켜면 인증 없이 모의 테스트만 실행합니다.
2. 실제 동기화는 `check_only`를 끄고 실행합니다. 설정 누락은 실패로 처리합니다. 실행할 때마다 전용 앱이 임시 토큰을 발급하며 작업 종료 시 폐기합니다. `verify_write`를 켜면 R2에 임시 객체를 쓰고 읽은 뒤 삭제합니다. 성공 여부는 마지막 단계의 `Software Center updated.` 또는 `Software Center is current.`로 확인합니다.
3. [Software Center](https://dashboard.3dowon.com/#software)에서 새로고침 후 버전과 이전 파일을 확인합니다. 실패하면 원인을 해결한 뒤 같은 워크플로만 다시 실행합니다.

고정 릴리스 windows-tools의 EXE와 버전별 파일만 처리합니다. 파일 크기와 SHA-256을 확인한 뒤 비공개 R2에 저장하고 릴리스가 변하지 않았을 때만 목록을 갱신합니다. GitHub Actions에 EXE를 아티팩트로 게시하지 않습니다. 같은 워크플로의 동시 쓰기는 차단됩니다.

## 장애 알림

[Software Center Telegram alert](https://github.com/threedowon/dowon-dashboard/actions/workflows/software-alert.yml)는 main 동기화가 실패하면 별도로 실행됩니다. 성공과 취소는 알리지 않습니다. 수동 실행하면 테스트로 표시한 알림 한 건을 보냅니다. Worker가 기존 운영 봇으로 고정된 메시지와 GitHub 실행 링크만 보냅니다. 봇 키와 채팅 ID는 Worker에만 보관합니다.

예약 실행 자체가 중지되거나 GitHub Actions가 실행되지 않는 상황은 감지하지 못합니다. 앱 키 교체 시 새 키로 동기화를 검증한 뒤 이전 키를 폐기하세요.
