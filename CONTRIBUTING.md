# 기여 / 수정 안내

자세한 구조·동작·디버깅 방법은 [docs/HANDOVER.md](docs/HANDOVER.md)를 먼저 읽어주세요.

## 빠른 체크리스트

1. 수정 전후로 아래를 실행합니다.
   ```powershell
   node --test tests/core.test.js
   node tests/e2e.mjs
   node tools/build-userscript.mjs
   node tests/e2e-userscript.mjs
   # 네트워크 가능하면 실제 사이트 포함
   $env:LIVE='1'; node tests/e2e.mjs
   $env:LIVE='1'; node tests/e2e-userscript.mjs
   ```
2. 게이트 로직을 바꾸면 **단위 테스트(`tests/core.test.js`)에 해당 상태의 snapshot 테스트를 먼저 추가**하고, 가능하면 `tests/fixtures/`에 최소 재현 HTML을 추가한 뒤 E2E 단계도 추가합니다.
3. 게이트 엔진(`gate-bypass.js`)과 유저스크립트 어댑터(`src/userscript/main.js`)는 거의 같은 코드입니다. 한쪽을 고치면 다른 쪽도 같이 고칩니다.
4. `detector.js`/`rules.js`는 순수 함수로 유지합니다(DOM, `chrome.*`, `GM_*` 금지). 특정 도메인 하드코딩 대신 일반 신호나 사용자 `rules` 옵션을 사용합니다.
5. 배포할 때는 `manifest.json`과 `package.json`의 `version`을 함께 올리고 `CHANGELOG.md`를 갱신한 뒤 `node tools/build-userscript.mjs`로 `dist/x-gate-bypass.user.js`를 재빌드해 함께 커밋합니다. `main`에 푸시되면 raw 설치 URL이 자동으로 새 버전을 제공합니다.
6. 정책상 실제 팔로우·가입·서버 제출 자동화, 서버 측 검증 우회, 사용자 데이터 외부 전송은 넣지 않습니다.

## 새 게이트 제보

GitHub Issues의 "새 게이트 신고" 템플릿으로 URL과 페이지 단계를 알려주세요. 비밀번호·토큰·개인정보가 담긴 링크는 올리지 마세요.
