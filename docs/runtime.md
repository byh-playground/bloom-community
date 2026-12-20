# Runtime — 마을 실행 및 검수

## 구현된 로컬 마을

| 경계             | 소유하는 데이터와 동작                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Dedicated Worker | 마을 위치, 주민 AI, 현재 입력, 논리 틱, AI 파티, 선택과 포털 판정                                     |
| GameKit          | simulation-host 명령/이벤트 및 포즈 레인, simloop 논리 및 deadline, interpolation, input, WebGL2 제출 |
| 메인             | DOM 입력, 모바일 조이스틱 모양, 표시 보간, 아틀라스 렌더, HUD, 포털 미리보기의 생명주기               |
| 독립 게임 iframe | 자체 입력·모드·매칭·세션·규칙. v1은 단독 연습용 launchId만 전달                                       |

고정 20 TPS는 `src/config.js` 하나에서 정합니다. GameKit `createLoop`가 논리 시간을 소유하고 `createDeadlineScheduler`가 다음 deadline에 깨웁니다. 시스템 시간 대신 완료 틱 번호와 `tickTime`을 써서 주민 AI를 진행합니다. 사람과 AI가 같은 월드 이동 함수를 사용합니다.

GameKit 명령/이벤트 레인은 입력·손잡기·포털 요청·일시 중단 체크포인트를 전달합니다. Worker가 파티의 유일한 원본입니다. 메인 HUD는 파티 이벤트를 표시할 뿐이며, 포즈 패킷은 틱과 주민당 위치·커서·입력·방향을 나타내는 8개 숫자만 담습니다. 메인은 방문 콜백 안에서만 읽고 GameKit 표시 런타임에 복사합니다. 화면은 Worker 상태를 수정할 수 없습니다.

마을을 떠날 때 Worker에 일시 중단을 요청하고, Worker가 만든 중립 입력 체크포인트를 한 번 전달받습니다. Worker·렌더·입력 정리가 끝난 후 iframe을 붙입니다. 복귀할 때는 iframe을 제거하고 체크포인트로 새 마을 Worker를 만듭니다. 위치·파티는 유지하지만 키 눌림을 복원하지 않습니다. 체크포인트는 메모리 내 인계 데이터이고 저장·로그인·온라인 재접속 계약이 아닙니다.

## 렌더링 및 GameKit 고정

[GameKit v0.69.6](https://github.com/byh-playground/bloom-gamekit/tree/v0.69.6)의 공식 배포본을 사용합니다. `gamekit.lock.json`은 태그, 참조 커밋과 배포 manifest에서 대조한 모듈 해시를 기록합니다. Pages는 복사 전에 모든 vendor 파일을 다시 확인합니다.

기존 배경·주민 외형·키·커서·포털의 표현을 아틀라스에 시작 시 준비합니다. Canvas2D는 텍스처 준비에만 쓰고, 실제 월드 프레임은 GameKit WebGL2의 단일 텍스처 배열에 제출합니다. 첫 플레이에 새 텍스처를 업로드하지 않습니다. `?debug=1`에서 HTML 루트의 `data-render-stats`로 틱·정점·드로우콜·프레임 텍스처 업로드를 확인할 수 있습니다. 성능 기준이 아니라 제출 구조의 진단입니다.

별빛 광장은 GameKit 카메라로 전체 뷰포트를 채웁니다. 포인터는 마지막 표시 카메라의 역변환을 사용하며, 파티원은 Worker의 동일 이동 처리로 진행 방향 옆을 따라갑니다. 위치와 바라보는 방향은 포즈 레인으로 전달합니다. 색·이름·입력 표시는 메인에서만 읽습니다. 손잡기·포털 열림 소리는 GameKit AudioPlayer를 사용하고 외부 음원·디코딩·자체 사운드 믹서를 추가하지 않습니다. 미리보기로 이동할 때 오디오와 카메라 관찰자도 정리합니다.

검수는 소프트웨어 WebGL 환경의 실제 브라우저 기능 검수입니다. 포털 조명은 미리 올린 아틀라스와 GameKit 셰이더의 알파로 표현하며 화면 전체 후처리 패스를 추가하지 않았습니다.

## 자동 주민 외형

첫 입장에서는 꾸미기 화면을 표시하지 않습니다. 로컬 방문자의 외형 ID를 시작 시 한 번 배정·저장하고,
광장·포털 복귀·같은 브라우저에서의 재접속은 같은 외형을 사용합니다. 브라우저 저장을 차단한 경우에는 현재 문서에서만 유지합니다.
기존 3인 AI 주민은 고정된 주민 ID에서 배정을 복원합니다. 게임 실행마다 외형을 다시 뽑지 않으며, Worker는 외형 데이터를 소유하지 않습니다.
복원할 온라인 계정이나 광장 간 전역 중복 예약은 이 단계에 없습니다.

생성 후보는 6개 체형, 8개 머리 장식, 4개 옷 외곽을 같은 리그의 손·발 위치 계약에 맞춰 합성합니다. 팔레트는 유효 조합
수를 늘리는 데 사용하지 않습니다. [Veloren의 체형별 조합](https://github.com/veloren/veloren/blob/master/common/src/comp/body/humanoid.rs)과
[DiceBear의 결정론적 기본 외형](https://www.dicebear.com/understand/how-avatars-are-made/)을 비교했습니다.
BLOOM은 [Glasbey의 구분색 선별 방식](https://strathprints.strath.ac.uk/30312/)을 큰 외곽 차이에 적용한
거리 기반 선별과 미사용 ID 배정을 조합합니다. 카탈로그 ID는 색이 아닌 고정 파츠 슬롯으로 구성합니다.
192개 조합 키와 100개 비중복 배정은 사람의 100개 외형 판별을 보장하지 않습니다.

광장에 실제로 등장하는 주민의 4방향·정지/보행 셀만 시작 시 GameKit 아틀라스에 올립니다. 새 GPU 리소스를 걷는 중에
만들지 않습니다. 기존 장소·체크포인트·손잡기 규칙은 유지하고, 발은 GameKit이 보간한 좌표의 실이동량을 따라 움직입니다.
좌표가 경계에 고정되면 키가 눌려 있어도 중립 발로 돌아옵니다. 손잡기 표시는 해당 외형과 방향별 손 좌표를 사용합니다.

## 호스팅

GitHub Pages에서 기존 사이트를 사용합니다. 응답이 격리되고 SharedArrayBuffer를 지원할 때는 shared Worker, 그 외에는 transferable Worker입니다. Worker가 시작되지 않으면 오류와 다시 시도를 제공하며 메인 스레드 시뮬레이션으로 전환하지 않습니다. 동작을 위해 격리용 Service Worker를 등록하지 않습니다.

소울모리 포털은 같은 출처의 게임을 iframe으로 열고, [Integration](integration.md)의 v1 브리지로 단독 연습 및 복귀를 연결합니다. 실제 멀티 연동·Context 인증은 후속 범위입니다.

## 반복 검수

```sh
npm ci
npx playwright install chromium
node tools/stage-pages.mjs /tmp/community-pages
npm run check:play -- /tmp/community-pages
BASE_SHA=<기준 커밋 SHA> npm run check:changed
```

검수 시나리오는 실제 버튼·입력·Worker 정리를 확인합니다. 브라우저는 외부 게임 페이지 대신 iframe 응답만 고정해서 정리/복귀를 검수합니다. 보존할 것: PC WASD와 blur 해제, 터치 한 번 누른 채 연속 조작/취소, 클릭·포털 닫기, 손잡기와 복귀, 두 번 연속 마을-게임 전환, Worker 오류와 재시도. HTTP 격리 헤더 서버에서 SAB도 실행합니다. 공개 브라우저의 외부 게임 접속과 실기기 GPU 지표는 이 검수와 별개입니다.

두 실제 앱을 함께 시험하려면 Community의 Pages 스테이징을 `/bloom-community/`, 소울모리 `npm run build:pages` 결과를 같은 HTTP 서버의 `/bloom-soulmori/`에 둡니다. `node qa/soulmori.mjs http://127.0.0.1:8000/bloom-community/`로 홈·로컬 전투·복귀·재입장, 잘못된 Window의 복귀 무시와 기존 저장 불변을 검증합니다. 이 시나리오에서는 외부 릴레이 접근을 막아 사용 여부만 검사하며 멀티 성능은 측정하지 않습니다.
