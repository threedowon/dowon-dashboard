# DFESTA Japan 채팅에 보낼 요청

[threedowon/dfesta-japan](https://github.com/threedowon/dfesta-japan)의 최신 main에서 Windows 실행 파일 배포와 Operations 버전 보고를 Dashboard의 Software Center 규격에 맞춰 줘. 최신 버전 하나만 관리하고 안정 버전 구분은 만들지 마. 수정 범위는 dfesta-japan으로 한정해 줘. [threedowon/dowon-dashboard](https://github.com/threedowon/dowon-dashboard)의 main은 GitHub에서 읽기 전용으로 참고해 줘. 두 저장소의 로컬 위치나 특정 PC에 의존하지 마.

1. Tool/releases/publish.py와 테스트, 각 앱의 빌드 및 버전 관리 방식을 먼저 확인해 줘. 기존 비공개 GitHub Releases의 windows-tools 태그와 최신 파일 이름을 유지해 줘.

| appId | 최신 EXE |
|---|---|
| signal-tester | Signal-Tester.exe |
| scenecast-editor | SceneCast-Editor.exe |
| scenecast-player | SceneCast-Player.exe |
| c1-studio | C1-Studio.exe |

2. 프로그램별로 버전을 독립 관리하고 EXE 빌드, 릴리스 라벨과 실행 중 보고 값이 같은 원본을 사용하게 해 줘. 라벨 형식은 기존 Signal-Tester 1.4.25 같은 형식을 유지하고 C1은 C1-Studio 20261219.123948 UTC 형식을 유지해 줘. 같은 버전으로 다른 바이너리를 덮어쓰지 마. SHA-256과 파일 크기를 확인하고 파일 교체 중 실패하면 기존 최신 파일을 복구해 줘.

3. 최신 파일을 바꾸기 전에 같은 릴리스에 이전 EXE를 Signal-Tester-1.4.25.exe처럼 원래 파일명에서 .exe 앞에 하이픈과 버전을 붙여 보관해 줘. 기존 아카이브와 타 프로그램 파일을 삭제하지 마. 동일 버전과 해시의 아카이브는 중복 생성하지 마. 릴리스 자산이 많아져도 페이지를 모두 조회해 줘.

4. 같은 릴리스에 software-center.json을 UTF-8로 관리해 줘. 최상위 객체에서 GitHub 자산 digest 전체 문자열(sha256: 뒤에 소문자 16진수 64자리)을 키로, 해당 버전의 한국어 변경 내역 문자열을 값으로 써 줘. 각 값은 4,000자 이하, 파일은 512,000바이트 미만이야. 기존 내역을 보존하고 실제 변경 내용만 기록해 줘. 동시에 두 배포가 서로의 내역을 덮지 않게 해 줘.

5. 실제 릴리스와 변경 내역 업로드가 모두 완료되고 임시 파일까지 정리된 뒤 Dashboard의 [Sync Software Center](https://github.com/threedowon/dowon-dashboard/actions/workflows/software-center.yml)를 한 번 호출해 줘. 실행 파일을 교체하는 기존 태그 방식이므로 새 릴리스 발행 이벤트에만 의존하지 마.

   - GitHub Actions 배포라면 성공한 배포 작업 다음에 별도 알림 단계를 추가해 줘. 로컬 배포는 액세스 토큰이 있으면 같은 API를 사용하고, 없으면 정기 동기화 안내만 표시해 줘. Dashboard 체크아웃, 로컬 Wrangler, Cloudflare 인증은 필요 없어.
   - 호출은 GitHub REST API의 `POST /repos/threedowon/dowon-dashboard/actions/workflows/software-center.yml/dispatches`로 보내고 본문은 `{"ref":"main"}`을 사용해 줘. 버전, 다운로드 URL, 인증 정보 등은 본문에 넣지 마. Dashboard가 고정된 비공개 릴리스에서 직접 조회해.
   - 즉시 호출을 사용할 경우 dfesta-japan의 Actions secret `DASHBOARD_DISPATCH_TOKEN`으로 대상 Dashboard 저장소에만 Actions 쓰기 권한을 가진 토큰을 전달해 줘. 다른 저장소의 기본 GITHUB_TOKEN에 의존하지 마. 이 권한은 다른 워크플로도 실행할 수 있으므로 신뢰하는 배포 단계에서만 사용해 줘.
   - 호출 성공은 실행 요청 접수만 의미해. 권한 문제나 전송 오류는 배포 결과와 구분해서 표시하고 EXE를 다시 올리지 않고도 알림만 재시도할 수 있게 해 줘. Dashboard는 매시 23분(UTC)에 정기 확인하고 수동 실행도 지원해. 실제 실행에는 [Dashboard 설정](https://github.com/threedowon/dowon-dashboard/blob/main/SOFTWARE-CENTER.md)이 필요해.

6. Signal Tester와 SceneCast Player가 기존 POST /native/operations/events 요청의 heartbeat 안에 appId와 appVersion을 선택 필드로 넣어 줘. 예를 들어 Player는 "appId":"scenecast-player","appVersion":"1.1.35" 형식이야. 실제 실행 중인 빌드의 버전을 v 접두어 없이 숫자 2~4구간으로 보고해 줘. 기존 source 값 player와 signal-tester는 변경하지 마. 실행·종료 heartbeat 모두 적용하고 기존 연결 JSON, 키, SQLite 기록, 재전송, traceId, 체험 집계를 보존해 줘. Editor와 C1은 기존 Operations 연결이 없다면 다운로드 대상으로만 유지하고 새 통신을 만들지 마.

7. AGENTS.md와 배포 문서에 이 규칙을 남겨 줘. 모의 GitHub, 모의 workflow_dispatch 호출과 토큰 누락·호출 실패, 모의 Operations로 버전 일치, 이전 파일 보존, 부분 실패 복구, 중복 배포, 구버전 설정 호환, 버전 보고 테스트를 작성하고 실행해 줘. 이번 작업에서는 실제 릴리스 교체, 운영 로그 전송, 운영 동기화 실행은 하지 마. 결과와 다음 실제 배포 명령을 알려 줘.
