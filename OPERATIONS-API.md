# 공통 운영 기록 API

대시보드에서 **기타 프로그램 · 공통 API**로 등록하면 프로그램별 전송 키가 담긴 JSON을 받습니다.
프로젝트와 콘텐츠, 체험 수집 권한은 서버가 키에 연결합니다. 클라이언트가 이벤트에 다른 소속을 써도 변경되지 않습니다.
JSON은 해당 PC에만 보관하세요. 웹 페이지에 포함하거나 저장소에 커밋하지 마세요.

## Player 프로필 자동 등록

PC Monitor 한 번 연결 후 같은 Windows 계정에서 Player 1.2.17 이상을 실행합니다. 새 프로필은 개별 연결 파일이 필요 없습니다. Signal Tester, C1, Editor의 연결 방식은 그대로입니다.

- 배포 순서는 기존 Operations 마이그레이션 이후 `worker/migrations/0023_player_profiles.sql`, Worker, 대시보드 정적 파일, Player입니다. 이전 Player는 그대로 통신할 수 있습니다. 되돌릴 때에도 기존 장치와 새 열을 유지합니다.
- 네이티브 전용 `POST /native/operations/player-enroll`은 PC Monitor의 등록 전용 인증 정보와 Player 장치별 인증 정보를 함께 검사합니다. 요청 본문과 인증 헤더를 로그에 기록하지 않습니다. 프로젝트와 콘텐츠는 등록된 PC에서 결정합니다. 응답에는 인증 키가 없습니다.
- 같은 PC와 프로필 ID로 재시도하면 같은 장치 키에만 기존 등록을 반환합니다. 서로 다른 PC의 같은 이름이나 같은 Role은 합치지 않습니다. 기존 수동 등록은 동일 PC 또는 PC 미지정 상태에서 같은 프로젝트의 유효한 Player 키를 확인한 뒤 연결합니다. 명시적으로 꺼진 프로필은 자동으로 켜지지 않습니다.
- 다른 PC에 이미 배정된 경우 409로 응답하며 기존 소속은 유지됩니다. 같은 프로젝트에서 두 인증을 모두 확인한 경우 최근 3분 이내에 보고된 PC Monitor 위치를 기기 현황과 프로그램 상세에 표시합니다. 등록된 PC와 실제 위치를 대조한 뒤 필요하면 실행 PC를 수정합니다.
- 실행·종료 heartbeat의 `playerIdentity`는 Role과 프로필 표시 이름입니다. 장치 식별에 사용하지 않습니다. 구버전은 출력 보고의 Role과 프로필을 사용합니다.
- 로컬 검증은 `DFESTA_LOCAL_ONLY=1`을 설정한 세션에서 `npm test`, `node scripts/smoke-ui-system.mjs`, `node scripts/smoke-player-profiles.mjs <Player desktop 폴더>`로 진행합니다. 마지막 검사는 임시 SQLite와 모의 PC 연결로 두 PC에 프로필 네 개를 등록하고 두 테마에서 상세 정보까지 확인합니다.

## 전송

`POST https://api.3dowon.com/native/operations/events`

- `Content-Type: application/json`
- `Authorization: Bearer <연결 설정의 token>`
- 브라우저가 아닌 네이티브 프로그램에서 호출합니다. Cookie/Origin 헤더는 거부합니다.
- 아래 identity 필드에는 내려받은 JSON 값을 그대로 사용합니다. 프로젝트 직접 연결은 `contentId: null`입니다.

```json
{
  "heartbeat": {
    "bootId": "11111111-1111-4111-8111-111111111111",
    "mode": "running"
  },
  "events": [
    {
      "id": "22222222-2222-4222-8222-222222222222",
      "bootId": "11111111-1111-4111-8111-111111111111",
      "deviceId": "연결 설정의 deviceId",
      "projectId": "연결 설정의 projectId",
      "contentId": null,
      "source": "custom",
      "at": "2026-12-15T05:32:08.000Z",
      "kind": "error",
      "code": "output-unavailable",
      "target": "dmx-interface-1",
      "message": "조명 출력 연결 끊김"
    }
  ]
}
```

위 UUID와 시각은 형식 예시입니다. `id`는 이벤트마다 새 UUID, `bootId`는 실행마다 새 UUID를 만듭니다.
`at`은 실제 발생 시각을 UTC 밀리초 ISO 형식으로 보냅니다. 현재보다 5분 넘는 미래 시각은 거부됩니다.
Signal Tester는 Windows 로그인 자동 실행을 선택적으로 `launches` 배열로 보냅니다. 각 레코드는 `kind: program.autostart`, `code: windows-login`, 동일한 `id`와 `bootId`를 사용합니다. 수락 응답의 `accepted`에 해당 ID가 포함되면 전송을 완료합니다. 일반 이벤트와 합쳐 요청당 최대 40건입니다. 점검 모드에서는 텔레그램 통지를 억제하고 오류·체험 통계에는 포함하지 않습니다.

이벤트가 없어도 `events: []`를 포함해 약 10~30초마다 heartbeat를 보내면 수신 상태를 갱신할 수 있습니다.
이는 프로그램과 서버 연결 상태이며 프로그램 내부 센서·장치들의 상태를 뜻하지 않습니다.

## 오류와 복구

- `kind: error` / `recovered`, `code`(1~80자), `target`(최대 100자), `message`(최대 500자).
- 같은 오류의 복구는 같은 `code`와 `target`을 사용합니다.
- 복구는 실제 정상 상태를 확인했을 때 전송합니다. 사람이 정지시킨 것을 고장으로 보내지 마세요.
- 서버는 오류·복구의 최신 발생 시각으로 미복구 상태를 판단합니다. 재시도는 같은 이벤트 ID를 유지합니다.
- 같은 오류가 지속되는 동안 반복 텔레그램 알림은 5분 동안 묶습니다. 확인 처리한 오류의 반복 알림은 억제하고, 실제 복구 후 재발은 새 문제로 알립니다. 원본 이벤트는 저장됩니다.
- 로그에 토큰, 파일 경로, 센서 원본 패킷 등 민감한 내용을 넣지 마세요.

## 체험 기록 (등록 시 권한을 부여한 프로그램만)

`experienceEnabled: true`인 연결 설정에서만 전송할 수 있습니다. Signal Tester는 항상 제외됩니다.
`kind`는 `experience.start`, `experience.complete`, `experience.abandoned`, `experience.interrupted`입니다.
한 체험의 시작과 종료 이벤트에 동일한 UUID `sessionId`를 붙입니다. 각 이벤트의 `id`는 서로 다릅니다.
각 Player의 체험은 독립 집계합니다. 다른 프로그램에서 동일한 sessionId를 보내도 각각 합산하며, 동일 프로그램의 동일 이벤트 재전송만 중복 제거합니다.
프로젝트의 통계 표시를 꺼도 수집 권한은 유지되므로 대기 이벤트는 계속 저장·확인됩니다.

## 저장 확인과 오프라인 재전송

성공 응답은 `{"accepted":["저장된 이벤트 UUID"],"receivedAt":"서버 수신 시각"}`입니다.
한 요청당 최대 40개 이벤트, 본문 256 KiB입니다. 유효하지 않은 이벤트가 있으면 전체 요청을 거부합니다.

1. 이벤트를 전송 전에 로컬 디스크에 저장합니다.
2. `accepted`에 포함된 ID만 대기열에서 제거합니다. 실패/타임아웃이면 같은 ID와 본문으로 재전송합니다.
3. 5초부터 최대 5분까지 재시도 간격을 늘립니다. 재시도 중에도 현장 프로그램을 막지 마세요.
4. heartbeat는 성공 응답 시 갱신됩니다. 90초 이상 수신이 없고 정상 종료 신호가 없으면 연결 끊김으로 표시합니다.
5. 401은 잘못되거나 해제된 키, 400은 이벤트 형식/소속/집계 권한 오류입니다. 입력을 고치지 않는 무한 재시도는 피하세요.

대시보드의 프로그램 등록은 전송 설정 발급입니다. 이 API 연결이 실제 프로그램에 구현되어야 기록이 들어옵니다.

## 정상 종료 상태 전송

새 클라이언트의 heartbeat 예시:

```json
{"bootId":"12345678-1234-1234-1234-123456789abc","mode":"idle","state":"running","sequence":1}
```

- `state`: 실행 중에는 `running`, 정상 종료 직전에 한 번 `stopped`.
- `sequence`: 같은 bootId 안에서 각 요청마다 증가하는 0 이상의 안전한 정수. 재시도에도 증가시키세요.
- 종료 요청도 `/native/operations/events`에 보내며 `events: []`를 포함할 수 있습니다.
- 이전 요청이 늦게 도착해도 같은 bootId의 작은 sequence는 현재 상태를 되돌리지 않습니다. 이벤트 자체는 멱등 저장됩니다.
- 정상 종료 요청은 제한 시간 내 전송하고, 실패하면 미전송 기록을 보존합니다. 종료 상태를 다음 실행의 heartbeat로 재전송하지 마세요.
- 프로그램을 다시 실행할 때 bootId를 새로 생성합니다. 하나의 연결 설정을 여러 프로그램에서 동시에 사용하지 마세요.
- 구버전의 state 없는 heartbeat도 계속 수신하지만 정상 종료 판별은 지원하지 않습니다.
- 점검 중에도 이벤트를 계속 보내세요. 서버가 기록을 보존하며 알림만 억제합니다. 보관된 키는 401을 반환합니다.

### Signal Tester 운영 일정과 알림

프로젝트 현황 → 프로젝트 → 설정 → 운영 시간에서 현장 시간대, 요일별 개장·폐장, 날짜별 예외와 준비·요약 시각을 저장합니다. 기존 프로젝트는 일정 알림이 꺼져 있습니다. 날짜 예외가 요일 설정보다 우선하며, 자정을 넘기는 영업은 개장일에 속합니다.

인증된 관리자용 `POST /api/operations/schedule`은 `projectId`와 `schedule`을 받습니다. 일정 필드는 `enabled, zone, prep, summary, week, exceptions`입니다. 분 단위 설정은 개장 전 0~240분, week는 일요일부터 7개이며 각 항목은 휴무인 `null` 또는 `{open,close}`입니다. exceptions 항목은 `{date,hours}`입니다. summary API가 프로젝트별 저장값을 반환합니다.

매분 서버가 준비 시작부터 폐장까지 Signal Tester의 마지막 응답을 확인합니다. 등록 직후 또는 준비 시작 후에는 5분의 여유를 줍니다. 정상 종료 신호는 무음으로 알리고, 운영 중 5분 이상 재실행되지 않으면 별도로 표시합니다. 종료 시 서버까지 신호가 도착하지 않으면 마지막으로 확인된 응답 시각을 기준으로 판단합니다. 점검 중이거나 운영 종료된 프로그램은 감시에서 제외합니다.

v1.4.16은 heartbeat에 선택적 `monitor: {ready, planned, ruleRuns}`를 보냅니다. ready는 자동 연결 대상으로 선택한 장치 중 현재 연결된 수, ruleRuns는 이번 엔진에서 운영 기록 사용 중 완료한 규칙 출력 횟수입니다. 대시보드는 서버 수신일(현장 시간대)별 증가분을 합산합니다. 이전 클라이언트의 집계가 없으면 요약에 ‘집계 없음’으로 표시합니다. 장치의 최초 대기 2분 또는 복구 지연 5분은 앱이 직접 측정해 기존 오류·복구 경로로 보냅니다. 수동 중지는 타이머를 해제합니다.

새 로컬 스키마는 `worker/migrations/0005_operation_watch.sql`입니다. 개장 전 요약은 프로그램이 꺼져 있어도 프로젝트당 운영일별 한 번 생성하며, 전날 연결 장애는 실제 수신한 연결 오류·복구 기록을 기준으로 집계합니다.

## 프로젝트 현황 화면과 관리 API

프로젝트 목록 → 기기 현황 / 체험 통계 / 오류 기록 / 설정으로 이동합니다. 상세·등록·새 프로젝트 만들기는 독립 경로이며 뒤로 가기와 직접 링크를 지원합니다.

- `POST /projects`: 기존 `name, trackExperiences` 외에 `location, start_date, end_date, timezone, description, firstContent`를 선택적으로 받습니다. 첫 콘텐츠는 프로젝트와 같은 트랜잭션에서 생성합니다.
- `POST /project-settings`: `projectId, trackExperiences` 및 위 메타데이터를 저장합니다. 생략한 메타데이터는 유지합니다. 통계 시간대는 현재 `Asia/Tokyo`, `Asia/Seoul`(UTC+09)을 지원합니다. 운영 일정의 시간대와는 별도입니다.
- `POST /content-settings`: `projectId, contentId, name`으로 콘텐츠 표시 이름만 변경합니다. 기존 연결 ID와 기록은 유지합니다.
- `POST /project-archive`: `projectId, archived`로 프로젝트를 보관하거나 다시 엽니다. 보관은 모든 프로그램이 운영 종료된 경우에만 가능하며, 보관된 프로젝트에는 새 프로그램을 등록할 수 없습니다.
- `POST /devices`: 선택적 `location`으로 설치 위치를 함께 저장합니다. 프로그램의 소속·집계 권한은 기존 규칙을 따릅니다.
- `GET /summary`: `days=1|7|14|30`은 `date`를 포함한 조회 기간입니다. 기간별 체험 합계와 시간대별 합계를 반환합니다. `devices[].current_issues`는 조회 날짜와 무관한 현재 미복구 오류이며, `activity`는 최근 오류·복구 20개입니다. `recent`는 선택 기간의 최근 기록 최대 200개이며 오류의 `resolved` 여부를 포함합니다. 과거 기록과 현재 오류 확인 상태를 구분합니다.

이 API들은 기존 관리자 인증과 쓰기 요청 검증을 사용합니다. 프로그램 상세·오류 기록에서 확인 메모를 저장해도 복구로 처리하지 않습니다. Signal Tester는 계속 상태·오류 전용이며 체험은 집계 권한을 가진 Player 또는 지정한 프로그램만 기록합니다.

배포 시 `0005_operation_watch.sql` 이후 `0006_project_workspace.sql`을 적용합니다. 기존 프로그램 키와 체험·오류 기록은 변경하지 않습니다.

### 기기 현황 집계와 공용 프로그램

`GET /api/operations/summary?projectId=…&unassigned=1`은 콘텐츠에 배정하지 않은 공용 프로그램만 조회합니다. `contentId`와 함께 사용할 수 없습니다. 체험·시간대·로그·현재 오류·전송 대기 건수에 같은 범위를 적용합니다. 프로젝트/콘텐츠 목록의 요약은 전체 범위를 유지합니다.

`devices[].counts`는 조회 날짜·기간에 해당 프로그램이 기록한 체험 합계입니다. 체험 집계 권한이 없거나 프로젝트의 통계 표시가 꺼져 있으면 `null`이며, 집계 대상에 기록이 없으면 0입니다. Signal Tester에는 체험 횟수를 표시하지 않습니다. 내부 연결 수는 heartbeat의 `monitor_ready / monitor_planned`가 있을 때만 표시하며 신호 수신 여부와 구분합니다.

기존 `opsPage=overview` 링크는 기기 현황으로 연결됩니다. 프로젝트·프로그램의 역할/설치 위치 입력은 표시하지 않으며 기존 저장값은 유지합니다.

### 오류 확인과 실행 취소

오류 기록은 기본 최근 14일을 한 줄 목록으로 표시합니다. 현재 미복구 오류는 날짜와 관계없이 표시하며 같은 오류의 반복 기록은 현재 오류 한 건으로 모읍니다. 행을 펼치면 연결 이름·COM 포트·연결 ID와 메모를 확인할 수 있습니다. 확인 여부와 실제 복구는 별개이며, 메모만 저장할 수도 있습니다.

- `POST /api/operations/incident-reviews`: `{projectId, acknowledged, items}`를 받습니다. `items`는 최대 50개의 `{deviceId, episodeId, expectedRevision, note?}`입니다. 현재 오류의 `revision`을 보내며, 메모를 생략하면 기존 메모를 유지합니다.
- 응답의 `updated`는 실제 변경된 항목, `skipped`는 이미 변경됐거나 상태가 같은 항목입니다. 변경이 있으면 서명된 `undoToken`과 밀리초 단위 만료 시각 `undoExpiresAt`을 반환합니다.
- `POST /api/operations/incident-review-undo`: `{projectId, undoToken}`으로 10분 이내 작업을 되돌립니다. 그사이 수정되거나 복구·재발한 오류는 건너뛰며 다른 운영자의 수정과 새 오류를 덮어쓰지 않습니다.
- 화면의 실행 취소는 해당 프로젝트에서 가장 최근 작업에 적용됩니다. 확인된 미복구 오류의 ‘확인 취소’로 개별 확인을 해제할 수도 있습니다.

두 API 모두 기존 관리자 인증과 쓰기 요청 검증이 적용됩니다. 배포 전 `0008_incident_review_revision.sql`을 적용해야 하며 기존 검토 메모는 유지됩니다.

### 수동 복구

오류 기록의 펼친 상세와 프로그램 상세에서 ‘수동 복구 처리’를 사용할 수 있습니다. 선택적 조치 메모와 연결 정보를 보존한 `recovered` 이벤트를 기록하며, 대시보드와 텔레그램에 ‘수동 복구’로 표시합니다. 실제 기기 상태나 heartbeat, 체험 통계는 변경하지 않습니다. 복구 후 같은 오류를 새로 수신하면 새 미확인 오류가 되며 다시 알림을 보냅니다.

`POST /api/operations/incident-resolve`는 `{projectId, deviceId, episodeId, expectedEventId, expectedRevision, note?}`를 받습니다. 최신 오류 ID와 확인 revision이 그대로인 경우에만 복구 이벤트와 알림을 하나의 트랜잭션으로 저장합니다. 복구·재발·반복 오류·메모 수정으로 상태가 바뀌면 409를 반환하므로 최신 상태를 다시 조회하세요. 성공 응답은 `{ok:true, event:{id, device_id, at}}`입니다. `recent`와 프로그램 상세 기록에 `resolution_method: "manual"`이 포함됩니다.

기존 확인 메모와 확인 시각은 보존하고, 조치 메모는 복구 기록에 남깁니다. 이전 오류의 전송 대기 알림과 수동 복구 이전에 발생한 지연 오류 알림을 억제합니다. 점검 중·운영 종료 프로그램의 복구 알림은 기존 정책에 따라 억제됩니다. 수동 복구는 확인 작업의 10분 실행 취소 대상에는 포함되지 않습니다.

### 텔레그램 운영 알림 공통 서식

운영 알림은 HTML 서식으로 상태 아이콘·상태명, `[ 프로젝트 / 콘텐츠 ]`, 장치 정보의 값과 오류 제목을 굵게 표시합니다. 입력값의 HTML 문자는 이스케이프합니다. 시각은 `YYYY.MM.DD HH:mm:ss (KST)`로 통일하며 운영 일정의 현장 시간대 설정 자체는 바꾸지 않습니다. 장치·프로그램·연결 이름·포트는 값이 있을 때만 표시하며 연결 ID와 내부 식별자는 메시지 본문에서 생략합니다.

오류 원문의 표현을 유지하면서 문장별 줄바꿈을 적용합니다. 긴 내용과 스택 추적은 알림에서 발췌하고 Dashboard 링크로 연결합니다. 저장된 원문과 대시보드 상세 기록은 줄이지 않습니다.

동일 프로그램·오류 코드·연결의 같은 장애에서는 첫 알림 이후 반복 오류 알림을 억제합니다. 복구 후 재발은 별도 장애로 알립니다. 자동·수동 복구는 해당 장애에서 처음 발송된 오류 메시지에 답장하고, 최초 오류 발생부터 복구 시각까지의 장애 시간을 표시합니다. 원본 오류의 전송이 재시도 중이면 복구 알림도 대기합니다. 확인·점검 등으로 원본 오류 알림이 발송되지 않았거나 원본 메시지가 삭제된 경우에는 독립 메시지로 보낼 수 있습니다. 장애 시작 기록이 없으면 지속 시간을 추정하지 않습니다.

PC 응답 감시와 개장 전 요약에도 공통 서식을 적용하며 요약은 무음입니다. 대기 중인 구버전 일반 텍스트 감시 알림은 그대로 전송할 수 있도록 호환성을 유지합니다. 새 DB 마이그레이션은 필요하지 않습니다.

## Software Center 설치 버전

기존 heartbeat에 선택 필드 `appId`, `appVersion`을 추가합니다. 예를 들어 Player는 `"appId":"scenecast-player","appVersion":"1.1.35"`를 전송합니다. 버전은 v 접두어 없이 점으로 구분한 숫자 2~4구간이며 각 구간은 최대 9자리입니다. 수신 서버는 등록된 source가 player이면 scenecast-player, signal-tester이면 signal-tester로 고정합니다. custom 프로그램은 Software Center의 등록 ID를 사용합니다. 버전이 없거나 잘못되면 기존 로그 처리를 유지하고 버전을 미보고로 표시합니다.

운영 순서는 [DFESTA 배포 연동 요청](DFESTA-SOFTWARE-PROMPT.md)을 참고하세요. Software Center는 로그인한 사용자에게만 threedowon 소유 저장소에서 등록한 태그의 EXE를 제공합니다. GitHub App으로 조회할 수 없는 DFESTA 릴리스는 비공개 R2 동기화본을 사용합니다. 릴리스 후 [Software Center Actions](SOFTWARE-CENTER.md)가 정기 또는 수동·배포 요청으로 파일을 확인합니다. 이전 버전은 기존 동기화본 및 GitHub의 버전별 EXE에서 가져옵니다. 다른 저장소를 등록할 때는 GitHub App 설치 범위에 해당 저장소가 있어야 서버가 메타데이터를 조회할 수 있습니다. 없으면 GitHub 계정으로 직접 다운로드합니다.

## 오픈 전 점검

Operations 기기 현황의 오픈 전 점검은 최근 프로그램 보고를 PC별로 표시합니다. 다시 점검은 서버의 최신 상태를 조회합니다. 물리적 조명 점등과 영상 출력은 현장에서 직접 확인하며, 체크는 현장 날짜와 프로젝트, 콘텐츠, PC, 프로그램 목록별로 현재 브라우저에 저장됩니다.

- Signal Tester의 heartbeat.checks는 최대 64개입니다. DMX는 kind=dmx, name(장치), ready(포트 연결)를 사용합니다. Zone은 kind=zone, name(OSC 경로), port, ready, fault(센서 판정 보류), ageMs(최근 수신 경과 밀리초 또는 null)를 사용합니다. 보고 시점에 3초 이상 경과한 신호는 지연으로 표시합니다.
- Player의 heartbeat.playerReady는 콘텐츠 준비 여부입니다. 구형 프로그램에서 누락되면 미보고로 표시합니다.
- C1의 heartbeat.c1은 선택적으로 port와 background를 포함합니다. 개별 추적 좌표는 Dashboard로 보내지 않습니다.

## C1 Studio 독립 등록

프로그램 등록에서 C1 Studio를 선택합니다. 연결 파일과 이벤트의 `source`, heartbeat의 `appId`는 모두 `c1-studio`입니다. 프로그램마다 독립된 deviceId와 키를 사용하고 체험 횟수 집계는 비활성화합니다. 내부 DB는 기존 custom 행과 비어 있지 않은 c1_status 열로 구분합니다. 등록, 조회, 재발급은 동일한 장치 ID를 유지합니다.

기존 heartbeat에 `c1`을 포함합니다. 예시는 `{"state":"receiving","hz":10,"osc":"active","zones":[{"name":"Zone 1","occupied":true}]}`입니다. heartbeat.state는 프로그램의 running 또는 stopped이며 c1.state는 센서 상태입니다. 현재 부팅과 순번을 확인한 최신 보고만 저장합니다. 스캔 중에만 Zone 점유를 표시하고 응답이 끊기면 마지막 점유 상태를 숨깁니다. 센서 및 OSC 오류·복구는 기존 error와 recovered 이벤트를 사용합니다.
