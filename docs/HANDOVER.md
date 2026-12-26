# X Gate Bypass 인수인계 문서

이 문서는 다른 유지보수자가 코드를 처음 받았을 때 바로 이해하고 수정·배포할 수 있도록 정리한 문서입니다. 사용자용 설명은 [README](../README.md)를 보세요.

- 저장소: `https://github.com/CrashedSystem/x-gate-bypass`
- 배포 산출물: `dist/x-gate-bypass.user.js` (유저스크립트, raw URL로 설치)
- PC 확장: 저장소 루트를 `chrome://extensions` → 개발자 모드 → 압축해제 로드
- 라이선스: MIT ([LICENSE](../LICENSE))

---

## 1. 무엇을 하는 프로그램인가

X(트위터) 게시물의 외부 링크를 클릭했을 때 뜨는 **copy-link 게이트**를 자동으로 통과시키는 도구입니다.

copy-link 게이트의 공통 패턴:

1. X 게시물 링크를 붙여넣으라고 요구 (`x.com/<계정>/status/<숫자>` 형식 검사)
2. `@계정` 팔로우 버튼을 누르라고 요구 (실제 팔로우 여부는 검증하지 않고, 페이지 안 로컬 플래그만 봄)
3. (변형) 팔로우 클릭 후 N초 타이머 → continue
4. (변형) 가입 링크 열기 → UID 입력 → 팔로우 → 메인 링크 같은 다단계 위저드

정적 페이지는 이 검사를 모두 클라이언트 JavaScript로 하므로, 확장/유저스크립트가 사용자가 하던 입력·클릭을 대신 수행합니다. **서버가 실제 팔로우·가입·게시물 실존을 검증하는 게이트는 대상이 아니며 우회하지 않습니다.**

### 하지 않는 것 (정책)

- 실제 X 팔로우 요청/팔로우 페이지 열기 (팔로우 앵커의 기본 이동만 막고 페이지 핸들러만 실행)
- 외부 가입 페이지/카지노 링크 열기 (기본 이동만 막고 페이지 핸들러만 실행)
- 외부 서버로 데이터 전송, 분석/텔레메트리, 원격 코드 로드
- 서버 측 검증 우회, 실제 계정 생성

위저드의 UID 입력 등은 페이지가 **로컬에서 길이/형식만 검사**할 때만 더미 값으로 통과시킵니다. 서버 제출이 필요한 단계는 통과하지 못하고 수동 패널로 전환됩니다.

---

## 2. 저장소 구조

```
manifest.json                MV3 매니페스트. version의 단일 출처(single source of truth)
package.json                 npm 스크립트 모음 (의존성 없음)
src/
  core/rules.js              순수 함수: X URL 파싱/정규화, 사이트 규칙 매칭
  core/detector.js           순수 함수: 게이트 판별 + 후보 링크 유도
  core/engine.js             공용 게이트 엔진(DOM): 스캔 루프, link/follow/wizard 처리, 수동 패널, 토스트
  background.js              서비스 워커: 탭별 원본 X 게시물 상태(webNavigation 추적)
  content/x-capture.js       X 페이지에서 외부 링크 클릭 시 게시물 URL 캡처
  content/page-shim.js       MAIN-world(document_start): 'xgb-pretend-open' CustomEvent 동안 window.open()을 가짜 창으로 대체
  content/gate-bypass.js     확장 어댑터: 설정 로드 + engine 생성(확장 저장소/메시지/pretendOpen 브리지 연결)
  popup/                     툴바 팝업 (상태, On/Off, 원본 링크 직접 지정, 다시 실행)
  options/                   사이트별 직행 규칙 관리 + 동작 원리/한계 안내
  userscript/main.js         유저스크립트 어댑터 (GM 저장소, X 캡처, 설정 패널, 메뉴 명령)
tools/build-userscript.mjs   rules.js + detector.js + engine.js + userscript/main.js → dist/x-gate-bypass.user.js
tools/audit.mjs              정적 품질 게이트(네트워크/동적 코드/innerHTML 금지, 메타데이터·버전·권한 검사)
dist/x-gate-bypass.user.js   유저스크립트 빌드 산출물 (커밋 대상, @updateURL/@downloadURL 포함)
tests/
  lib.mjs                    E2E 공통 헬퍼(playwright-core/Chromium 탐색, Win/Linux/macOS)
  core.test.js               node:test 단위 테스트 (현재 28개, 음성 코퍼스 10종 포함)
  e2e.mjs                    확장 로드 E2E (로컬 13단계, LIVE=1 시 26단계)
  e2e-userscript.mjs         유저스크립트 E2E, 모바일 뷰포트 390×844 (로컬 12단계, LIVE=1 시 20단계)
  qa-playwright.mjs          QA 체크리스트 자동화 6단계(팝업 수동 저장/다시 실행/On-Off, 옵션 규칙 UI, 모바일 메뉴·설정 패널)
  fixtures/                  게이트/비게이트/모의 X 게시물 HTML 픽스처 (omimi·freedom 재현 포함)
docs/HANDOVER.md             이 문서
docs/QA-CHECKLIST.md         실기기(PC Chrome/Android/iOS) 수동 인수 테스트 체크리스트
CHANGELOG.md                 버전별 변경 기록
CONTRIBUTING.md              기여/수정 절차 요약
.github/workflows/ci.yml     CI: audit+단위+빌드 최신성, E2E(ubuntu Chromium으로 로컬 E2E 2종 + QA 자동화 실행)
```

레이어는 세 가지입니다.
- `rules.js`, `detector.js`: DOM·`chrome.*`·`GM_*`에 의존하지 않는 순수 함수. Node 테스트가 `require()`로 직접 불러오고, 브라우저에서는 UMD 래퍼가 `globalThis.XGate`에 붙입니다.
- `engine.js`: DOM만 쓰는 공용 게이트 엔진. `createEngine(platform)`으로 생성하며 `platform = { enabled, rules, refreshSource, saveSource, pretendOpen }`만 주입받습니다. `chrome.*`/`GM_*`/네트워크 호출은 넣지 않습니다(audit가 검사).
- 어댑터 2개(`content/gate-bypass.js`, `userscript/main.js`): 설정 로드·저장, X 클릭 캡처, 엔진 생성과 API 호출만 담당하는 얇은 코드입니다. **게이트 로직 수정은 `engine.js`/`detector.js` 한 곳에서** 하면 됩니다.
- `pretendOpen(ms)`: `clickWithoutNavigation()`이 합성 클릭 직전에 호출합니다. 확장은 동기 `CustomEvent('xgb-pretend-open')`로 MAIN-world `page-shim.js`에 전달하고, 유저스크립트는 `unsafeWindow.open`을 직접 감쌉니다. 그 사이 페이지 핸들러가 `window.open()`을 호출하면 실제 탭 대신 가짜 창(`closed`, `focus()`, `close()`, `location`, `document.write()` 등)을 반환해 페이지가 "열림"으로 인식하게 합니다.

---

## 3. 동작 흐름

### 3.1 원본 X 게시물 URL을 "기억"하는 경로 (확장)

1. X 탭에서 게시물 안 외부 링크 클릭 → `x-capture.js`가 클릭된 앵커의 `article[data-testid="tweet"]` 안에서 `a[href*="/status/"] time` 부모 링크를 우선 찾아 `https://x.com/<handle>/status/<id>`로 정규화 → background로 `x-click` 메시지(`postUrl`, `destUrl`).
2. `background.js`는 `chrome.storage.session`에 `tab:<tabId>` 상태와 `recentClicks`(최근 8개, TTL 90초)를 저장.
   - 같은 탭 이동: `webNavigation.onBeforeNavigate`에서 `xPostUrl` → `sourceUrl`로 승계.
   - 새 탭(`target=_blank`, t.co 경유): `onCreatedNavigationTarget`으로 `openerTabId` 기록 + `x-click` 메시지가 늦게 와도 자식 탭에 `sourceUrl` 전파.
   - 게이트 페이지가 `get-source`를 보내면 `resolveSource()`가 상태 → 최근 클릭(자기 탭/opener/목적지 일치) 순으로 찾아 반환.
   - `sourceUrl` TTL 10분, X 탭 상태 TTL 10분, 탭 닫히면 정리.
3. `webNavigation.onCommitted`/`onHistoryStateUpdated`에서 X URL이 상태 페이지면 `xPostUrl` 갱신, 아니면 비움.

### 3.2 원본 URL을 "페이지에서 유도"하는 경로 (확장·유저스크립트 공통, 기본)

기억한 URL이 없어도(모바일 X 앱에서 바로 넘어온 경우 등) 페이지 자체에서 정답을 만듭니다.

`deriveCandidateUrls(snapshot)`가 title, visible text, **모든 input의 placeholder/aria-label/label(숨겨진 단계 포함)**, **버튼의 text/aria-label/href**를 훑어
- `@handle` 패턴과 `x.com/<handle>` 패턴을 추출(예약어 `i`, `intent`, `share` 등 제외, 최대 4개)
- 후보: `https://x.com/<handle>/status/1000000000000000000` … 마지막에 `https://x.com/i/status/1000000000000000000`

왜 `status/1`이 아니라 19자리인가: 일부 게이트가 게시물 ID에 `\d{5,}` 이상을 요구합니다(omimi 사례). 실제 X ID는 19자리 스노우플레이크입니다.

### 3.3 게이트 탐지 (`detector.js`)

`collectSnapshot()`(어댑터)이 페이지를 plain object로 뜬 뒤 `detectGate(snapshot)`가 판정합니다.

snapshot 입력: `{ url, title, text(보이는 innerText), inputs[], buttons[] }`
- input: `{index, type, id, name, placeholder, ariaLabel, inputMode, label, visible, relatedButtons[]}`
- button: `{index, tag, type, id, name, href, text, ariaLabel, disabled, visible}`

**점수 요약**
- 텍스트: 강한 문구 정규식 `STRONG_TEXT_RES` +3, paste류 단어 + post-link류 단어 +2, `x.com` 언급 +1, `unlock`/`open the page` +1.
- 입력창: X 전용 힌트(`x.com`, `twitter.com`, `X post link`, `status/`, `post link`) +4, 일반 링크 힌트(`link|url|paste|링크`) +2, `type=url` +1, `inputmode=url` +1, label 힌트 +1. 검색/이메일/댓글/비밀번호 등 부정 힌트는 X 전용이 아니면 제외.
- 버튼: 긍정(`unlock|paste|open|continue|verify|submit|reveal|get|next|go|check`) +1, 강한 긍정(`unlock|continue|next|verify|submit|reveal`) +2, `type=submit` +1, 부정(`follow|login|sign in|share|repost|like|tweet|post|cancel|close|copy`) −3, `disabled` −2. 후보 풀 = 입력창 근처 버튼 + 전역 `Next/Continue/Proceed` 버튼(위저드의 Next가 form 바깥에 있는 경우 대비).

**판정 순서**
1. **보이는 링크 입력창**: `(score≥4 && text≥1) || (score≥3 && text≥2) || score≥6` → `step:'link'`.
2. `unlockedCue = /\bunlocked\b|\bure in\b|잠금 해제/` 가 보이면 아래 숨김 입력/팔로우/위저드 판정을 모두 건너뜀(잠금 해제 완료).
3. `hiddenXInput` = 가장 높은 점수의 입력창이 숨겨져 있고 X 전용(score≥4).
4. `findFollowStep(snapshot, hiddenXInput)`:
   - 팔로우 컨트롤: `follow` 단어 + (`@` / `on x` / `intent/follow` href / `x.com` href). **앵커+intent/follow href를 우선**(JS `window.open` 버튼보다 안전).
   - unlock 컨트롤: 강한 단어(`unlock|i followed|followed`) +4, 약한 단어(`continue|next|reveal|open|check`) +1 (단 `back|previous|cancel|close|copy|share|login|sign in|sign up|register|follow|repost|like` 제외). disabled/off/dim −2.
   - 허용 조합: 팔로우+unlock / 팔로우만(timer 문구 또는 hiddenX+강한 팔로우) / unlock만(timer 문구: `waiting|hit continue|ure good|follow to unlock|continue`). → `step:'follow'`, `follow`, `unlock`(없으면 null).
5. `hiddenXInput`이고 위가 아니면:
   - `WIZARD_CUE_RE`(`2 / 5`, `1 of 5`, `step 2 of 3`, `2단계`) + 보이는 Next/Continue **그리고** Back/Previous 버튼 → `step:'wizard'`.
   - `text.score ≥ 2` → `step:'link'` (숨김 입력 + 강한 문구, 예: willow 초기).
   - `STEP_CUE_RE`(`waiting|continue|hit continue|ure good|check|paste|copy|follow to unlock|unlock`) → `step:'follow'` (팔로우 대기/완료 상태).

> 새 게이트가 판정되지 않으면 `core.test.js`에 그 페이지의 snapshot을 그대로 넣는 단위 테스트를 먼저 만들고, 어떤 신호가 부족한지 확인한 뒤 **도메인 하드코딩 없이** 일반 신호를 추가하세요.

### 3.4 페이지 자동 조작 (`src/core/engine.js`의 scan 루프)

`createEngine(platform)`이 반환하는 API: `start()`, `setEnabled(bool)`, `setRules(rules)`, `getStatus()`, `rerun()`, `clearSource()`, `notify(text)`, `scheduleScan(ms)`.
- 확장 어댑터: `refreshSource` = background `get-source` 메시지, `saveSource` = `set-source` 메시지. 팝업 메시지(`xgate-status`/`xgate-rerun`)와 `storage.onChanged`를 엔진 API에 연결.
- 유저스크립트 어댑터: `refreshSource` = GM 저장소의 마지막 클릭 URL(TTL 10분), `saveSource` = `rememberClick`. 설정 패널/메뉴 명령이 엔진 API를 호출.

`scan()`은 최대 16회 반복하면서 매번 snapshot을 다시 떠 `detectGate`로 분기합니다.

- **link 단계 (`tryLinkAttempt`)**
  - 후보 URL 순서: 기억한 원본 URL → 페이지에서 유도한 handle URL들 → 일반 `i/status/<19자리>`.
  - 후보당 최대 2회 시도. 입력창에 native setter로 값 넣고 `input`·`change` 이벤트.
  - 제출: `submit.score ≥ 2`인 확실한 버튼은 바로 클릭. 애매하면(예: 옆에 클립보드 `Paste` 헬퍼만 있고 실제 동작은 입력창 Enter 핸들러) **Enter 키 이벤트를 먼저** 보내고, 130ms 뒤에도 게이트면 그 버튼 클릭.
  - 그래도 안 되면 합성 `paste` 이벤트(`ClipboardEvent` + `DataTransfer`, 실패 시 `Event` + `clipboardData` 정의) 후 다시 제출.
  - 성공 판정: `detectGate`가 더 이상 게이트가 아니거나 URL이 바뀜. 팔로우/위저드 단계로 넘어간 경우는 성공이 아니므로 루프가 이어서 처리.
  - 실패한 후보는 다음 후보로 넘어감(예: genius 페이지는 다른 계정의 기억된 URL을 거부하므로 유도한 `@geniusDZN` 링크로 폴백).
- **follow 단계 (`tryFollowUnlock`)**
  - unlock이 이미 활성화돼 있으면 클릭.
  - 아니면 `clickWithoutNavigation(followEl)`으로 팔로우 앵커의 기본 이동(`target=_blank` 새 탭)을 `window` 캡처 단계 `preventDefault()`로 막고 페이지 핸들러만 실행.
  - 180ms 간격 폴링: unlock이 활성화되면 클릭. 기본 3.4초, 본문/버튼에 `waiting`이 보이면 최대 32초까지 연장(omimi 8초 타이머, 소유자가 3~30초 설정 가능).
  - `clickWithoutNavigation`은 앵커 기본 이동만 막습니다. 페이지 핸들러가 직접 `window.open()`을 호출하는 경우까지는 막지 못합니다(아래 한계).
- **wizard 단계 (`tryWizardStep`)**
  - 보이는 비-X 텍스트 입력창이 있으면(예: UID) 더미 값(`123456789`→`12345678` 순환, email 힌트면 `test@example.com`)을 넣고 `submit|confirm|verify|save|apply|check|continue` 버튼을 찾아 클릭.
  - 없으면 활성화 컨트롤(`register|sign up|create|verify|join|connect|activate|start|confirm`, back/next/follow/copy/paste 제외)을 찾아 `clickWithoutNavigation`으로 로컬 핸들러만 실행(예: 가입 페이지 새 탭 차단).
  - 그다음 `findAdvanceControl`(`Next/Continue/Proceed` 최우선, 그다음 `unlock|open|check|reveal`)을 찾아 클릭. 로컬 액션을 했으면 시각적으로 `dim`이어도 클릭(페이지 핸들러가 자체 플래그로 판단). 로컬 액션이 없으면(마지막 "Main link" 단계 등) advance 자체를 클릭하고 진행 여부를 확인.
- **완료**: 게이트가 사라지면 `markUnlocked()` → 토스트, observer 중지.
- **실패**: 후보/시도 소진 → 왼쪽 아래 shadow DOM 패널(`#xgate-bypass-host`)에서 링크 직접 입력 후 재시도. `close=state.paused=true`.
- **재스캔 트리거**: DOM MutationObserver(450ms 디바운스), `visibilitychange`/`focus`/`pageshow`(팔로우하고 돌아온 경우), 초기 스케줄.

`clickWithoutNavigation`·`isControlDisabled`(`disabled`, `aria-disabled="true"`, class `off|disabled|is-disabled|dim`, `pointer-events:none`), `isVisible`(`aria-hidden="true"`/`inert` 조상, opacity 0, display/visibility, getClientRects)가 핵심 유틸입니다.

---

## 4. 실제로 테스트한 게이트 유형 (회귀 테스트 대상)

| 사례 | 유형 | 핵심 동작 | 테스트 위치 |
|---|---|---|---|
| `whatshouldipost.net` | 단일 입력, 호스트만 검사 | 아무 X 링크나 통과 → `endless.app/radar`로 이동 | LIVE, whatshouldipost snapshot |
| `willow-ember-vk7ub.deed.page` | 연속 팔로우 2단계 + 링크(4단계, 2026-12-26 개편) | ① follow @tifeoxweb(2.5초 뒤 `next: follow @trextxxy` 활성) → ② follow @trextxxy(2.5초 뒤 `next: paste a post link` 활성) → ③ `@tifeoxweb` 게시물 링크 → ④ `#s4` unlocked. `next: follow @…` 버튼은 팔로우 컨트롤이 아니라 진행(advance) 컨트롤로 판별해야 함(단위 테스트 `multi-follow gate`) | LIVE, e2e-userscript, gate-3step 픽스처 |
| `genius-remote-jobs.surge.sh` | 3단계(링크→팔로우→unlock) | `@geniusDZN` handle 검사. 다른 계정 기억 URL은 거부 → 유도 후보로 폴백 | LIVE (직접 + X 클릭) |
| `free-remote-jobs-right-now.deed.page` | 링크→팔로우→unlocked | 링크 아무 handle 허용, `#follow` 클릭 시 `#unlock` 활성(disabled attr) | LIVE (직접 + X 클릭) |
| `job-sites-drop.deed.page` | 링크→팔로우→목록 | 입력창 옆 `Paste`(클립보드) 헬퍼 vs `Continue` 제출 구분, `#follow` 클릭 시 `#gunlock` 활성(class off) | LIVE (직접 + X 클릭) |
| `omimi-stash.web.app/gemini-students/` | 팔로우 → 8초 대기 → continue → 링크 | `waiting` 상태 감지·32초 연장, `Decentralpapi` handle + 5자리 이상 status ID, 입력창 옆 `paste` 헬퍼뿐이라 Enter-first, 잠금 해제 문구 `boom. ure in.` | LIVE (직접 + X 클릭), omimi 단위 테스트 5개 |
| `freedom-from-porn.vercel.app` | 5단계 위저드 | 링크(아무 handle) → `#reg` 로컬 핸들러(카지노 탭 차단) → UID 8~9자 로컬 검사(더미 9자리) → `#follow` 로컬 핸들러(팔로우 탭 차단) → 마지막 Next가 `e=true` 설정 및 `window.open(rebootnation.org)` | LIVE, wizard 단위 테스트 4개 |
| 각종 픽스처 | 회귀 방지 | gate-simple(합성 paste 경로), gate-3step, gate-follow, gate-handle-hidden, gate-opaque(수동 패널), normal-form(오탐 방지) | 로컬 E2E |

---

## 5. 빌드·버전·배포 절차

1. **버전 올리기**: `manifest.json`의 `version`과 `package.json`의 `version`을 함께 올립니다(CI가 일치 여부 검사).
2. **CHANGELOG.md**에 변경 사항 기록.
3. **유저스크립트 재빌드**: `node tools/build-userscript.mjs` → `dist/x-gate-bypass.user.js` 갱신 (메타데이터 `@version`은 manifest에서 자동 반영). `dist`는 커밋 대상이며, CI가 빌드 결과와 diff가 없는지 확인합니다.
4. **테스트**: 아래 6장 참고. 최소한 `node --test tests/core.test.js`와 `node tests/e2e.mjs`, `node tools/build-userscript.mjs && node tests/e2e-userscript.mjs`를 로컬에서 통과시킵니다.
5. **커밋·푸시**: `main`에 푸시하면 raw URL(`https://raw.githubusercontent.com/CrashedSystem/x-gate-bypass/main/dist/x-gate-bypass.user.js`)이 즉시 새 버전을 제공합니다. Tampermonkey/Violentmonkey는 `@version` 증가 시 자동 업데이트(또는 raw URL 재방문으로 수동 갱신).
6. PC 확장은 별도 배포물 없음(저장소 압축해제 로드). 필요하면 Chrome Web Store/Vivaldi용 ZIP 패키징 가능.

---

## 6. 테스트

```powershell
# 정적 품질 게이트 + 단위 테스트 (의존성 없음, Node 18+ / 개발 당시 Node 24)
node tools/audit.mjs
node --test tests/core.test.js

# 확장 E2E (Playwright 번들 Chromium에 압축해제 확장 로드)
node tests/e2e.mjs                 # 로컬 픽스처/모의 X 13단계

# 유저스크립트 E2E (확장 없이 GM shim + 모바일 뷰포트 390x844)
node tools/build-userscript.mjs
node tests/e2e-userscript.mjs      # 로컬 12단계

# 실제 사이트 포함 (네트워크 필요)
$env:LIVE='1'; node tests/e2e.mjs            # 26단계 (로컬 13 + LIVE 13)
$env:LIVE='1'; node tests/e2e-userscript.mjs # 20단계 (로컬 12 + LIVE 8)

# QA 체크리스트 자동화 (팝업을 탭으로 열어 ?tabId=<id>로 대상 탭 지정, 옵션 UI, 모바일 메뉴/설정 패널)
node tests/qa-playwright.mjs                 # 6단계
```

- 의존성 설치(최초 1회): `npm install --no-save playwright-core` 후 `npx -y playwright@latest install chromium`.
- `tests/lib.mjs`가 `playwright-core`(로컬 `node_modules` → `PLAYWRIGHT_CORE_PATH` → 전역 npm)와 Chromium을 찾습니다(`CHROME_PATH`/`CHROMIUM_PATH` → `PLAYWRIGHT_BROWSERS_PATH`/`%LOCALAPPDATA%\ms-playwright`/`~/.cache/ms-playwright`/`~/Library/Caches/ms-playwright`의 최신 `chromium-*` → 시스템 Chrome/Edge). **브랜드 Chrome 137+는 `--load-extension` 플래그를 무시하므로 확장 E2E에는 Playwright 번들 Chromium이 필요합니다.**
- `HEADED=1`을 주면 창을 띄워 디버깅할 수 있습니다.
- 확장 E2E는 `context.route('https://x.com/**')`로 `tests/fixtures/mock-x-post.html`을 반환해 X 클릭을 흉내 냅니다.
- 유저스크립트 E2E는 `context.addInitScript`로 GM shim(`GM_getValue`/`GM_setValue`가 동기 XHR로 `https://gm.xgate.test` 라우트 저장소에 붙음, `GM_registerMenuCommand`는 `window.__xgbMenus`에 저장) + `dist` 스크립트를 주입합니다.
- 오프라인 픽스처: `gate-simple`, `gate-3step`, `gate-follow`, `gate-omimi`(타이머 1.4초로 단축), `gate-freedom`(5단계 위저드), `gate-handle-hidden`, `gate-opaque`, `normal-form`.
- 테스트 간 상태 격리: 확장은 `chrome.storage.session.clear()`, `job-sites-drop`의 `localStorage`는 CDP `Storage.clearDataForOrigin`, 유저스크립트는 `gmStore.clear()`. `gate-freedom.html?reset=1`은 픽스처 자체 저장 키(`rn-fixture`)를 초기화합니다.
- GitHub Actions: `unit-static-build`(버전 일치, 문법, 단위, audit, dist 최신성) + `e2e`(ubuntu, Playwright Chromium 설치 후 로컬 E2E 2종 + `tests/qa-playwright.mjs`). LIVE 테스트는 CI에 넣지 않습니다(외부 사이트 변동성).
- [docs/QA-CHECKLIST.md](QA-CHECKLIST.md)의 항목 중 실제 매니저 샌드박스·실제 휴대폰·실제 X 로그인 세션 외의 것은 모두 Playwright로 자동화되어 있습니다(팝업 UI는 `chrome-extension://<id>/src/popup/popup.html?tabId=<탭ID>` 훅으로 실제 툴바 팝업과 같은 스크립트를 구동). 픽스처 서버는 `tests/lib.mjs`의 `createFixtureServer()`를 E2E/QA가 공유합니다.

---

## 7. 새 게이트 지원 추가 레시피

1. 재현: 브라우저 개발자도구에서 입력창/버튼/숨김 단계/검증 정규식/성공 문구 확인. 가능하면 실제 페이지 HTML을 `tests/fixtures/`에 최소 재현본으로 저장.
2. 단위 테스트 먼저: 각 상태의 snapshot을 `tests/core.test.js`에 추가해 기대 `isGate`, `step`, `follow/unlock/submit` 인덱스, `deriveCandidateUrls` 결과를 고정.
3. 신호 추가는 일반화해서: 문구 정규식, 버튼 점수, `findFollowStep`/`hasWizardButtons`/`WIZARD_CUE_RE`/`STEP_CUE_RE`/`UNLOCKED_CUE_RE`, 후보 유도 소스(placeholder/aria/버튼 href 등). **도메인별 하드코딩은 넣지 말 것** — 사이트별 예외는 사용자 옵션 `rules`(도메인→직행 URL)로 처리.
4. 엔진은 `src/core/engine.js` 한 곳만 수정하면 확장·유저스크립트에 동시 반영됩니다. 어댑터의 `platform` 계약을 바꿀 때만 `gate-bypass.js`/`userscript/main.js`를 함께 수정하세요.
5. 오프라인 재현 픽스처를 `tests/fixtures/`에 추가하고 두 E2E 파일의 로컬 단계로 고정한 뒤, LIVE 단계는 스모크로만 추가합니다. `node tools/audit.mjs` → `node tools/build-userscript.mjs` → 단위/E2E 전체 실행.
6. 성공 판정은 "게이트가 더 이상 감지되지 않음 or URL 변경"입니다. 상태가 바뀌는 중간 단계(팔로우 대기, continue 대기, 위저드 중간 단계)를 `isGate:false`로 오판하면 즉시 성공 토스트가 뜨며 멈춥니다. 새 상태마다 단위 테스트로 "아직 게이트임"을 확인하세요.
7. 오탐이 의심되면 `tests/core.test.js`의 음성 코퍼스 테스트(`negative corpus`)에 snapshot을 추가해 `isGate:false`를 고정하세요. 네트워크/동적 코드/`innerHTML` 대입을 추가하면 `tools/audit.mjs`가 CI에서 실패시킵니다.

---

## 8. 알려진 한계와 함정

- **서버 측 검증**: 실제 팔로우/게시물 실존/가입/토큰을 서버에서 확인하는 게이트는 우회 불가(의도된 범위 밖). 수동 패널로 전환됩니다.
- **`window.open` 직접 호출**: 합성 클릭 순간(`pretendOpen`, 기본 900ms)에는 `window.open()`이 가짜 창을 반환해 새 탭이 열리지 않습니다(확장 `page-shim.js` MAIN-world, 유저스크립트 `unsafeWindow.open` 스텁). 픽스처 `gate-follow-windowopen.html`로 두 엔진 모두 검증합니다. 다만 ① 핸들러가 `location.href = 'https://x.com/...'`처럼 직접 최상위 이동을 하거나 `<form target="_blank">`·`<a>` 기본 이동이 아닌 우회(meta refresh 등)를 쓰면 막지 못하고, ② 실제 Tampermonkey/Violentmonkey 샌드박스에서 `unsafeWindow.open` 덮어쓰기가 페이지에 반영되는지는 실기기 확인이 필요합니다(QA 체크리스트 B8). 위저드 마지막 Next가 `window.open(목적지)`를 호출하는 경우도 스텁이 막으므로 목적지 탭은 자동으로 열리지 않습니다(사용자가 `Open` 링크 클릭).
- **iframe / 닫힌 shadow DOM**: 게이트 스크립트는 최상위 문서에서만 실행되며 닫힌 shadow DOM 내부 입력창은 감지하지 못합니다.
- **X DOM 변경**: `x-capture.js`의 `article[data-testid="tweet"]`/`time` 링크 선택자가 바뀌면 기억 경로가 약해집니다. 이때도 페이지 유도 후보·수동 패널·직행 규칙은 동작합니다.
- **휴대폰 X 앱 인앱 브라우저**: 확장/유저스크립트가 실행되지 않습니다. X 설정에서 외부 브라우저로 열거나 인앱 브라우저 메뉴의 "브라우저에서 열기" 필요. X 앱에서 바로 넘어오면 기억 경로는 비어 있고 페이지 유도 경로만 사용.
- **모바일 브라우저 제약(2026-12 기준)**: Chrome for Android·iOS의 Chrome/Edge/Firefox는 확장 미지원. Android는 Edge(Tampermonkey/Violentmonkey)·Vivaldi 8.2+·Firefox Android, iOS는 Orion(Kagi, 확장 베타)+Violentmonkey 조합. Chrome 계열 MV3 Tampermonkey는 "사용자 스크립트 허용" 토글 필요. Kiwi는 2025-01 중단.
- **휴리스틱 오탐/미탐**: `normal-form.html`류 오탐 방지 테스트를 유지할 것. 문구를 넓히면 일반 로그인/뉴스레터/단축 URL 페이지에서 오탐이 생길 수 있음.
- **후보 URL의 19자리 더미 ID**: 실제 게시물이 아니어도 통과하는 클라이언트 검증용. 게시물 ID 실존을 서버가 확인하면 실패.
- **상태 저장소 차이**: 확장은 `chrome.storage.session`(탭별, 브라우저 종료 시 소멸) + `chrome.storage.local`(설정·규칙), 유저스크립트는 GM 저장소(`xgb:lastClick`, `xgb:enabled`, `xgb:rules`). 유저스크립트의 기억은 전역 1개(마지막 클릭 10분 TTL)라 탭 구분이 없습니다.
- **확장 host 권한 `<all_urls>`**: 모든 사이트에 스크립트 주입. 개인용 압축해제 확장 전제. 스토어 배포 시 심사/권한 최소화 고려 필요.

---

## 9. 디버깅 팁

- 페이지에서 `console` 대신 DOM 상태로 확인: 패널은 `#xgate-bypass-host`(shadow), 설정은 `#xgate-bypass-settings`, 토스트는 `#xgate-bypass-toast`.
- 확장 서비스 워커 로그: `chrome://extensions` → X Gate Bypass → "서비스 워커 검사". `chrome.storage.session` 내용은 그 콘솔에서 `chrome.storage.session.get(null)`.
- 콘텐츠 스크립트는 `scan()` 내부 오류를 `console.error('XGB scan error', ...)`로 남깁니다(서비스 워커/확장 콘솔 또는 페이지 콘솔).
- 유저스크립트는 Tampermonkey 대시보드 → 편집기에서 `console.log` 추가 후 모바일 USB 디버깅(Android Chrome remote devtools) 또는 데스크톱 브라우저에서 재현.
- 임시 디버그 스크립트를 `tests/`에 만들었다면 커밋하지 말고 삭제.

---

## 10. 권한·개인정보·보안

- 확장 권한: `storage`, `webNavigation`, `<all_urls>`. 네트워크 요청을 스스로 보내지 않음(외부로 나가는 fetch/XHR 없음).
- 유저스크립트 `@grant`: `GM_getValue`, `GM_setValue`, `GM_registerMenuCommand`만 사용, `@noframes`.
- 저장 데이터: 원본 X 게시물 URL(마지막 클릭/탭별), On/Off, 사이트 규칙. 모두 로컬.
- 비밀번호/토큰/쿠키를 읽거나 전송하지 않음. 페이지 내용을 외부로 보내지 않음.
- 의존성 없음(`package.json` dependencies 없음). 공급망 위험 최소화를 위해 외부 라이브러리 추가 지양.
- 정적 검증: `node tools/audit.mjs`가 런타임 소스와 `dist`에서 `fetch`/`XMLHttpRequest`/`sendBeacon`/`WebSocket`/`eval`/`new Function`/`document.write`/`innerHTML =`/원격 스크립트를 금지하고, 유저스크립트 메타데이터(`@grant` 4종: `GM_getValue`, `GM_setValue`, `GM_registerMenuCommand`, `unsafeWindow`, `@noframes`, `@updateURL`/`@downloadURL`, `@require`/`@resource` 없음), manifest 권한(`storage`, `webNavigation`만), manifest·package 버전 일치, `dist` 빌드 최신성을 확인합니다. CI의 `unit-static-build` job이 실행합니다. `unsafeWindow`는 `createPretendOpen()`의 `window.open` 스텁 용도로만 씁니다.
