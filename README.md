# BLOOM Community

[마을에서 플레이](https://byh-playground.github.io/bloom-community/)

별빛 광장에 들어가면 빈자리가 있는 채널에 자동으로 합류합니다. 한 채널에서 최대 20명이 AI 주민 3명과 함께 지낼 수 있습니다. 다른 방문자를 누르면 손잡기를 요청합니다. 상대가 **수락**하면 두 사람이 파티가 되고, **손 놓기**로 헤어질 수 있습니다. 혼자 접속했을 때도 AI 주민과 손을 잡을 수 있습니다.

바닥을 누르거나 WASD·조이스틱으로 이동합니다. Q/E 또는 화면 가로 스와이프로 시점을 돌리고 R로 정면에 복귀합니다. 건물을 누르면 캐릭터가 입구까지 걸어갑니다. 소울모리 입구에서 0.3초간 멈추면 신전에 들어갑니다.

장판을 누르면 캐릭터가 걸어갑니다. 직접 장판 위에 0.3초 동안 서도 됩니다. 쇼케이스(전투 시연·특징·규칙)와 장비 관리는 신전에서 열리고, 싱글과 멀티는 해당 전투로 이어집니다. 진행 막대가 차기 전에 움직이면 취소됩니다. 장비와 진행도는 같은 브라우저에서 소울모리를 직접 열 때와 공유합니다. 게임을 플레이하는 동안에도 마을 연결이 유지되면 파티가 이어집니다. 멀티 장판에서는 소울모리의 기존 공개 매칭에 각자 참가합니다. 마을 파티가 같은 레이드에 자동 입장하지는 않습니다.

Community는 사람을 연결하고, 각 게임은 플레이를 연결하며, GameKit은 공통 기술을 제공합니다.

## 로컬 실행

Node.js 22.x(22.13 이상) 또는 24 이상을 사용합니다. 두 저장소를 같은 상위 폴더에 두고, 소울모리에서 먼저 `npm ci`와 `npm run build:pages`를 실행합니다. 다음 명령은 Community 루트에서 실행합니다.

```sh
npm ci
node qa/local.mjs . ../bloom-soulmori/_site 8000
```

[로컬 광장](http://127.0.0.1:8000/bloom-community/)을 서로 다른 브라우저 창에서 열면 마을에서 만날 수 있습니다. 이 서버는 두 앱의 정적 파일과 마을 WebSocket을 함께 제공합니다. `npm ci`로 개발 의존성인 `ws`와 `playwright`를 설치해야 합니다. 브라우저 자동 검수에는 `npx playwright install chromium`도 필요합니다. 채널 연결과 배포 방법은 [Runtime](docs/runtime.md)을 참고하세요.

- [PRD](docs/prd.md): 제품 목표와 사용자 경험
- [Architecture](docs/architecture.md): 책임 경계와 SSOT
- [Integration](docs/integration.md): Tiled 광장 편집과 게임 건물 등록
- [GameKit 의존성](gamekit.lock.json): 고정 배포 태그와 검증 해시
