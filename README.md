# BLOOM Community

[마을에서 플레이](https://byh-playground.github.io/bloom-community/)

마을 주민의 커서와 누르는 키가 보이는 소셜 마을 프로토타입입니다. WASD 또는 모바일 조이스틱으로 이동하고, 클릭이나 손잡기 버튼으로 AI 주민과 파티를 맺습니다. 소울모리 포털에서 혼자 연습하고 마을로 돌아올 수 있습니다. 실제 온라인 파티와 공동 레이드 입장은 아직 제공하지 않습니다.

Community는 사람을 연결하고, 각 게임은 플레이를 연결하며, GameKit은 공통 기술을 제공합니다.

## 로컬 실행

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

브라우저에서 http://127.0.0.1:8000/ 를 엽니다. 별도 번들 없이 ESM으로 실행합니다. 검수·Pages 구성은 [Runtime](docs/runtime.md)을 참고하세요.

- [PRD](docs/prd.md): 제품 목표와 사용자 경험
- [Architecture](docs/architecture.md): 책임 경계와 SSOT
- [Integration](docs/integration.md): 게임 연동 계약 초안
- [GameKit 의존성](gamekit.lock.json): 고정 배포 태그와 검증 해시
