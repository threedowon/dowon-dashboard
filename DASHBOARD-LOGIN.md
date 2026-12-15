# 대시보드 로그인 설정

현장 PC에서 대시보드 주소를 열고 **텔레그램으로 로그인**을 누릅니다. 등록한 소유자의 봇 개인 채팅에서 브라우저와 같은 두 자리 숫자를 고르면 원래 브라우저가 대시보드로 돌아옵니다. 틀린 숫자나 거절을 누르면 해당 요청은 종료됩니다. 승인 기한은 5분입니다. 그룹 운영 알림 수신자는 대시보드 승인 권한을 받지 않습니다.

**이 브라우저 30일 기억하기**는 선택 사항입니다. 기본 세션은 브라우저 세션 쿠키를 사용하고 서버에서 최대 8시간 후 만료합니다. 홈의 **로그아웃**은 현재 세션을 서버에서도 해제합니다. 로그인은 개인 서버 데이터와 동기화 API에 적용됩니다. 기존 브라우저에 저장한 오프라인 작업물과 공개 팀 시트는 기존 방식으로 열립니다.

## 운영 전 준비

1. GitHub App을 비공개로 등록하고 저장소 권한 **Contents → Read and write**를 선택합니다. 기본 읽기 Metadata 권한도 사용됩니다. **Install App → Only select repositories**에서 `threedowon/dowon-dashboard-data`만 선택합니다. 서버는 토큰을 발급받을 때도 이 저장소와 Contents 권한을 지정합니다.
2. GitHub App의 App ID와 설치 ID를 확인하고 개인 키 PEM을 내려받습니다. 아래의 변환 도구로 Worker용 PKCS#8 파일을 만듭니다.
3. 승인할 텔레그램 계정으로 봇의 **개인 대화**를 열고 **시작**을 누릅니다. 해당 개인 계정의 숫자 사용자 ID를 등록합니다. 운영 알림의 그룹 채팅 ID와 구분하세요. 기존 봇에 웹후크나 업데이트를 읽는 다른 서비스가 있으면 로그인용 봇을 별도로 사용합니다.
4. 관리자 전용 폴더에서 웹후크 검증 키와 일회용 복구 코드 8개를 생성합니다. 파일 경로는 예시입니다. Git 작업 폴더 밖에 두고 복구 코드는 비밀번호 관리자 등 휴대폰 없이 열 수 있는 곳에 보관합니다.

```powershell
node scripts/dashboard-login-setup.mjs key <GitHub-PEM-경로> <새-PKCS8-경로>
node scripts/dashboard-login-setup.mjs webhook-secret <새-웹후크키-파일>
node scripts/dashboard-login-setup.mjs recovery <새-복구코드-폴더>
```

## Worker 설정

| 이름 | 넣을 값 |
| --- | --- |
| DASHBOARD_LOGIN_MODE | telegram |
| DASHBOARD_TELEGRAM_USER_ID | 승인할 본인의 숫자 사용자 ID |
| DASHBOARD_TELEGRAM_WEBHOOK_SECRET | 생성한 웹후크 검증 키 |
| DASHBOARD_LOGIN_BOT_TOKEN | 로그인용 봇 토큰. 생략하면 기존 TELEGRAM_BOT_TOKEN 사용 |
| DASHBOARD_RECOVERY_HASHES | recovery-hashes.txt 내용. 공백 또는 줄바꿈으로 구분 |
| DASHBOARD_APP_ID | GitHub App ID |
| DASHBOARD_INSTALLATION_ID | 데이터 저장소에 설치한 App 설치 ID |
| DASHBOARD_APP_PRIVATE_KEY | 변환한 PKCS#8 PEM 파일의 전체 내용 |

토큰, 비공개 키, 복구 해시, 웹후크 키는 Cloudflare Worker의 **Secrets**에 저장합니다. `recovery-codes.txt`는 관리자 보관용이며 서버에는 해시 목록만 등록합니다.

운영 전환 시 D1의 `worker/migrations/0007_dashboard_login.sql`까지 적용하고, 위 설정을 준비한 뒤 Worker와 대시보드 정적 파일을 함께 배포합니다. 로컬 검증은 `npm test`와 `npx wrangler d1 migrations apply OPERATIONS_DB --local`로 할 수 있습니다.

Worker가 준비되면 관리자가 같은 봇 토큰과 웹후크 검증 키를 로컬 환경 변수에 넣고 `node scripts/dashboard-login-setup.mjs register-webhook`을 한 번 실행합니다. 이 명령은 운영 Telegram 설정을 변경합니다. 다른 웹후크가 이미 등록된 봇이면 중단합니다. 로그인용 콜백 주소는 `https://api.3dowon.com/auth/telegram/webhook`입니다.

## 복구와 기기 변경

휴대폰을 쓸 수 없으면 로그인 화면에서 **복구 코드로 로그인**을 선택합니다. 성공한 코드는 즉시 소진됩니다. 새 코드 묶음을 생성해 서버의 해시 목록을 교체하면 이전 묶음은 사용할 수 없습니다. 승인 계정을 바꾸면 기존 소유자의 세션은 다음 API 요청부터 무효가 됩니다. 기억한 PC를 분실해 모든 브라우저에서 로그아웃해야 하면 관리자가 D1의 `dashboard_logins` 행을 모두 삭제할 수 있습니다.

기존 Signal Tester EXE의 장치 인증과 데스크톱 클라우드 백업용 OAuth 경로는 독립적으로 동작합니다. 새 로그인은 브라우저용 대시보드에 적용됩니다.
