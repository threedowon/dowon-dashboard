# 프로젝트 현황과 운영 기록

https://dashboard.3dowon.com/#operations 에서 모든 프로젝트를 모아 봅니다.
프로젝트 카드를 누르면 콘텐츠, 콘텐츠를 누르면 해당 장치와 기록으로 범위를 좁힙니다.
현재 기본 구성은 **Dfesta-Japan → SKZ → Player / Signal Tester**입니다.

## 프로젝트 추가와 장치 연결

1. owner GitHub 계정으로 로그인하고 **프로젝트 · 콘텐츠 추가**를 엽니다.
2. 프로젝트 이름과 **체험 통계 사용** 여부를 정해 추가합니다. 통계 미사용 프로젝트는
   Player도 오류만 기록하며, 서버에서도 체험 이벤트를 거부합니다.
3. 해당 프로젝트에 콘텐츠를 추가합니다. 서로 다른 프로젝트에 같은 콘텐츠 이름을 쓸 수 있습니다.
4. **장치 등록 · 연결 설정**에서 프로젝트, 콘텐츠, 프로그램, 장치 이름을 선택하고
   JSON을 내려받아 각 프로그램의 **프로젝트 운영 기록**에서 가져옵니다.
5. 프로그램에서 기록 사용을 켭니다. 같은 체험은 담당 Player 한 대에서만 집계합니다.

기존 SKZ 연결 파일과 저장된 장치 키는 그대로 작동합니다. 두 번째 마이그레이션은
기존 장치를 Dfesta-Japan에 연결하며 이벤트와 체험 기록을 삭제하거나 키를 바꾸지 않습니다.
새 프로젝트 연결 파일은 Player 1.1.15 이상, 이번 프로젝트 지원 Signal Tester 빌드가 필요합니다.
로컬 실행 파일: `D:\Dfesta_Japan\output\project-operations`.

프로젝트·콘텐츠 소속은 장치 키에 고정됩니다. 다른 곳으로 이동하는 장치는 기존 대기 기록을
전송한 뒤 새 장치로 등록하세요. 현재 프로젝트·콘텐츠의 삭제/이동/이름 변경 기능은 없습니다.
집계 날짜와 표시 시각은 모든 프로젝트에 UTC+09를 사용합니다. 프로젝트별 시간대 설정은 없습니다.
체험 집계는 선택한 대기 씬에서 `person` 신호로 시작하고, 영상 종료 또는 `person_far`로 끝나는
기존 Player 규칙을 따릅니다. 다른 체험 시작 규칙은 별도 연결이 필요합니다.

텔레그램 오류·복구 제목은 **프로젝트 이름 · 콘텐츠 이름 · 오류/복구**입니다.
모든 프로젝트는 현재 설정한 동일한 텔레그램 채팅으로 알립니다.

## 서버 변경 적용

`npx.cmd wrangler d1 migrations apply OPERATIONS_DB --remote`로
`0002_operation_projects.sql`까지 적용한 뒤 Worker를 배포합니다.
기존 데이터가 있는 DB의 이전, 구형 SKZ 이벤트, 프로젝트별 집계 격리, 콘텐츠 소속 검증,
통계 미사용 프로젝트, 알림 제목, 실제 Workers 런타임을 테스트합니다.

## 최초 서비스 연결

현재 코드만으로 기존 서비스에 자동 배포되지는 않습니다. 이 순서로 연결합니다.

1. 이 저장소에서 `npm.cmd ci`, `npx.cmd wrangler login`을 실행합니다. 기존 로그인에
   `d1:write`가 없으면 D1 API가 10000 인증 오류를 반환하므로 재인증이 필요합니다.
   권한이 계속 누락되면 `npx.cmd wrangler login --scopes user:read account:read workers:write workers_scripts:write workers_routes:write zone:read d1:write`로 명시해서 허용합니다.
2. `node scripts/setup-operations.mjs --provision`으로 `dowon-operations` DB를
   만들거나 찾아서 `OPERATIONS_DB` 바인딩을 추가하고 마이그레이션을 적용합니다.
   생성된 실제 DB ID가 들어간 `wrangler.toml`도 코드와 함께 보관합니다.
3. `powershell -ExecutionPolicy Bypass -File scripts/set-telegram-secrets.ps1`을
   실행하고 기존 봇의 토큰과 수신 채팅 ID를 가려진 입력창에 입력합니다.
   값은 `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` Worker secrets로 저장됩니다.
   토큰을 채팅·Git·Player·Signal Tester에 넣지 마세요. 개인 채팅은 먼저 봇과
   대화를 시작해야 합니다. 기존 봇의 webhook 설정은 변경하지 않습니다.
4. `npm.cmd test`, `npx.cmd wrangler deploy --dry-run`, `npm.cmd run deploy` 순서로 API를
   확인하고 배포합니다. 대시보드 HTML·assets는 기존 GitHub Pages main/root 경로로
   게시합니다. DB가 연결되지 않은 API는 명확한 설정 오류를 반환합니다.
5. 대시보드의 **프로젝트 현황 → 장치 등록**에서 SKZ Player와 Signal Tester를
   각각 등록하고, 각각의 연결 설정 JSON을 해당 PC로 옮겨 가져옵니다.
   JSON에는 장치 전송 키가 들어 있습니다. `.connection.json`은 Git에서 제외합니다.
6. **내 텔레그램으로 테스트 알림 보내기**로 수신 채팅을 확인한 뒤 실제 기기에서
   센서 연결 끊김·복구, 영상 완료·중도 종료를 검증합니다.

봇을 다시 만들 필요는 없습니다. 기존 봇 설정에 저장된 `chat_id`를 사용하면 됩니다.
토큰은 Telegram의 공식 @BotFather에서 `/mybots` → 기존 봇 → API Token으로 확인합니다.
다른 프로그램에서 사용하지 않는 봇이고 채팅 ID를 모르면 아래 명령을 실행합니다.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/set-telegram-secrets.ps1 -FindChat
```

토큰을 가려진 입력창에 입력하고, 안내되는 봇의 **개인 채팅**으로 화면의 `SKZ-…`
확인 코드를 보냅니다. 5분 안에 일치하는 메시지를 찾으면 채팅 ID를 자동으로 확인하고,
두 값을 Cloudflare에 저장한 뒤 테스트 메시지를 한 번 보냅니다. 토큰은 파일·명령행·로그에
남기지 않습니다. 기존 webhook이 있으면 중단하며, 수신 메시지를 확인 처리하거나 삭제하지
않습니다. 다른 프로그램이 사용 중인 봇에는 알려진 채팅 ID를 입력하는 기본 모드를 사용하세요.
설정 후 대시보드의 테스트 알림 버튼으로 서버를 통한 발송도 확인합니다.

## 집계와 장애 처리

- Player만 `experience.*` 이벤트를 전송할 수 있습니다. Signal Tester 키의 체험
  이벤트는 서버에서 거부합니다. 같은 체험의 여러 화면 중 한 Player에서만 집계를 켭니다.
- 같은 장치 / 이벤트 ID 재전송은 중복 저장되지 않습니다. 시작·종료 수신 순서가
  뒤집혀도 session ID로 결합하며, 원본 시작 시각을 일본 날짜로 집계합니다.
- 정상 완료, 센서 기준 중도 종료, 프로그램 중지·재시작에 따른 종료 확인 불가를
  구분합니다. 종료가 아직 오지 않은 체험은 **미종료**이며 관람 중이라고 단정하지 않습니다.
- 최근 오류·복구를 장치별로 비교하여 **오류 확인 필요**를 표시합니다. 네트워크
  상태는 마지막 서버 수신으로 계산합니다. 과거 기록 수신만으로 체험 시각을 바꾸지 않습니다.
- 이벤트와 알림 대기열은 같은 DB 트랜잭션으로 저장합니다. 알림 실패는 수집 ACK를
  막지 않습니다. 즉시 전송을 시도하고 기존 1분 Cron으로 재시도합니다. 같은 장치·코드·대상·
  종류는 5분 동안 알림을 억제하지만 원본 기록은 남습니다. 복구는 별도 알림입니다.
- 발송 임대와 재시도로 동시 처리를 제한합니다. Telegram 발송 직후 Worker가 종료되는
  아주 짧은 구간에는 재전송 알림이 중복될 수 있습니다. Telegram의 exactly-once 발송을
  보장하지 않습니다. 늦게 도착한 오류에는 발생 시각과 지연 수신 표시를 붙입니다.
- 로컬에서는 미전송 기록을 계속 보관하고, 전송 완료 기록은 30일 이후 정리합니다.
  서버 DB 기록에는 현재 자동 삭제 기간이 없습니다. 실제 저장량을 보고 보관 기간을 정하세요.
- PC 전체 전원 꺼짐에 대한 자동 텔레그램 알림은 이번 범위에 없습니다. 화면에는 수신 대기로
  표시됩니다. 현재는 프로그램이 보고한 오류와 복구가 알림 대상입니다.

## 검증

`npm.cmd test`는 인증·소스 제한·일본 날짜 경계·재전송 중복 방지·순서 역전·Telegram
429 재시도·동시 발송·반복 오류 억제를 포함합니다. DB 테스트는 실제 SQLite SQL을 실행합니다.

`scripts/smoke-operations.cjs`를 Electron으로 실행하면 로컬 HTTP와 메모리 DB로 실제
대시보드를 검사합니다. 외부 네트워크와 Telegram은 차단하며 운영 DB를 변경하지 않습니다.
`OPERATIONS_SCREENSHOT` 환경 변수로 테스트 화면을 저장할 수 있습니다.

Signal Tester의 `tester_operations.py`와 UI는 Dfesta의 배포용 `runtime/`에도 동일하게
반영해야 합니다. 이 저장소의 다른 Signal Tester 소스를 통째로 덮어쓰지 마세요.
