# Integration — 게임 지원 계약 초안

상태: API 이름, 필드, 인증 및 발견 방식은 제안이며 기존 게임 소스 대조 후 확정한다.

## 최소 Manifest

개별 게임이 배포하는 bloom.manifest.json 후보:

```json
{
    "schemaVersion": 1,
    "gameId": "rally-frontier",
    "name": "쌀콩팡!",
    "entry": "./index.html",
    "community": { "protocolVersion": 1 }
}
```

아이콘, 소개, 미리보기, 대략적 지원 인원 등은 필요할 때 선택적 메타데이터로 추가한다. 모드/설정/UI 스키마는 기본 계약에 포함하지 않는다. 인원 제한이 모드마다 다르면 게임이 판단한다. 기존 메타데이터가 있다면 생성/참조하여 중복 정의하지 않는다.

Registry는 승인된 게임의 manifest URL과 공개 상태만 관리한다. 상세 정보는 원본 manifest에서 읽거나 파생 캐시로 제공한다. 초기 수동 등록과 추후 배포 자동화는 검증 후 결정한다.

## Context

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
