# Changelog

형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르며, 버전은 `manifest.json` / `package.json`의 `version`과 일치합니다.

## [Unreleased]

## [1.3.0] - 2026-12-26

### Added
- **팔로우/가입 "여는 척" 강화**: 합성 클릭 순간에만 `window.open()`을 가짜 창 객체로 바꿔 실제 새 탭/팝업이 열리지 않게 함.
  - 확장: MAIN-world `src/content/page-shim.js`(document_start) + 동기 `CustomEvent('xgb-pretend-open')` 브리지, manifest `world: "MAIN"` / `minimum_chrome_version: "111"`.
  - 유저스크립트: `@grant unsafeWindow`로 페이지의 `window.open`을 같은 방식으로 감쌈(가짜 창은 `closed`, `focus()`, `close()`, `location`, `document.write()` 등 최소 인터페이스 제공). 핸들러가 `window.open()`을 직접 호출하는 팔로우 버튼도 탭 없이 페이지 로컬 플래그만 세워 통과.
  - 엔진 `platform.pretendOpen(ms)` 훅을 `clickWithoutNavigation`(팔로우 클릭·위저드 활성화 클릭·마지막 Next)에서 호출. 위저드 마지막 Next의 `window.open(목적지)`도 실제 탭을 만들지 않음.
- 오프라인 픽스처 `tests/fixtures/gate-follow-windowopen.html`(버튼 핸들러가 `window.open`만 호출) + 확장/유저스크립트 로컬 E2E 단계: 새 탭 0개, `w`가 truthy로 반환되어 페이지가 "열림"으로 인식, 최종 잠금 해제 확인.

### Changed
- `tools/audit.mjs`: 런타임 파일 목록에 `page-shim.js` 추가, 유저스크립트 메타데이터 검사에 `@grant unsafeWindow` 포함.

### Tests
- 단위 28개, 확장 E2E 로컬 13단계 / LIVE=1 시 26단계, 유저스크립트 E2E 로컬 12단계 / LIVE=1 시 20단계, QA 자동화 6단계.

## [1.2.1] - 2026-12-26

### Added
- Playwright 기반 QA 체크리스트 자동화 `tests/qa-playwright.mjs` (6단계, CI e2e job에 포함):
  - 팝업: 수동 원본 링크 저장→단서 없는 게이트 해제, 통과 완료 상태·다시 실행, On/Off 토글(Off 시 게이트 미개입·패널 없음, On 시 해제)
  - 옵션 페이지: 규칙 추가 → 실제 리다이렉트 → 삭제 (UI 경유)
  - 유저스크립트(모바일 390×844): 메뉴 토글 Off/On(켜면 열려 있던 페이지 즉시 해제), 설정 패널 규칙 추가→즉시 이동→삭제
- `chrome.action` 팝업을 자동화에서 구동할 수 있도록 `popup.html?tabId=<id>` QA 훅 추가(실제 툴바 팝업 URL에는 쿼리가 없어 평소 동작 불변).

### Fixed
- `background.js`의 `set-source`/`get-source`/`clear-source`가 명시적 `msg.tabId`를 우선 사용하도록 수정(팝업을 탭으로 열어 자동화할 때 `sender.tab` 때문에 대상 탭이 아닌 팝업 탭 상태가 바뀌던 문제).

### Changed
- 픽스처 정적 서버를 `tests/lib.mjs`의 `createFixtureServer()`로 통합(E2E·QA 공용).
- `docs/QA-CHECKLIST.md`에 체크리스트 항목별 자동화 여부·스크립트 매핑 추가.

## [1.2.0] - 2026-12-26

### Changed
- 게이트 엔진을 `src/core/engine.js`로 단일화: 확장(`src/content/gate-bypass.js`)과 유저스크립트(`src/userscript/main.js`)는 얇은 어댑터만 유지(중복 ~500줄 제거, 엔진 API `createEngine(platform)`).
- E2E 공통 헬퍼를 `tests/lib.mjs`로 분리하고 브라우저 탐색을 Windows/Linux/macOS + `PLAYWRIGHT_BROWSERS_PATH`로 확장.
- 유저스크립트 메타데이터에 `@updateURL` / `@downloadURL` 추가.

### Added
- 오프라인 회귀용 픽스처 `tests/fixtures/gate-omimi.html`, `tests/fixtures/gate-freedom.html` 및 두 엔진(확장·유저스크립트) 로컬 E2E 단계.
- 음성(오탐) 코퍼스 단위 테스트 10종(블로그 댓글, 링크 단축, 페이지네이션, 가입+팔로우 푸터, 아티클 continue, 문의 폼, 웹사이트 URL 설정, 한국어 뉴스레터, 비밀번호 재설정, 택배 조회) + 버튼 aria-label handle 유도 테스트.
- 정적 품질 검사 `tools/audit.mjs` (런타임 소스·dist에 네트워크 호출/동적 코드/innerHTML 없음, 유저스크립트 메타데이터, manifest·package 버전 일치, 권한 고정).
- GitHub Actions `e2e` job (ubuntu-latest, Playwright Chromium 설치 후 확장·유저스크립트 로컬 E2E 실행), `unit-static-build` job에 audit 추가, actions v5로 갱신.
- 실기기 수동 인수 테스트 체크리스트 `docs/QA-CHECKLIST.md`.

### Fixed
- `next: follow @second`처럼 다음 단계 안내가 포함된 진행 버튼을 팔로우 컨트롤이 아니라 advance 컨트롤로 판별(연속 팔로우 2단계로 개편된 `willow-ember-vk7ub.deed.page` 대응, `multi-follow gate` 단위 테스트 추가).

### Tests
- 단위 28개, 확장 E2E 로컬 12단계 / LIVE=1 시 25단계, 유저스크립트 E2E 로컬 11단계 / LIVE=1 시 19단계. 실제 사이트 7곳(willow 4단계 개편 포함) 통과.

## [1.1.0] - 2026-12-24

### Added
- 위저드형 게이트(`n / m` 단계 카운터 + Next/Back + 숨김 X 링크 입력) 판별(`step: 'wizard'`)과 단계별 로컬 조건 처리:
  가입/확인 링크는 새 탭 차단 후 핸들러만 실행, UID·코드 입력은 더미 값(9자리→8자리→email) 입력 후 제출 버튼 클릭, Next/Continue 진행.
- 타이머 팔로우 게이트 지원: `follow → waiting → continue` 상태 감지, `waiting` 확인 시 폴링 한계를 3.4초→32초로 연장, 팔로우 완료 후 continue 컨트롤 클릭.
- 입력창 후보 URL 유도 시 숨겨진 입력창 placeholder/aria-label과 버튼 text/aria-label/href도 단서로 사용.
- 후보 URL의 게시물 ID를 19자리(`1000000000000000000`)로 변경(5자리 이상 ID를 요구하는 게이트 대응).
- 제출 버튼 판별: 전역 Next/Continue 버튼을 제출 후보에 포함, `type=url`과 `inputmode=url`을 각각 가점.
- 모호한 제출 컨트롤(클립보드 `paste` 헬퍼만 있는 경우)에서는 입력창 Enter 핸들러를 먼저 실행한 뒤 버튼 클릭.
- `isControlDisabled`에 `class="dim"` 추가, 약한 unlock 후보에서 "next: paste a post link" 같은 문구가 부정 단어(`post`)로 제외되던 문제 수정.
- 모바일용 유저스크립트 포트(`dist/x-gate-bypass.user.js`, `src/userscript/main.js`, `tools/build-userscript.mjs`)와 모바일 뷰포트(390×844) E2E(`tests/e2e-userscript.mjs`).
- 인수인계 문서(`docs/HANDOVER.md`), `CHANGELOG.md`, `CONTRIBUTING.md`, `LICENSE`, GitHub Actions CI, 이슈 템플릿, `package.json` 스크립트.

### Tested live
- `omimi-stash.web.app/gemini-students/` (직접 열기 / X 클릭 경유)
- `freedom-from-porn.vercel.app` (5단계 위저드)

## [1.0.0] - 2026-12-24

### Added
- Chrome/Edge MV3 확장: X 클릭 시 원본 게시물 URL 탭별 기억(`webNavigation` + `storage.session`), 페이지 단서 기반 후보 URL 유도, 게이트 자동 입력·제출, 팔로우 단계 무력화(새 탭/실제 팔로우 없음), 수동 패널, 팝업, 사이트별 직행 규칙 옵션.
- 코어 순수 모듈(`src/core/rules.js`, `src/core/detector.js`), 단위 테스트, 로컬 픽스처 + 실제 사이트 E2E.
- 공개 저장소 및 raw 유저스크립트 설치 URL.
