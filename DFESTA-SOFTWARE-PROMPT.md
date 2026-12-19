# DFESTA Japan 채팅에 보낼 요청

dfesta-japan 저장소에서 Windows 실행 파일 배포와 Operations 버전 보고를 Dashboard의 Software Center 규격에 맞춰 줘. 최신 버전 하나만 관리하고 안정 버전 구분은 만들지 마. Dashboard 쪽 구현은 이미 배포했으니 이 저장소에서만 수정해 줘.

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

5. 실제 릴리스 업로드가 모두 성공한 뒤 이 PC에서는 python -B "D:\SourceTree\dowon-dashboard\scripts\sync-windows-tools.py"를 한 번 실행하도록 배포 과정에 연결해 줘. 경로는 설정 가능하게 하고 --initialize는 사용하지 마. 이 명령은 로컬 Wrangler 인증으로 검증된 EXE와 변경 내역을 Dashboard 비공개 R2에 동기화해. Python 3.11 이상과 Dashboard의 npm 의존성이 필요해. 동기화만 실패한 경우 릴리스 성공과 구분해 표시하고, EXE 재배포 없이 동기화만 재시도할 수 있게 해 줘. 토큰을 저장소, 로그, EXE에 넣지 마.

6. Signal Tester와 SceneCast Player가 기존 POST /native/operations/events 요청의 heartbeat 안에 appId와 appVersion을 선택 필드로 넣어 줘. 예를 들어 Player는 "appId":"scenecast-player","appVersion":"1.1.35" 형식이야. 실제 실행 중인 빌드의 버전을 v 접두어 없이 숫자 2~4구간으로 보고해 줘. 기존 source 값 player와 signal-tester는 변경하지 마. 실행·종료 heartbeat 모두 적용하고 기존 연결 JSON, 키, SQLite 기록, 재전송, traceId, 체험 집계를 보존해 줘. Editor와 C1은 기존 Operations 연결이 없다면 다운로드 대상으로만 유지하고 새 통신을 만들지 마.

7. AGENTS.md와 배포 문서에 이 규칙을 남겨 줘. 모의 GitHub, 모의 동기화, 모의 Operations로 버전 일치, 이전 파일 보존, 부분 실패 복구, 중복 배포, 구버전 설정 호환, 버전 보고 테스트를 작성하고 실행해 줘. 이번 작업에서는 실제 릴리스 교체, 운영 로그 전송, 운영 동기화 실행은 하지 마. 결과와 다음 실제 배포 명령을 알려 줘.
