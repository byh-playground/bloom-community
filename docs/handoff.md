# Community 개발 인수인계

## 최신 리팩토링 인계

이 문서 아래의 최초 인수인계는 변경 전 배경 기록입니다. 현재 브랜치에서 GameKit v0.69.6 고정, Worker 고정 틱·deadline, 파티 SSOT와 체크포인트 인계, 포즈 보간, WebGL2 아틀라스 배치, 변경 파일 lint 및 Pages 스테이징을 구현했습니다. 실행 계약과 반복 검수 명령은 [Runtime](runtime.md)이 원본입니다.

공개 광장 기준은 [PR #4 병합본](https://github.com/byh-playground/bloom-community/commit/b429a4ce09feb3b412595fb24f4d1214cdd10b8c)과 [Pages 배포](https://github.com/byh-playground/bloom-community/actions/runs/50435030628)입니다. 이 기준에서 모바일 전체 화면과 손잡기 연출을 유지합니다.

소울모리 단독 연습 왕복과 v1 SDK 계약은 [Integration](integration.md), 실제 두 앱의 검수는 [Runtime](runtime.md)을 봅니다. 다음 단계에서 온라인 정체성·파티를 붙이더라도 마을이 방을 배정하지 않습니다. 같은 티어가 원래 한 방에 모일 수 있으므로, 첫 채널에 한 좌석만 남긴 상태에서 파티 컨텍스트 유무를 대조 검수합니다. 핀모리와 장기모리는 이번 작업에 포함하지 않았습니다.

## 기준 및 목표

2026-12-19. 기준 main e4928c7adcc908a63388039442c0ccd3018538dc (PR #2 병합). 검증된 Stable 아님. 사용자 목표는 개발→검수→PR→머지→Pages 공개까지이며 별도 머지 승인 불필요. 결정 필요 또는 실제 장애물만 질문한다. 개인 PC/회사 PC 원격 실행 및 외부 Codex 사용을 임의로 하지 않는다.

## 확정된 제품 방향

공유 입력 기반 소셜 마을: 캐릭터와 소유자가 명확한 커서, 발밑 WASD 등 게임에 바인딩된 입력 표시, 모바일 연속 조이스틱, 손잡기/파티, 포털, 게임 복귀 후 관계 유지. AI와 실제 유저는 동일 입력/규칙, AI 참여 사실 공개.
Community는 정체성·파티·마을·이동을 소유한다. 게임은 자체 UI/UX·모드·매칭·방·세션·넷코드·규칙을 소유한다. SDK는 Context 전달과 생명주기 통신만 담당한다. 중앙 매칭, 게임별 분기, UI 자동 생성, 별도 게임 규칙 금지. 독립 실행 유지. docs/architecture.md, integration.md, runtime.md, prd.md 참조. 프로젝트에서 검증 후에만 공통 Reference/GameKit으로 승격.
초기 후보: 소울모리(bloom-soulmori), 쌀콩팡(rally-frontier), 넘모리(bloom-numori), 장기모리(bloom-janggimori), 핀모리(pinmori). 첫 실제 연동은 소울모리 확정. 장기모리/핀모리는 게임잼 테스트 중이므로 수정 금지. 이번 리팩토링은 Community만 수정.

## 현재 상태

PR #1 초기 Canvas 마을, GameKit input/FramePacer, 로컬 AI 3명, 손잡기, 포털 5종, 소울모리 독립 iframe 미리보기. PR #2에서 simulation-host/worker vendoring, src/simulation/runtime.js, frame.js, config.js, input.js, presentation/renderer.js 분리. Worker owns movement/AI/local party. main reads fixed pose bytes. explicit shared if crossOriginIsolated else transfer; no inline fallback. 실제 온라인/인증/파티 동기화/소울모리 세션 연동 없음. Canvas 임시 아트. 실제 브라우저 E2E 및 SAB 검증 없음. 작성 JS 기본 구문 검사만 수행. 제품 버전은 별도 확정하지 않음.
Pages: https://byh-playground.github.io/bloom-community/ ; 사용자 Pages Source를 Actions로 설정함. 초기 배포 run 50431549505 성공, PR #2 배포 run 50432585632는 마지막 확인 당시 queued. 최신 상태 재조회 필요.

## 필수 선행 조사

bloom-reference/AGENTS.md 전체를 범위별 조회하여 잘림 없이 읽고 관련 rules/development.md, ai-development.md, project-management.md, visual-ux.html, code-quality 예제를 읽는다. 이전 에이전트는 전체 읽기/상세 적용을 완료하지 못했다. bloom-gamekit README 모듈 색인 및 실제 README/types/source, dist 버전/해시, 소비 게임 사례를 확인한다. 핀모리 Worker 적용 사례는 읽기만 한다. GameKit simulation-host README 및 index.d.ts, input README, simloop README/index.d.ts는 이전에 조회했으나 최신 상태 재확인. 공통 기능은 새로 구현하지 않는다.

## 우선 작업 (순서대로)

1. 현재 Git 상태/기준 SHA/배포 확인. 규칙 ID별 전수 감사, 정상/반례 인수 기준과 동일 장면 기준선 확보. 기존 외형/조작 유지.
2. Worker의 자체 setInterval을 GameKit simloop createLoop + createDeadlineScheduler로 교체할 수 있는 실제 session 계약 검증. Worker가 논리 틱/AI/입력 적용/월드 소유. main은 입력 수집, 카메라, 보간, GPU, HUD, 오디오만. GameKit simulation-host의 reliable command/event lane과 fixed pose lane 사용. Worker 직접 생성 및 자체 SAB/transfer 구현 금지. shared/transfer 명시, inline 자동 전환 금지. WebRTC 필요시 GameKit packet transport 사용. 소켓/롤백은 후속 온라인 단계.
3. SSOT: 파티 원본과 표시 사본 구분, 초기 상태/설정 중복 제거, 명령과 상태 전이 분리, 입력 해제/실패/복귀/중복 클릭/Worker 종료 정리. AI와 유저 동일 입력 계약. ms 단위 및 기준 수치 데이터화. 불필요한 추상화 금지.
4. GameKit interpolation 적용, rendering WebGL2 배치 렌더러로 이관. 기존 화면 감성 유지, 실제 모듈 계약에 맞춰 아틀라스/배치/제출량 진단. 카메라/HUD 등 실제 필요 모듈 우선. 그래픽 변경 시 관련 검수 규칙 적용. 단순 파일 분리로 완료 처리하지 않는다.
5. 공통 Prettier/ESLint 설정, devDependencies/lockfile, 변경 파일 CI, vendor 제외. 기존 게임의 검증된 설정 참고. 임시 검증물은 레포에 남기지 않는다. 성능 측정은 correctness gate와 분리.
6. 실제 브라우저에서 이동/키 표시/커서/모바일 조이스틱/손잡기/포털/복귀/반복 전환/오류/Worker 모드 확인. 동일 seed/tick/viewport 전후 캡처, 실제 관찰물과 PASS/FAIL/미실행 기록. 브라우저 실행 불가 시 Reference의 원격 검수 폴백 조건 검토. 미검증을 완료라고 보고하지 않는다. PR 머지 및 Pages 배포 별도 확인. 사용자에게 공개 링크 제공.
7. 위 정합 작업 이후 실제 Community 온라인/파티 및 소울모리 연동 PoC. 동일 launchId/인증된 Context를 각 게임에 전달하고 게임 자체 세션 연결. SDK 계약은 검증 전 초안.

## 알려진 위반/부채

AI-021, AI-012: 자체 타이머 및 미적용 공통 모듈. DEV-001/002/013/014/035: 상태 소유권, 전이, 수치, 수명주기, 시간 정합 미완료. DEV-033/034: Canvas 임시 렌더, 배치/진단 없음. DEV-028~031: 포맷/린트/CI 없음. AI-013/015/017 및 PM-010: 실제 관찰/결정론 비교/검증 기록 부족. PM-006: 검증 완료 전 사용자 요청으로 중간본 머지했으므로 Stable 아님. 이 목록은 전수 감사 결과가 아닌 알려진 최소 항목이다.
