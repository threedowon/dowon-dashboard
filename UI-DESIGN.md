# 대시보드 UI 디자인 기준

크기와 간격은 [ui-system.css](assets/ui-system.css)에서 관리한다. 카드와 픽셀 테마의 색상, 테두리, 그림자는 기존 테마가 담당한다. 하드웨어 구매표처럼 별도 문서를 만드는 경우에도 화면용 CSS를 마지막에 연결한다.

## 간격

| 쓰임 | 변수 | 크기 | 예시 |
| --- | --- | --- | --- |
| 가까운 요소 | `--ui-space-1` | 8px | 라벨과 입력란, 나란한 버튼 |
| 관련 항목 | `--ui-space-2` | 16px | 입력란 묶음 사이, 카드 그리드 |
| 독립된 영역 | `--ui-space-3` | 24px | 기본 정보, 연결 프로그램, 삭제 영역 사이 |

부모의 `gap`으로 간격을 한 번만 지정한다. 버튼마다 여백을 붙이지 않는다. 공간이 부족하면 버튼을 다음 줄로 보낸다.

## 화면 크기와 글꼴

| 역할 | 760px 이하 | 761px 이상 |
| --- | --- | --- |
| 기본 여백 `--ui-page` | 16px | 24px |
| 일반 버튼과 입력란 최소 높이 `--ui-control` | 48px | 40px |
| 제목 `.ui-title` | 20px | 24px |
| 소제목 `.ui-heading` | 18px | 18px |
| 본문과 버튼 `--ui-body` | 14px | 14px |
| 입력 글자 `--ui-field` | 16px | 14px |
| 보조 설명 `.ui-caption` | 12px | 12px |

기본 글꼴은 로컬 Pretendard Variable이다. 본문 줄 높이는 1.5, 제목은 1.3을 사용한다. 카드 테마의 700px 이하 화면은 바깥 8px와 안쪽 8px로 좌우 여백을 만든다. 넓은 화면의 제본 구멍과 탭 공간은 별도로 확보한다.

## 새 기능 예시

```html
<section class="ui-section">
  <h2 class="ui-title">PC 설정</h2>
  <div class="ui-stack">
    <label class="ui-field">PC 이름
      <input name="pcName" type="text">
    </label>
    <p class="ui-caption">기기 목록에 표시할 이름입니다.</p>
  </div>
  <div class="ui-actions">
    <button class="btn primary" type="submit">저장</button>
    <button class="btn" type="button">취소</button>
  </div>
</section>
```

독립적인 버튼 링크에는 `.ui-button`을 사용할 수 있다. 표 안의 작은 도구, 창 제어 아이콘, 홈의 파일 탭, 코드 편집기, 도면 좌표와 인쇄물은 고유 크기나 글꼴을 유지할 수 있다. 예외를 추가할 때는 이유를 CSS 주석으로 남긴다.

## 확인 방법

1. `npm test`로 공통 CSS 연결과 기존 기능을 검사한다.
2. Chrome과 Playwright가 있는 환경에서 `node scripts/smoke-ui-system.mjs`를 실행한다. Playwright가 없으면 `npm install --no-save --package-lock=false playwright`로 로컬에 설치할 수 있다.
3. 스크립트가 API 호출을 차단하고 두 테마의 각 화면에 예시 버튼을 추가해 360, 390, 760, 1366px에서 간격, 높이, 글꼴, 문서 너비를 확인한다. 실제 데이터가 필요한 목록과 팝업은 긴 이름과 여러 버튼을 넣고 별도로 확인한다.
