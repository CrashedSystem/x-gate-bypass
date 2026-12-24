# Changelog

형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따르며, 버전은 `manifest.json` / `package.json`의 `version`과 일치합니다.

## [Unreleased]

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
