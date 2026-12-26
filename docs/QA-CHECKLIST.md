# 실기기 수동 인수 테스트 체크리스트

자동 테스트(Playwright Chromium + GM shim)로 검증되지 않는 **실제 브라우저 UI·확장 샌드박스·실기기** 항목입니다. 배포 전에 사람이 직접 수행하고 결과를 이슈/PR에 남겨주세요. (소요: 약 30분)

- 대상 버전: `manifest.json` / `dist`의 `@version`
- 테스트 일자 / 기기 / OS / 브라우저 버전:
- 결과 요약: PASS ___ / FAIL ___ / SKIP ___

## 자동화 범위 (Playwright, CI 포함)

사람이 해야 하는 것은 **실제 매니저 샌드박스·실제 휴대폰·실제 X 로그인 세션**이 필요한 항목뿐입니다. 나머지는 아래 스크립트가 매 실행마다 검증합니다.

| 체크리스트 | 자동화 | 실행/파일 |
|---|---|---|
| A1(로드·서비스 워커 활성), A2~A5(실제 게이트 7곳), A7(일반 페이지 미개입), A10(수동 패널), `window.open` 팔로우 버튼 "여는 척"(새 탭 0개), B3에 준하는 로컬 픽스처 전 흐름 | 자동 | `tests/e2e.mjs` (+`LIVE=1`), `tests/e2e-userscript.mjs` (+`LIVE=1`) |
| A8 팝업: 상태 표시, 수동 원본 링크 저장→해제, 통과 완료 상태·다시 실행, On/Off(Off 시 미개입·패널 없음 / On 시 해제) | 자동 | `tests/qa-playwright.mjs` QA-E1~E3 |
| A9 옵션: 규칙 추가 → 실제 리다이렉트 → 삭제 (UI 경유) | 자동 | `tests/qa-playwright.mjs` QA-E4 |
| B5 모바일 폭 패널, B6 메뉴/설정 패널(토글 Off→On 즉시 해제, 규칙 추가→즉시 이동→삭제) | 자동(모바일 뷰포트 390×844 + GM shim) | `tests/qa-playwright.mjs` QA-U1~U2, `tests/e2e-userscript.mjs` |
| A6 실제 X 로그인 세션에서 클릭, B1~B4·B7·B8 실제 Android 브라우저+실제 Tampermonkey/Violentmonkey(`unsafeWindow.open` 스텁 포함), C1~C3 실제 iOS Orion | **수동** | 이 문서 아래 표 |

```powershell
node tests/e2e.mjs                      # 확장 로컬 13단계
$env:LIVE='1'; node tests/e2e.mjs       # 확장 실제 사이트 포함 26단계
node tests/e2e-userscript.mjs           # 유저스크립트 로컬 12단계 (모바일 뷰포트)
$env:LIVE='1'; node tests/e2e-userscript.mjs  # 유저스크립트 실제 사이트 포함 20단계
node tests/qa-playwright.mjs            # 수동 체크리스트 자동화 6단계 (팝업/옵션/모바일 설정/메뉴)
```

## A. PC — Chrome 확장 (압축해제 로드)

사전: `chrome://extensions` → 개발자 모드 → 압축해제된 확장 프로그램 로드 → 저장소 루트 선택.

| # | 확인 항목 | 기대 결과 | 결과 |
|---|---|---|---|
| A1 | 확장 카드에 오류 배지 없음, 서비스 워커 "활성" | 오류 0 | |
| A2 | `https://whatshouldipost.net/` 직접 열기 | `https://endless.app/radar`로 자동 이동 | |
| A3 | `https://willow-ember-vk7ub.deed.page/` 직접 열기 | 팔로우 탭 없이 "unlocked: Venice AI"와 `open venice.ai` 노출 | |
| A4 | `https://omimi-stash.web.app/gemini-students/` 직접 열기 | 약 8~12초 뒤 "step 3 / unlocked"와 `open the access` 버튼, `#postLink`에 `https://x.com/Decentralpapi/status/1000…` | |
| A5 | `https://freedom-from-porn.vercel.app/` 직접 열기 | 약 7초 뒤 "Unlocked. Tap Open." / `#go`=`https://rebootnation.org`. 카지노(`r1iqpj.life`) 탭·X 팔로우 탭이 열리지 않음 | |
| A6 | X 게시물(예: `@Decentralpapi` 또는 테스트 계정)에서 외부 링크 클릭 → 같은 탭/새 탭 | 게이트 페이지가 자동 통과, 오른쪽 아래? 아니고 왼쪽 아래 토스트 표시 | |
| A7 | 일반 사이트 3곳 이상(로그인/검색/뉴스레터 폼) 열기 | 패널·토스트·입력값 변경 없음 | |
| A8 | 툴바 팝업: 상태 표시, On/Off 토글, "이 페이지에서 다시 실행", 원본 링크 직접 지정 | 각 동작 정상, Off 후에는 자동 동작·패널 없음 | |
| A9 | 옵션: 규칙 추가/체크박스/삭제 후 해당 도메인 새로고침 | 지정 주소로 바로 이동 | |
| A10 | 게이트 자동 실패 유도(단서 없는 테스트 페이지 등) | 왼쪽 아래 수동 패널 표시, 링크 입력 후 다시 시도 시 통과 | |

## B. Android — 유저스크립트

사전: **Edge for Android**(또는 Vivaldi 8.2+/Firefox Android) 설치 → 확장 메뉴에서 Tampermonkey 또는 Violentmonkey 설치 → Chrome 계열 Tampermonkey는 "사용자 스크립트 허용" 켜기.

| # | 확인 항목 | 기대 결과 | 결과 |
|---|---|---|---|
| B1 | 유저스크립트 raw URL을 브라우저에서 열어 설치 (또는 대시보드 → 유틸리티 → URL에서 설치) | 설치 화면에 이름 `X Gate Bypass`, 버전 표시, 설치 완료 | |
| B2 | 설치 후 X 앱 설정 → 접근성, 표시, 언어 → 탐색(또는 표시) → 링크 열기 → **외부 브라우저** 설정 | X 앱에서 링크가 Edge/선택 브라우저로 열림 | |
| B3 | X 앱 게시물 링크 → 외부 브라우저로 `willow` / `omimi` / `freedom` 열기 | A3~A5와 동일하게 통과 | |
| B4 | 모바일 브라우저에서 `https://x.com/...`(또는 모의 테스트)를 보고 외부 링크 클릭 | 원본 게시물 URL이 GM 저장소에 기억되고, handle을 숨긴 게이트도 통과 | |
| B5 | 수동 패널이 화면 밖으로 넘치지 않음(세로/가로), 버튼 탭 가능 | 패널 전체가 뷰포트 안에 표시 | |
| B6 | 매니저 메뉴 → "X Gate Bypass 설정" / "자동 우회 켜기/끄기" | 설정 패널 표시, 규칙 추가/삭제, On/Off 동작 | |
| B7 | 버전을 올린 테스트 빌드 배포 후 매니저에서 업데이트 확인 | 새 버전으로 갱신(또는 raw URL 재방문 시 갱신 안내) | |
| B8 | 핸들러가 `window.open()`으로만 팔로우 페이지를 여는 게이트(로컬 테스트 서버의 `gate-follow-windowopen.html` 또는 동일 유형 실제 페이지) | 새 탭이 열리지 않고(가짜 창 반환) 페이지가 "열림"으로 인식해 다음 단계로 진행. 실제 매니저 샌드박스에서 `unsafeWindow.open` 스텁이 동작하는지 확인 | |

## C. iOS — Orion (선택)

사전: Orion(Kagi) 설치 → ••• → Settings → Extensions에서 Chrome/Firefox 확장 켜기 → Extensions → + → Violentmonkey 설치.

| # | 확인 항목 | 기대 결과 | 결과 |
|---|---|---|---|
| C1 | Orion에서 유저스크립트 raw URL 열어 설치 | 설치 완료, Violentmonkey에 표시 | |
| C2 | `whatshouldipost.net`, `willow`, `omimi`, `freedom` 직접 열기 | A2~A5와 동일 | |
| C3 | iOS X 앱에서 링크를 복사해 Orion 주소창에 붙여넣어 열기 | 게이트 통과 | |

## D. 회귀 확인(선택) — 실제 사이트 LIVE 스모크

네트워크 되는 PC에서:

```powershell
node tools/audit.mjs
node --test tests/core.test.js
node tests/e2e.mjs
$env:LIVE='1'; node tests/e2e.mjs
node tools/build-userscript.mjs
node tests/e2e-userscript.mjs
$env:LIVE='1'; node tests/e2e-userscript.mjs
```

LIVE 테스트가 사이트 개편으로 실패하면 `docs/HANDOVER.md` 7장(새 게이트 지원 추가 레시피)에 따라 픽스처/단위 테스트를 갱신합니다.
