# Integration — 광장 건물과 게임 연동

## 광장에 3D 건물 등록하기

1. Community의 [plaza.tmj](../village/plaza.tmj)를 Tiled로 엽니다. `Ground`, `Paths`, `Meadow`는 지면, `Grove`와 `Furnishings`는 나무와 가로등의 배치 기준입니다. `Events`의 `Block` 직사각형은 통행을 막습니다. 숨겨진 오브젝트 레이어는 눈 아이콘을 켜서 편집합니다.
2. 게임 저장소에서 `community/hd.json`, 건물 메시 JSON과 PNG 텍스처를 준비합니다. [소울모리의 생성기](https://github.com/byh-playground/bloom-soulmori/blob/main/scripts/build-community.mjs)를 예로 볼 수 있습니다.
3. 광장의 `Games` 레이어에 점을 추가합니다. 클래스는 `Game`, 이름은 게임 ID, 문자열 속성 `root`는 같은 출처의 배포 경로입니다. 점은 건물 바닥의 북서쪽 모서리입니다. 길과 문이 겹치거나 막히지 않도록 배치합니다. `Lot`은 준비 중인 가판대의 기준점입니다.
4. 게임을 먼저 배포한 뒤 광장을 배포합니다. 같은 위치에서 외형만 바꿀 때는 게임 쪽만 배포합니다. 건물 오류는 해당 장소에만 표시하며 광장은 계속 열립니다.

### 게임 측 파일

```json
{ "version": 2, "id": "soulmori", "name": "소울모리", "building": "building.json" }
```

- `building.json`의 `width`, `depth`는 통행을 막는 바닥의 폭과 깊이입니다. `door`는 오른쪽 또는 남쪽에 연결된 진입 영역 `[x,y,폭,깊이]`입니다. 소울모리의 크기는 168×67.2이고 문은 `[67.2,67.2,33.6,33.6]`입니다.
- `texture`는 같은 폴더의 PNG 파일 이름입니다. `faces`의 각 면은 꼭짓점 네 개의 `points`, 텍스처 안의 `uv` 및 선택적인 발광 강도 `light`(0~1)를 가집니다. 점의 순서는 이미지 좌상·우상·우하·좌하이며, `uv`는 픽셀 단위 `[왼쪽,위,폭,높이]`입니다.
- 점은 게임 건물의 로컬 `[x,y,z]`입니다. 동쪽이 +x, 남쪽이 +y, 위가 +z입니다. Tiled 원본 16픽셀이 월드 24단위에 해당합니다. 광장은 40×23칸 유한 직교 맵, 외부 TSJ 한 개, 무간격 PNG, 무압축 숫자 배열과 최상위 레이어를 사용합니다. 타일 뒤집기와 회전은 지원하지 않습니다.
- 건물을 누르면 입장 방법을 안내합니다. 발이 문 영역 안에서 1초 동안 멈추면 게임에 자동 입장합니다. 움직이면 진행이 취소되며, 마을 복귀 후에는 문 밖으로 나갔다 다시 들어와야 합니다.

## 이후 검토할 게임 컨텍스트

아래 형식은 제안입니다. 현재 구현은 문서 하단의 단독 연습 계약을 따릅니다.

```ts
interface CommunityContext {
    protocolVersion: 1;
    launchId: string;
    player: { id: string; name: string };
    party: null | {
        id: string;
        revision: number;
        leaderId: string;
        members: { id: string; name: string }[];
    };
}
```

launchId는 같은 포털 이동에 참여하는 클라이언트가 공유하는 상관 식별자다. player는 각자 다르다. party는 현재 관계의 스냅샷이다. roomId, mode, settings, 게임 시작 명령은 전달하지 않는다. launchId 자체는 인증 수단이나 게임 방 ID가 아니다.

## SDK 후보

```ts
interface CommunitySDK {
    getContext(): Promise<CommunityContext | null>;
    onContextChanged(callback: (context: CommunityContext) => void): () => void;
    reportActivity(activity: ActivityPresence): void;
    requestReturn(): void;
}
```

ActivityPresence는 준비/플레이/종료 등의 관찰용 상태 후보이며 게임별 세부 결과를 표준화하지 않는다. 독립 실행은 context=null로 처리한다. 임베디드 handshake 실패는 독립 실행으로 조용히 전환하지 않고 명시적으로 실패 처리한다.

## 연동 흐름

1. Community가 파티 이동 동의와 목적지를 확정하고 동일 launchId를 발급한다.
2. 각 브라우저 Shell이 게임 iframe을 로드한다.
3. SDK handshake 후 각자에게 인증된 Context를 전달한다.
4. 게임은 기존 UI를 사용하고 파티 상황을 반영한다.
5. 게임 자체 멀티플레이 계층이 참여자 검증, 중복 생성 방지, 방 선택/생성, 준비 및 시작을 처리한다. 동일 launchId는 연결 상관 키로 활용 가능하다.
6. 게임이 활동 상태를 통지한다. 종료 시 복귀를 요청하고 Shell은 런타임을 정리한다.

## 통신 및 보안

postMessage 또는 handshake 이후 MessageChannel 후보. 송수신 origin, window, 프로토콜 버전, 메시지 스키마, launchId를 검증한다. 같은 origin의 게임은 보안상 격리되지 않으므로 신뢰된 게임만 등록한다. 인증된 파티 컨텍스트를 게임 서버에서 검증할 수 있어야 하며 클라이언트 주장만 신뢰하지 않는다. 서명된 단기 증명 또는 서버 조회 방식은 PoC에서 결정한다. 비밀값을 URL에 넣지 않는다.

## 미확정

기존 쌀콩팡의 진입 함수와 매칭 API, SDK 실제 위치, 인증 방식, 파티 변경/재접속 처리, 타임아웃, 버전 호환, 게임별 복귀 정책. 중앙 세션 예약 API와 자동 UI 생성은 폐기된 방향이다.

## 구현된 v1: 소울모리 단독 연습 왕복

첫 단계는 서버·계정·공유 파티 없이 라이프사이클만 검증합니다. 위의 플레이어/파티/Activity 계약은 이후 설계 후보이고 지금 구현한 payload에는 없습니다.

1. 포털이 마을 Worker의 체크포인트를 받고 Worker·입력·렌더·오디오를 끝냅니다. 두 앱은 같은 출처의 별도 Pages 프로젝트 경로를 유지합니다.
2. iframe의 `bloomCommunity=1`은 연결 시도 표시일 뿐입니다. 소울모리는 iframe 안에서만 시도하고, 각 문서가 매번 새로운 boot ID로 준비를 알립니다. 마을은 활성 iframe의 출처·Window·계약 버전을 확인하고 launch ID만 보냅니다.
3. 소울모리는 부모의 출처·Window·boot ID를 검사한 뒤 기존 홈과 로컬 레이드로 이어집니다. 해시 이동이 문서를 다시 열어도 같은 launch에 새 boot로 연결합니다. 확인 실패는 숨은 독립/온라인 실행이 아니라 오류·다시 시도·마을 복귀로 처리합니다.
4. 홈의 ‘마을로’ 또는 전투 내 ‘마을로 돌아가기’는 현재 launch의 복귀 요청을 보냅니다. 전투는 기존 중도 종료 정산을 먼저 처리합니다. 마을은 iframe을 제거하고 체크포인트를 복원합니다.

launch ID는 인증·권한·방 ID가 아닙니다. 부모-자식은 같은 출처의 신뢰된 프로젝트이며, 이 연결은 임의의 게임을 격리하는 보안 샌드박스가 아닙니다. 닉네임·파티·방·모드 설정은 SDK로 전달하지 않습니다. 포털 내 연습 기록은 탭 안에서 해당 launch를 재로딩할 때만 이어가고, 소울모리 독립 진행 기록과 섞이지 않습니다.

SDK 원본은 `src/integration/bridge.js`, 소비 게임은 고정한 동일 파일을 `src/vendor/community/bridge.js`로 사용합니다. GameKit 공통 계약으로 아직 승격하지 않습니다. 소울모리 Pages를 먼저 배포합니다. 브리지 플래그가 없는 기존 포털은 영향을 받지 않습니다. 이후 Community Pages에서 핸드셰이크를 켭니다.
