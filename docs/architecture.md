# Architecture — 책임 경계

상태: 합의된 방향을 기록한 초기 초안. 구체 API 및 배포 구현은 검증 전.

## 대전제

Community는 사람을 연결하고, 각 게임은 플레이를 연결하며, GameKit은 공통 기술을 제공한다.

## 소유권 (SSOT / Domain Autonomy)

| 영역 | 유일한 책임 주체 |
| --- | --- |
| Community 정체성, 파티, 마을, 이동 목적지, 접속 상태 | Community |
| 게임 메타데이터, 모드, 설정, UI/UX, 진입/종료 정책 | 개별 게임 |
| 게임 매칭, 방/세션, 입장 권한, 준비 상태, 넷코드, 규칙, 결과 및 저장 | 개별 게임 |
| 재사용 기술 및 검증된 공통 연동 계약 | GameKit |
| 배포 자동화 | Publisher 또는 기존 게임 CI |

Community가 보관하는 게임 활동 상태는 게임이 통지한 관찰용 정보이지 게임 세션의 원본이 아니다. 파티와 게임 세션은 별개 생명주기를 갖는다. 게임의 실제 참여자 명단과 Community 파티 명단은 서로 다른 의미다.

## 규칙

- Game Autonomy / Opt-in Integration: 게임이 Community를 지원한다. Community가 없어도 독립 실행한다.
- Context Propagation: Community는 유저와 파티 상황을 전달한다. 모드, 방, 매칭, 시작 시점을 결정하지 않는다.
- Community Agnostic / Open-Closed: 게임 ID별 기능 분기 및 게임별 UI 재구현 금지. 신규 게임 등록은 데이터 추가로 처리한다.
- Single Implementation: 독립/임베디드 실행은 동일한 게임 UI, 시작 경로, 시뮬레이션을 재사용한다. 실행 컨텍스트에 따른 적응만 허용한다.
- Party Continuity: 게임 종료와 파티 해체를 결합하지 않는다.
- Single Active Runtime: Shell은 유지하되 마을과 게임의 무거운 런타임을 동시에 실행하지 않는다.
- Independent Deployment: 개별 GitHub Pages 배포를 유지한다.
- Minimal Contract: 연동에 필요한 최소 정보만 공유한다.

## 경계

```mermaid
flowchart TD
    C[Community Shell: 마을 / 파티 / 이동] -->|Context| G[개별 게임: UI / 모드 / 매칭]
    G -->|Presence / Return| C
    C <--> CS[Community 서버: 파티 / 접속]
    G <--> GS[게임 서버: 자체 방 / 입력 중계]
    K[GameKit: 공통 기술] -.-> C
    K -.-> G
```

Community 서버는 개별 게임 서버의 방 생성이나 매칭을 조율하지 않는다. GameKit에서 공통 매칭 구현을 재사용하는 것은 허용하되 실행 책임은 게임에 있다.

## 정상 및 반례

두 명의 동일 파티가 쌀콩팡에 입장하면 게임이 1대1을 제안하거나 자체 UI에서 선택하게 할 수 있다. 소울모리는 동일 파티를 협동 레이드로 연결할 수 있다. Community는 둘의 차이를 알 필요가 없다.

Community가 모드별 난이도 UI를 복제하거나 roomId를 발급하거나 게임별 매칭 API를 호출하면 경계 위반이다. 게임이 파티 관계를 직접 변경하는 것도 위반이다. 변경이 필요하면 Community에 요청한다.

## 지식 관리

본 저장소가 제품 설계의 원본이다. 검증된 공통 계약만 GameKit/Reference로 승격하며 중복 원본을 만들지 않는다.
