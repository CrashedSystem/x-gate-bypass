# 기여 / 수정 안내

자세한 구조·동작·디버깅 방법은 [docs/HANDOVER.md](docs/HANDOVER.md)를 먼저 읽어주세요.

## 빠른 체크리스트

1. 수정 전후로 아래를 실행합니다.
   ```powershell
   node tools/audit.mjs          # 정적 품질 게이트(네트워크/동적코드/innerHTML 금지, 메타데이터·버전 검사)
   node --test tests/core.test.js
   node tools/build-userscript.mjs
   node tests/e2e.mjs            # 확장 로컬 12단계
   node tests/e2e-userscript.mjs # 유저스크립트 로컬 11단계 (모바일 뷰포트)
   node tests/qa-playwright.mjs  # QA 체크리스트 자동화 6단계 (팝업/옵션/모바일 설정 패널)
   # 네트워크 가능하면 실제 사이트 포함
   $env:LIVE='1'; node tests/e2e.mjs
   $env:LIVE='1'; node tests/e2e-userscript.mjs
   ```
   E2E 의존성: `npm install --no-save playwright-core` 후 Playwright Chromium 설치(`npx -y playwright@latest install chromium`). 브라우저 탐색은 `tests/lib.mjs`가 담당합니다.
2. 게이트 로직을 바꾸면 **단위 테스트(`tests/core.test.js`)에 해당 상태의 snapshot 테스트를 먼저 추가**하고, 가능하면 `tests/fixtures/`에 최소 재현 HTML을 추가한 뒤 E2E 단계도 추가합니다. 오탐 방지를 위해 음성 코퍼스 테스트도 유지합니다.
3. 게이트 엔진은 `src/core/engine.js` 하나입니다. 확장(`src/content/gate-bypass.js`)과 유저스크립트(`src/userscript/main.js`)는 얇은 어댑터이므로 엔진 수정은 대부분 한 파일에서 끝납니다. 어댑터의 `platform` 계약(`createEngine({enabled, rules, refreshSource, saveSource})`)만 유지하세요.
4. `detector.js`/`rules.js`/`engine.js`에서 특정 도메인 하드코딩 대신 일반 신호나 사용자 `rules` 옵션을 사용합니다. `engine.js`는 DOM만 쓰고 `chrome.*`/`GM_*`/네트워크 호출을 넣지 않습니다(audit가 검사).
5. 배포할 때는 `manifest.json`과 `package.json`의 `version`을 함께 올리고 `CHANGELOG.md`를 갱신한 뒤 `node tools/build-userscript.mjs`로 `dist/x-gate-bypass.user.js`를 재빌드해 함께 커밋합니다. `main`에 푸시되면 raw 설치 URL과 `@updateURL`이 자동으로 새 버전을 제공합니다. 실기기 수동 항목은 [docs/QA-CHECKLIST.md](docs/QA-CHECKLIST.md)로 확인합니다.
6. 정책상 실제 팔로우·가입·서버 제출 자동화, 서버 측 검증 우회, 사용자 데이터 외부 전송은 넣지 않습니다.

## 새 게이트 제보

GitHub Issues의 "새 게이트 신고" 템플릿으로 URL과 페이지 단계를 알려주세요. 비밀번호·토큰·개인정보가 담긴 링크는 올리지 마세요.
