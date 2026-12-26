# X Gate Bypass

[![CI](https://github.com/CrashedSystem/x-gate-bypass/actions/workflows/ci.yml/badge.svg)](https://github.com/CrashedSystem/x-gate-bypass/actions/workflows/ci.yml)

X 게시물의 외부 링크를 눌렀을 때 뜨는 **copy-link 게이트**("원본 X 게시물 링크를 복사해 붙여넣어야 열리는" 착지 페이지)를 자동으로 통과시키는 Chromium 확장 프로그램(Manifest V3)입니다.

예: `whatshouldipost.net`, `willow-ember-vk7ub.deed.page` 같은 페이지에서
1. 팔로우 버튼을 눌러야 다음 단계가 열리거나,
2. "X 게시물 링크를 붙여넣으세요" 입력창에 원본 게시물 링크를 요구하는 단계를

사람 대신 자동으로 채워 넣고 페이지 자신의 잠금 해제 동작을 실행합니다. "팔로우하고 돌아오면 잠금 해제" 단계는 **실제 X 팔로우나 새 탭 열기 없이** 페이지의 로컬 클릭 상태만 충족시켜 통과합니다(정적 페이지는 팔로우 여부를 실제로 검증하지 못하므로).

## 설치 (PC 확장 프로그램)

저장소: `https://github.com/CrashedSystem/x-gate-bypass` (클론: `git clone https://github.com/CrashedSystem/x-gate-bypass.git`)

1. Chrome(또는 Edge/Chromium)에서 `chrome://extensions` 를 엽니다.
2. 오른쪽 위 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다** → 이 폴더(`D:\projects\x-gate-bypass`)를 선택합니다.
4. 확장 아이콘을 눌러 자동 우회가 켜져 있는지 확인합니다(기본 켜짐).

> 참고: Chrome 137+ 정식 빌드는 명령줄 `--load-extension` 플래그를 막았습니다. `chrome://extensions` 화면에서 직접 로드하거나, 자동 테스트처럼 플래그가 필요한 경우 Playwright 번들 Chromium을 사용하세요.

## 모바일에서 쓰기 (유저스크립트)

**바로 설치할 주소**
- 유저스크립트: `https://raw.githubusercontent.com/CrashedSystem/x-gate-bypass/main/dist/x-gate-bypass.user.js`
- 저장소: `https://github.com/CrashedSystem/x-gate-bypass`

휴대폰 브라우저에서 위 유저스크립트 주소를 열면 Tampermonkey/Violentmonkey 설치 화면이 뜹니다. 또는 매니저 대시보드 → 유틸리티 → **URL에서 설치(Install from URL)** 에 주소를 붙여넣어도 됩니다. (설치 후 스크립트가 갱신되면 매니저가 자동 업데이트합니다.)

`dist/x-gate-bypass.user.js` 하나로 Android·iOS 모바일 브라우저에서 동작합니다. 코어(`rules.js`, `detector.js`)를 그대로 재사용하고, 팝업/옵션 대신 **유저스크립트 메뉴 명령 + 모바일 폭에 맞춘 설정 패널**(자동 우회 On/Off, 사이트별 직행 규칙, 기억된 게시물 지우기)을 제공합니다.

### 휴대폰에 깔 브라우저 (2026-12 기준)
| OS | 추천 | 이유 |
|---|---|---|
| Android | **Edge for Android** | 메뉴 ☰ → 확장 → Tampermonkey/Violentmonkey 설치 가능. 가장 간단 |
| Android | **Vivaldi 8.2+** | 주소창 퍼즐 아이콘 → Chrome Web Store에서 Tampermonkey/Violentmonkey 설치. "데스크톱 사이트" 모드 필요 |
| Android | **Firefox for Android** | ⋮ → 확장 → Tampermonkey/Violentmonkey. Android 호환 마크가 있는 애드온만 노출 |
| iOS | **Orion (Kagi)** | 설정(••• → Settings) → Extensions에서 Chrome/Firefox 확장 켜기 → Extensions → + 로 Violentmonkey 설치(베타) |
| 공통 | Chrome for Android, iOS의 Chrome/Edge/Firefox | 확장·유저스크립트를 지원하지 않음. Kiwi는 2025-01 중단 |

### 설치 순서
1. 위 브라우저를 설치하고 Tampermonkey 또는 Violentmonkey를 추가합니다.
   - Chrome 계열(MV3) Tampermonkey는 확장 세부정보에서 **"사용자 스크립트 허용(Allow User Scripts)"** 토글을 켜야 동작합니다.
2. `dist/x-gate-bypass.user.js` 파일을 휴대폰으로 옮긴 뒤, Tampermonkey 대시보드 → 유틸리티 → **파일 가져오기(Import from file)** 로 선택합니다. (또는 새 스크립트를 만들고 파일 내용을 붙여넣기)
3. X 앱에서 링크를 열 때는 **인앱 브라우저가 아니라 위 브라우저로 열리게** 하세요.
   - X 앱: 설정 → 접근성, 표시, 언어 → 탐색(버전에 따라 표시) → 링크 열기 → **외부 브라우저**
   - 또는 인앱 브라우저에서 길게 눌러 "브라우저에서 열기"
4. 유저스크립트 메뉴에서 **X Gate Bypass 설정** / **자동 우회 켜기/끄기**를 쓸 수 있습니다.

> X 앱에서 바로 외부 브라우저로 넘어오면 "원본 X 게시물 URL 기억"은 동작하지 않지만, 페이지에서 링크를 유도하는 1순위 방식과 팔로우 단계 무력화·수동 패널은 그대로 동작합니다. X를 같은 브라우저에서 보다가 링크를 클릭하면 마지막 클릭한 게시물 URL을 GM 저장소에 기억해 handle을 숨긴 게이트에도 사용합니다.

### 유저스크립트 다시 빌드
```powershell
node tools/build-userscript.mjs   # -> dist/x-gate-bypass.user.js
```

## 동작 방식

정적 게이트는 검증 로직과 "정답"이 페이지 안에 모두 있습니다. 그래서 URL을 기억하는 것에 의존하지 않고 다음 순서로 링크 후보를 만들어 시도합니다.

1. **기억한 원본 X 게시물 링크** — X에서 게시물 안의 외부 링크를 클릭하면 그 게시물의 `https://x.com/<계정>/status/<번호>` 를 탭별로 기억해 둡니다(새 탭으로 열려도 승계).
2. **페이지에서 유도한 링크** — 페이지에 보이는 `@handle`, `x.com/<handle>` 같은 단서로 `https://x.com/<handle>/status/1000000000000000000` 후보를 만듭니다. 예를 들어 `willow-ember-vk7ub.deed.page` 는 `@tifeoxweb` 만 요구하므로 X에서 오지 않고 직접 열어도 통과됩니다.
3. **일반 X 링크** — 아무 X 링크나 받는 게이트(예: `whatshouldipost.net`)용 `https://x.com/i/status/1000000000000000000`.

각 후보마다 입력창에 값을 넣고(`input`·`change`·`paste` 이벤트) 페이지의 잠금 해제 버튼(또는 폼 제출)을 실행한 뒤, 게이트가 완전히 사라졌는지 확인합니다. 입력 단계를 통과한 뒤 `follow @계정 on X` → `unlock` 형태의 팔로우 단계가 남아 있으면, 팔로우 링크의 기본 이동(새 탭 열기)을 취소한 채 페이지 자체 클릭 핸들러만 실행해 로컬 "팔로우 클릭됨" 상태를 만들고, 활성화되는 잠금 해제 버튼을 누릅니다(실제 X 요청·팔로우 없음). 페이지가 "unlocked" 상태가 되면 종료하고, 끝까지 통과하지 못하면 페이지 왼쪽 아래 패널에서 링크를 직접 붙여넣어 다시 시도할 수 있게 합니다.

### 기능

| 기능 | 설명 |
|---|---|
| 자동 통과 | 게이트 감지 → 후보 링크 입력 → 제출 → 성공 확인. 실패 시 다음 후보로 재시도 |
| 팔로우 단계 무력화 | "follow @계정 → unlock" 단계에서 새 탭/실제 팔로우 없이 페이지 핸들러만 실행 → 활성화된 unlock 클릭. `disabled`·`class="off"`·`class="dim"`·지연 활성화(1.5초 등)·"follow → N초 대기 → continue" 타이머(최대 32초) 처리 |
| 위저드 단계 자동 진행 | "게시물 링크 → 가입 페이지 열기 → UID 입력 → 팔로우 → 메인 링크" 같은 다단계 위저드에서 각 단계의 로컬 조건만 처리: 가입/확인 링크는 새 탭 없이 핸들러만 실행, UID·코드류 입력은 더미 값(9자리/8자리) 입력 후 제출, Next/Continue 클릭. 외부 사이트에 실제 가입하거나 전송하지 않음 |
| X 원본 게시물 기억 | X 게시물 클릭 시 `x-capture.js` 가 게시물 URL을 background로 전송. `webNavigation` 으로 같은 탭 이동·새 탭(t.co 경유 포함) 승계 |
| 수동 패널 | 원본을 모르거나 자동 통과가 안 되면 shadow DOM 패널에서 링크 입력 후 재시도 |
| 팝업 | 현재 탭 상태, 원본 X 게시물 표시, 전체 On/Off, 원본 링크 직접 지정, 다시 실행 |
| 사이트별 직행 규칙 | 옵션에서 `게이트 도메인 → 바로 열 주소` 등록. 예: `whatshouldipost.net → https://endless.app/radar` |
| 오탐 방지 | 로그인·뉴스레터·검색 등 일반 폼은 건드리지 않음(단위·E2E 테스트로 확인) |

### 파일 구조

```
manifest.json              MV3 매니페스트 (permissions: storage, webNavigation / host: <all_urls>)
src/core/rules.js          X 게시물 URL 파싱, 사이트 규칙 정규화/매칭 (순수 함수)
src/core/detector.js       게이트 판별 + 페이지에서 링크 후보 유도 (순수 함수)
src/core/engine.js         공용 게이트 엔진(스캔 루프, link/follow/wizard, 수동 패널, 토스트)
src/background.js          탭별 원본 X 게시물 상태(chrome.storage.session), webNavigation 추적
src/content/x-capture.js   X 게시물 안 외부 링크 클릭 캡처
src/content/page-shim.js   MAIN-world: 합성 클릭 순간 window.open()을 가짜 창으로 바꿔 새 탭/팝업 차단
src/content/gate-bypass.js 확장 어댑터 (설정 로드 + 엔진 생성, 팝업 메시지/저장소 변경 연결)
src/popup/*                팝업 UI
src/options/*              옵션(사이트별 직행 규칙, 동작 원리·한계 안내)
src/userscript/main.js     유저스크립트 어댑터 (GM 저장소, X 클릭 캡처, 설정 패널, 메뉴 명령)
tools/build-userscript.mjs rules.js + detector.js + engine.js + 어댑터 -> dist/x-gate-bypass.user.js 빌드
tools/audit.mjs            정적 품질 게이트(네트워크/동적 코드/innerHTML 금지, 메타데이터·버전·권한 검사)
dist/x-gate-bypass.user.js 모바일/데스크톱용 단일 유저스크립트 (빌드 산출물, @updateURL 포함)
tests/lib.mjs              E2E/QA 공통 헬퍼(Playwright/Chromium 탐색, 픽스처 서버)
tests/core.test.js         Node 내장 테스트 러너 단위 테스트 (음성 코퍼스 포함)
tests/e2e.mjs              Playwright + 압축해제 확장 로드 E2E
tests/e2e-userscript.mjs   Playwright(확장 없음, 모바일 뷰포트 390x844, GM shim) 유저스크립트 E2E
tests/qa-playwright.mjs    QA 체크리스트 자동화(팝업 수동 링크·다시 실행·On/Off, 옵션 규칙 UI, 모바일 메뉴/설정 패널)
tests/fixtures/*           게이트/비게이트/모의 X 게시물 HTML 픽스처 (omimi·freedom 재현 포함)
docs/QA-CHECKLIST.md       실기기 수동 인수 테스트 체크리스트
```

## 검증

```powershell
# 0) 정적 품질 게이트 (audit)
node tools/audit.mjs

# 1) 단위 테스트 (28개, 음성 코퍼스 10종 포함)
node --test tests/core.test.js

# 2) 확장 E2E: 로컬 13단계 / 실제 사이트 포함 26단계
node tests/e2e.mjs
$env:LIVE='1'; node tests/e2e.mjs

# 3) 유저스크립트 빌드 + E2E: 로컬 12단계 / 실제 사이트 포함 20단계 (확장 없이 GM shim, 모바일 뷰포트)
node tools/build-userscript.mjs
node tests/e2e-userscript.mjs
$env:LIVE='1'; node tests/e2e-userscript.mjs

# 4) QA 체크리스트 자동화 6단계 (팝업/옵션 UI, 모바일 메뉴·설정 패널)
node tests/qa-playwright.mjs
```

E2E 의존성은 `npm install --no-save playwright-core` 후 `npx -y playwright@latest install chromium`으로 준비합니다. Chromium 탐색은 `tests/lib.mjs`가 담당하며 Playwright 번들 Chromium을 우선 사용합니다(브랜드 Chrome 137+는 `--load-extension` 무시). 다른 브라우저는 `CHROME_PATH`로 지정하세요. GitHub Actions CI가 audit·단위·빌드 최신성 검사와 로컬 E2E 2종(확장·유저스크립트), QA 자동화(`tests/qa-playwright.mjs`: 팝업·옵션·모바일 설정/메뉴)를 실행합니다.

검증 항목:
- 같은 탭 클릭 → 3단계 게이트 자동 해제
- 새 탭 클릭 → 단일 단계 게이트 자동 입력 후 리다이렉트
- 새 탭 클릭 → 3단계 게이트 자동 해제(팔로우 클릭 없음)
- 일반 로그인/뉴스레터/검색 페이지 미개입
- X를 거치지 않고 직접 연 게이트 → 페이지 문구에서 유도한 링크로 해제
- 페이지가 계정을 언급하지 않는 게이트 → 기억한 X 게시물 URL로 해제
- 단서가 없는 게이트 → 수동 패널 → 사용자가 넣은 링크로 해제
- 사이트별 직행 규칙 리다이렉트
- 팝업·옵션 페이지 렌더링 및 규칙 추가/삭제
- 팔로우 단계가 있는 다단계 게이트: 새 탭을 열지 않고 팔로우 단계를 무력화해 최종 잠금 해제
- omimi형(팔로우 타이머→continue→Enter 제출) 픽스처와 5단계 위저드(가입 링크 로컬 처리→UID 더미→팔로우→메인 링크) 픽스처를 오프라인 E2E로 고정
- `window.open()`만 호출하는 팔로우 버튼: 가짜 창 반환(새 탭 0개)으로 "여는 척" 후 통과하는지 확장·유저스크립트 E2E로 고정
- 오탐 방지 음성 코퍼스 10종(블로그 댓글, 단축 URL, 페이지네이션, 가입+팔로우 푸터, 아티클 continue, 문의 폼 등)
- (LIVE=1) `whatshouldipost.net` → `https://endless.app/radar` 자동 이동
- (LIVE=1) `willow-ember-vk7ub.deed.page` → 2026-12-26 개편(4단계: 팔로우 @tifeoxweb → 팔로우 @trextxxy → 게시물 링크 → unlocked `#s4`)도 팔로우 클릭 없이 해제
- (LIVE=1) 위 두 사이트를 X를 거치지 않고 직접 열어도 해제
- (LIVE=1) `genius-remote-jobs.surge.sh` → 직접 열기/X 클릭 모두 3단계 해제(잘못된 handle이면 페이지에서 유도한 `@geniusDZN` 링크로 폴백)
- (LIVE=1) `free-remote-jobs-right-now.deed.page` → 직접 열기/X 클릭 모두 팔로우 단계 무력화 후 `#t3` "unlocked", `#go` 노출
- (LIVE=1) `job-sites-drop.deed.page` → 직접 열기/X 클릭 모두 팔로우 단계 무력화 후 5개 사이트 목록 노출
- (LIVE=1) `omimi-stash.web.app/gemini-students/` → 직접 열기 10초 내외, X 클릭(다른 계정 링크) 시 `@Decentralpapi` 유도 링크로 폴백. 팔로우 타이머(8초)→continue→게시물 링크 입력→`step 3`("open the access", `https://gemini.google/students/`)까지 자동 진행
- (LIVE=1) `freedom-from-porn.vercel.app` → 직접 열기 약 6~7초. 5단계 위저드(링크→가입 링크 로컬 처리→UID 더미 입력→팔로우 로컬 처리→Next) 후 `#go`=`https://rebootnation.org`, `Unlocked. Tap Open.` 확인. 가입(카지노) 링크·팔로우 탭은 열리지 않음

## 한계

- **서버 측 검증은 우회하지 못합니다.** 서버가 실제 팔로우 여부, 게시물 실존/소유, 토큰을 확인하는 게이트는 자동화 대상이 아닙니다. 이 확장은 클라이언트 측 복사·붙여넣기/링크 형식 검사 단계만 자동화합니다.
- **실제 가입·전송은 하지 않습니다.** 위저드 단계의 가입/확인 링크는 새 탭을 막고 페이지 자체 핸들러만 실행하며, UID·코드 입력은 길이/형식만 로컬에서 검사하는 경우에만 더미 값으로 통과합니다. 서버에 계정을 만들거나 API로 검증하는 단계는 통과하지 못하고 수동 패널로 전환됩니다.
- **실제 X 팔로우는 하지 않습니다.** 팔로우 단계는 팔로우 링크의 기본 이동만 막고 페이지 자체 클릭 핸들러를 실행해 로컬 플래그를 충족시키는 방식입니다. 클릭 핸들러가 `window.open` 으로 직접 새 창을 열거나, 서버에서 팔로우 여부를 확인하거나, 페이지가 팔로우 클릭 후 일정 시간이 지나야만 다음 단계를 허용하는 경우(최대 약 3.4초까지 대기)는 실패할 수 있으며 이때 수동 패널로 전환됩니다.
- **iframe 내부, 닫힌 shadow DOM** 안의 입력창은 감지하지 못합니다(최상위 문서, 열린 shadow DOM만).
- 사이트별 직행 규칙은 페이지 로드 시점에 적용됩니다. 규칙을 추가한 뒤 이미 열려 있던 탭은 새로고침이 필요합니다.
- X의 DOM 구조가 바뀌면 `x-capture.js` 의 게시물 URL 추출이 약해질 수 있습니다. 이 경우에도 페이지에서 유도한 링크·수동 패널·직행 규칙은 계속 동작합니다.

## 유지보수 / 인수인계

- [docs/HANDOVER.md](docs/HANDOVER.md) — 구조, 동작 흐름, 게이트 판별 규칙, 테스트 방법, 새 게이트 추가 레시피, 배포 절차, 알려진 한계

새 게이트 제보는 GitHub Issues의 "새 게이트 신고" 템플릿을 사용하세요.

## 권한과 개인정보

- `storage`: 설정·사이트 규칙·탭별 임시 상태 저장
- `webNavigation`: X → 외부 이동 및 새 탭 승계 추적
- `<all_urls>`: 모든 외부 페이지에서 게이트 감지 스크립트 + `window.open` 가짜 창 shim(MAIN world) 주입
- 유저스크립트 `@grant`: `GM_getValue`, `GM_setValue`, `GM_registerMenuCommand`, `unsafeWindow`(합성 클릭 순간 `window.open`을 가짜 창으로 바꾸는 용도로만 사용, 페이지 데이터 열람 없음)
- 네트워크 요청을 따로 보내지 않으며, 수집한 링크·상태는 브라우저 안(`chrome.storage.session` / `local`)에만 머뭅니다.
