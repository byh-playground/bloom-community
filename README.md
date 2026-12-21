# BLOOM Community

[마을에서 플레이](https://byh-playground.github.io/bloom-community/)

도트 주민이 입체 건물 사이를 오가는 HD-2D 소셜 마을입니다. Q/E 또는 화면 가로 스와이프로 시점을 돌리고 R로 정면에 복귀합니다. 바닥을 누르거나 WASD·조이스틱으로 이동합니다. 주민을 누르거나 손잡기 버튼으로 파티를 맺습니다. 건물을 누르면 캐릭터가 입구까지 걸어갑니다. 소울모리 입구에서 0.3초간 멈추면 신전에 들어갑니다.

장판을 누르면 캐릭터가 걸어갑니다. 직접 장판 위에 0.3초 동안 서도 됩니다. 쇼케이스(전투 시연·특징·규칙)와 장비 관리는 신전에서 열리고, 싱글과 멀티는 해당 전투로 이어집니다. 진행 막대가 차기 전에 움직이면 취소됩니다. 장비와 진행도는 같은 브라우저에서 소울모리를 직접 열 때와 공유합니다. 멀티는 소울모리의 공개 매칭을 이용하며 마을 파티 단위 입장은 지원하지 않습니다.

Community는 사람을 연결하고, 각 게임은 플레이를 연결하며, GameKit은 공통 기술을 제공합니다.

## 로컬 실행

광장과 소울모리를 함께 열려면 두 저장소를 같은 상위 폴더에 두고 아래처럼 별도 공개 폴더를 만듭니다. 소울모리에서 먼저 `npm ci`와 `npm run build:pages`를 실행합니다. 아래 명령은 Community 루트에서 실행합니다. 매번 비어 있는 대상 폴더를 사용하세요.

```sh
node tools/stage-pages.mjs ../local-pages/bloom-community
node -e "require('node:fs').cpSync('../bloom-soulmori/_site','../local-pages/bloom-soulmori',{recursive:true})"
python3 -m http.server 8000 --bind 127.0.0.1 --directory ../local-pages
```

브라우저에서 http://127.0.0.1:8000/bloom-community/ 를 엽니다. 별도 번들 없이 ESM으로 실행합니다. 검수·Pages 구성은 [Runtime](docs/runtime.md)을 참고하세요.

- [PRD](docs/prd.md): 제품 목표와 사용자 경험
- [Architecture](docs/architecture.md): 책임 경계와 SSOT
- [Integration](docs/integration.md): Tiled 광장 편집과 게임 건물 등록
- [GameKit 의존성](gamekit.lock.json): 고정 배포 태그와 검증 해시
