# Integration — 광장 건물과 게임 연동

## 광장에 3D 건물 등록하기

등록 전에 게임을 `community: true`로 공통 빌드하고 GitHub Pages에 게시합니다. 등록 PR과 main의 게시 작업은 `village/plaza.tmj`의 Game 항목에서 경로를 읽고 BLOOM Reference 검사로 공개된 로더와 빌드 파일의 실제 바이트를 대조합니다. 게임 저장소의 CI가 없어도 이 검사는 실행됩니다. 검사 실패 시 해당 게임을 먼저 고치고 동일한 워크플로를 재실행합니다.

1. Community의 [plaza.tmj](../village/plaza.tmj)를 Tiled로 엽니다. `Ground`, `Paths`, `Meadow`는 지면, `Grove`와 `Furnishings`는 나무와 가로등의 배치 기준입니다. `Events`의 `Block` 직사각형은 통행을 막습니다. 숨겨진 오브젝트 레이어는 눈 아이콘을 켜서 편집합니다.
2. 게임 저장소에서 `community/hd.json`, 건물 메시 JSON과 PNG 텍스처를 준비합니다. [소울모리의 생성기](https://github.com/byh-playground/bloom-soulmori/blob/main/scripts/build-community.mjs)를 예로 볼 수 있습니다.
3. 광장의 `Games` 레이어에 점을 추가합니다. 클래스는 `Game`, 이름은 게임 ID, 문자열 속성 `root`는 같은 출처의 배포 경로입니다. 점은 건물 바닥의 북서쪽 모서리입니다. 길과 문이 겹치거나 막히지 않도록 배치합니다. `Lot`은 준비 중인 가판대의 기준점입니다.
4. 게임을 먼저 배포한 뒤 광장을 배포합니다. 같은 위치에서 외형만 바꿀 때는 게임 쪽만 배포합니다. 건물 오류는 해당 장소에만 표시하며 광장은 계속 열립니다.

## 게임 실행 모듈 사전 로딩

게임 문서의 `<head>`에 실행 모듈을 한 번만 지정합니다. 브라우저가 문서를 읽을 때 모듈을 실행하지 않고 받아 둡니다. SDK는 같은 출처의 유효한 JS 주소가 하나일 때만 대기 준비를 승인합니다. 실행 주소를 별도로 조립하지 않습니다.

```html
<link rel="modulepreload" data-community-entry href="./src/main.js" />
```

`bootCommunityGame`의 `load(connection, importGame)` 안에서 `await importGame()`으로 본체를 실행합니다. 자체 패널을 제공하는 `joinCommunity` 클라이언트는 게임 실행 시 `await importCommunityGame()`을 호출합니다. GameKit PWA 릴리스에서 생성하는 버전 쿼리와 무결성 값은 링크에 유지합니다. 추가 모듈은 `data-community-entry` 없는 일반 `modulepreload` 링크로 지정합니다.

## 필수 쇼케이스

모든 게임의 `hd.json`에 `{ "id": "showcase", "name": "쇼케이스", "surface": "panel" }`을 등록합니다. 모든 인원 구간의 `actions`와 실내 장판에도 `showcase`가 있어야 합니다. 누락된 설정은 해당 장소에서만 입장을 차단합니다.

`bootCommunityGame({actions,load,showcase})`는 패널 동작을 자동으로 등록하므로 `actions`에는 게임 실행 동작만 전달합니다. `showcase`에는 제목 `title`(`{ko,en}` 쌍)과 조작 및 특징 문구 `tips`, 필요한 경우 `start(window)`만 지정합니다. 시연 주소 `src` 기본값은 `./?showcaseDemo=1`이고 준비 판정은 시연 문서가 첫 실제 화면을 재생할 때 루트 요소에 세우는 `data-showcase-ready="1"` 플래그 하나로 통일하므로, 게임은 `src`·`ready`를 선언하지 않습니다. 다른 격리 시연 문서가 필요한 게임만 같은 출처의 `src`를 덮어씁니다. `actions`의 단일 소스는 게임 코드의 actions 선언이며, `hd.json`의 `actions`는 쇼케이스를 앞에 붙인 같은 목록이어야 하고 각 게임의 정합 검사가 이를 강제합니다. 시연은 일반 저장, 공개 매칭과 분리합니다. 방에 들어오는 준비 시점에 SDK가 시연 iframe 로딩을 시작하므로 장판을 밟으면 캡션·팁·포스터(`poster`, 선택)와 준비된 시연이 즉시 표시되고, 아직 로딩 중이면 시연이 뒤에서 채워집니다. 닫으면 시연만 멈추고 문서는 상주해 재열기가 즉시이며, 게임 시작 전에 해제합니다. 자체 패널이 있는 게임도 `joinCommunity({actions,showcase,activate})`로 같은 쇼케이스 흐름을 쓰고, `actions`에는 쇼케이스를 넣지 않습니다.

## 게임 측 파일

게임의 공개 루트 바로 아래 `community/` 디렉터리에 매니페스트와 리소스를 둡니다. 기존 마을 코드를 수정할 필요가 없습니다. 게임이 추가될 때는 광장의 등록 데이터와 게임 쪽 파일만 바뀝니다. 소울모리의 실제 `hd.json`은 다음과 같습니다.

```json
{
    "version": 3,
    "sdk": 3,
    "id": "soulmori",
    "name": "소울모리",
    "building": "building.json",
    "interior": "interior.json",
    "actions": [
        {
            "id": "showcase",
            "name": "쇼케이스",
            "surface": "panel"
        },
        {
            "id": "equipment",
            "name": "장비 관리",
            "surface": "panel"
        },
        {
            "id": "solo",
            "name": "싱글 플레이",
            "surface": "game"
        },
        {
            "id": "multi",
            "name": "멀티 플레이",
            "party": true,
            "surface": "game"
        }
    ],
    "rooms": [
        {
            "minPlayers": 1,
            "maxPlayers": 1,
            "actions": ["showcase", "equipment", "solo", "multi"]
        },
        {
            "minPlayers": 2,
            "maxPlayers": 20,
            "actions": ["showcase", "equipment", "ready"],
            "startAction": "multi"
        }
    ]
}
```

- `building.json`의 `width`, `depth`는 통행을 막는 바닥의 폭과 깊이입니다. `door`는 오른쪽 또는 남쪽에 연결된 진입 영역 `[x,y,폭,깊이]`입니다. 소울모리의 크기는 168×67.2이고 문은 `[67.2,67.2,33.6,33.6]`입니다.
- `texture`는 같은 폴더의 PNG 파일 이름입니다. `faces`의 각 면은 꼭짓점 네 개의 `points`, 텍스처 안의 `uv` 및 선택적인 발광 강도 `light`(0~1)를 가집니다. 점의 순서는 이미지 좌상·우상·우하·좌하이며, `uv`는 픽셀 단위 `[왼쪽,위,폭,높이]`입니다.
- 점은 게임 건물의 로컬 `[x,y,z]`입니다. 동쪽이 +x, 남쪽이 +y, 위가 +z입니다. Tiled 원본 16픽셀이 월드 24단위에 해당합니다. 광장은 40×23칸 유한 직교 맵, 외부 TSJ 한 개, 무간격 PNG, 무압축 숫자 배열과 최상위 레이어를 사용합니다. 타일 뒤집기와 회전은 지원하지 않습니다.
- 건물을 누르면 캐릭터가 입구 중앙까지 걸어갑니다. 발이 문 영역 안에서 0.3초 동안 멈추면 건물 내부로 이동합니다. 움직이면 진행이 취소되며, 마을 복귀 후에는 문 밖으로 나갔다 다시 들어와야 합니다.

### 대표 예제 구성

소울모리는 쇼케이스 한 장판에서 전투 시연, 보스별 공략, 게임 특징과 규칙을 함께 제공합니다. 자막과 조작 설명은 소울모리가 소유합니다. 다른 게임도 `panel` 안에서 자체 시연을 구성할 수 있으며 Community에 별도 메뉴를 추가할 필요가 없습니다.

## 인원별 방 구성

`hd.json`의 최상위 `actions`에는 게임이 실행할 수 있는 동작을 등록합니다. 각 `rooms` 항목의 `actions`는 해당 인원에서 화면에 보일 장판 ID 목록입니다. `rooms`가 없으면 혼자만 입장할 수 있습니다.

- GameKit `selectRoomProfile(rooms, count)`가 양 끝을 포함한 정수 범위 `minPlayers`~`maxPlayers`에서 현재 인원에 맞는 항목 하나를 선택합니다. 범위 중복, 잘못된 선언 또는 해당 인원에 맞는 항목이 없으면 입장할 수 없습니다. 퇴장으로 인원이 바뀔 때를 고려해 1명부터 허용할 최대 인원까지 빠짐없이 선언하세요.
- 다인 방은 `ready`와 개인용 패널을 노출합니다. `startAction`은 전원 준비 후 실행할 `party: true` 게임 동작입니다. 다인 방의 장판 목록에서는 이 ID를 제외합니다. 소울모리는 `multi`를 전용 레이드 시작에 사용하고, 개인 방에서 같은 동작을 선택하면 공개 매칭으로 연결합니다.
- `ready`와 `exit`는 Community가 처리합니다. 게임의 최상위 `actions`나 SDK의 실행 동작에 등록하지 마세요. `ready`는 다인 방 목록에만 넣고, `exit`는 인원별 목록에서 빼세요. 실내 지도에는 두 장판의 좌표를 모두 제공합니다.

## 실내와 장판

`interior.json`은 첫 입장 때 읽습니다. 인원별로 해당 장판과 퇴장 장판을 골라 배치합니다. 다음은 실내 메시를 생략한 예입니다.

```json
{
    "version": 1,
    "bounds": {
        "left": 284,
        "right": 676,
        "top": 133,
        "bottom": 460
    },
    "spawn": [480, 335],
    "floor": "floor.png",
    "icons": "icons.png",
    "pads": [
        {
            "id": "showcase",
            "x": 382,
            "y": 180,
            "radius": 31,
            "icon": [0, 0, 24, 24],
            "color": "#ea9fef"
        },
        {
            "id": "equipment",
            "x": 578,
            "y": 180,
            "radius": 31,
            "icon": [24, 0, 24, 24],
            "color": "#ffbc57"
        },
        {
            "id": "solo",
            "x": 382,
            "y": 300,
            "radius": 31,
            "icon": [48, 0, 24, 24],
            "color": "#70e3a0"
        },
        {
            "id": "multi",
            "x": 578,
            "y": 300,
            "radius": 31,
            "icon": [72, 0, 24, 24],
            "color": "#a6afff"
        },
        {
            "id": "exit",
            "x": 480,
            "y": 430,
            "radius": 31,
            "icon": [96, 0, 24, 24],
            "color": "#ffdfa0"
        },
        {
            "id": "ready",
            "x": 480,
            "y": 270,
            "radius": 31,
            "color": "#70e3a0"
        }
    ]
}
```

- 바닥은 960×552 PNG입니다. 좌표는 월드 단위이며 왼쪽 위가 원점입니다. `bounds` 안에서 이동하며 `spawn`에서 시작합니다. 실내 카메라는 이 범위에 맞춰집니다.
- `pads`의 ID는 `actions`와 연결됩니다. 개수 제한은 없습니다. 원형 장판의 중심과 반지름, 6자리 HEX 색, 아이콘 시트의 영역 `[x,y,폭,높이]`을 설정합니다. 아이콘이 누락되면 기본 마름모를 표시합니다. 장판이 겹치지 않도록 배치합니다. `exit`는 광장으로 돌아가는 예약 ID입니다. 별도 복귀 버튼도 있습니다.
- 실내의 벽·장식은 선택 사항입니다. `texture`는 PNG 파일명, `objects`는 중심 x·y, width·depth·height, 건물과 동일한 faces 형식 및 선택적인 lamp 좌표를 가진 배열입니다. 실내 정점과 lamp는 절대 월드 좌표입니다. 장식은 통행을 차단하지 않습니다. [신전 생성기](https://github.com/byh-playground/bloom-soulmori/blob/main/scripts/build-interior.mjs)를 참고하세요.
- SDK 버전 불일치는 건물 단위로 차단합니다. 잘못된 장판·알 수 없는 표시 유형은 해당 항목만 제외합니다. 사용할 장판이 없거나 필수 실내 데이터가 올바르지 않으면 재시도하거나 광장으로 돌아갈 수 있습니다.

## SDK v3

공동 입장을 지원하려면 `hd.json`의 게임 동작과 `joinCommunity({actions})`에 모두 `party: true`를 선언합니다. SDK v3의 선택 항목입니다. 패널에서는 사용할 수 없습니다. 전원이 준비하면 호스트가 `activate(action, surface, {key, slot, size})`를 호출합니다. 게임은 `connection.party`에서 이번 출발의 공통 키 `key`, 본인의 순번 `slot`(0부터 `size - 1`까지), 참여 인원 `size`(2~20)를 읽습니다. 키는 저장하거나 로그에 남기지 마세요. 이 값은 계정 권한을 증명하지 않습니다. 장판의 준비 상태와 SDK의 `connection.ready()`는 별개입니다.

일행 전원의 게임 입장을 확인한 다음 각자 `connection.ready()`를 호출합니다. 입장 전 실패하면 `connection.requestReturn()`으로 돌아오며 개인 매칭으로 바꾸지 않습니다. 서로 다른 시도나 종료된 문서의 응답을 섞지 않습니다. 파티 컨텍스트가 없을 때는 게임의 기존 개인 진입 경로를 사용합니다.

동작 ID는 소문자로 시작하는 영문 소문자·숫자·하이픈 1~48자입니다. 각 게임은 [bridge.js](../src/integration/bridge.js)를 동일한 버전으로 사용하고, 실행 가능한 ID와 표시 방식 조합만 등록합니다. `panel`은 실내를 유지하고 입력을 잠시 멈춥니다. `game`은 Worker를 정리한 뒤 게임을 전체 화면에서 실행합니다. 동작의 의미와 저장·매칭·세션은 게임이 소유합니다.

```js
import { wantsCommunity, joinCommunity, importCommunityGame } from './vendor/community/bridge.js';

if (wantsCommunity()) {
    const actions = [
        { id: 'inventory', surface: 'panel' },
        { id: 'race', surface: 'game' },
    ];
    joinCommunity({
        actions,
        async activate(connection) {
            connection.onDeactivate(() => unmountAction());
            if (connection.surface === 'panel') {
                connection.onClose(async () => {
                    await finishSaving();
                    await connection.requestReturn();
                });
            }
            if (connection.surface === 'game') await importCommunityGame();
            await mountAction(connection.action, connection.signal, connection.requestReturn);
            connection.ready();
        },
    });
}
```

게임 문서마다 한 번 등록합니다. 실행 모듈은 브라우저가 자동으로 미리 요청합니다. 선택적 `prepare`는 추가 준비에만 사용합니다. 이때 저장이나 매칭, 오디오, 게임 루프를 시작하지 않습니다. 예시의 로딩·저장·화면 함수는 게임에서 구현합니다.

게임 동작을 시작할 때마다 새 실행 ID로 `activate`를 호출합니다. `ready` 장판의 상태를 바꾸거나 `exit`로 나갈 때는 게임을 실행하지 않습니다. 등록한 ID와 표시 방식이 일치해야 합니다. 패널은 `onClose`를 등록하고, 화면을 사용할 수 있을 때 `ready()`를 호출합니다. 실행 중 취소에도 `requestReturn()`을 사용할 수 있습니다. 종료 시 SDK가 `signal`을 중단하고 `onDeactivate`의 정리가 끝난 후 실내에 복귀합니다. 다음 패널은 같은 문서에서 최신 저장 상태를 읽어야 합니다.

| 상황                                  | 동작                                                                           |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| 첫 응답 12초 또는 화면 준비 45초 초과 | 다시 시도 또는 실내 복귀                                                       |
| 저장 중 닫기 요청                     | 저장 완료 후 정상 복귀. 10초가 지나면 더 기다리거나 경고 확인 후 강제 복귀     |
| 실행 중 응답 중단                     | 표시 중에 4초 주기로 응답을 점검하고, 16초 이상 응답이 없으면 복구 선택지 표시 |
| 정상 종료                             | 같은 대기방으로 복귀. 다시 준비할 때는 장판 밖으로 나갔다가 재진입             |

발신 창, 출처, SDK 버전, 실행 ID와 문서 ID를 확인합니다. 같은 출처의 신뢰할 수 있는 게임만 등록하세요. 연결은 인증이나 게임 권한을 부여하지 않습니다. SDK v3는 이전 버전과 호환되지 않습니다. 구버전을 자동 실행하지 않습니다.

## 등록 검증

테스트용 둘째 게임은 [qa/extensibility.mjs](../qa/extensibility.mjs)에 있습니다. 기존 광장에 등록 데이터와 게임 측 파일만 대입하고 여섯 번째 장판까지 실행합니다. [실행 및 검수 명령](runtime.md)을 참고하세요.

## 후속 범위

게임 계정 인증과 전투 채널 배정은 개별 게임이 담당합니다. 개별 게임의 세션 및 매칭 소유권은 [아키텍처](architecture.md)에 따릅니다.

## 두 사람이 직접 대전하는 게임

쌀콩팡(`rally-frontier`)의 건물 ID는 `rally`입니다. 한 명일 때는 `campaign`, `ai`, `online`이 열리고 두 명일 때는 `ready` 장판으로 `online` 동작을 시작합니다. 게임은 파티 컨텍스트가 있을 때만 대기방 연결을 사용합니다.

SDK v3의 `connection.sendSignal({from,to,message})`과 `connection.onSignal(listener)`로 두 자리 사이의 GameKit 연결 신호를 교환합니다. 구독은 반환된 함수로 해제합니다. 호스트는 iframe 출처, 문서와 실행 ID를 확인하고 서버는 방 ID와 출발 키 및 두 참가자의 소켓을 검사합니다. 두 사람의 게임이 시작되어도 재연결 신호를 처리하며 한쪽이 복귀·퇴장하거나 출발이 취소되면 전달을 끝냅니다. 게임 입력·판정과 결과는 게임이 관리합니다. 공개 대기열과 입장 키를 공유하지 않습니다.

### 공통 게임 시작과 연결

- 전체 화면 게임은 `bootCommunityGame({actions,load,showcase})`를 사용합니다. 독립 실행은 `load(null, importGame)`, 커뮤니티는 장판 활성화 시점에만 `load(connection, importGame)`을 호출합니다. 패널과 게임을 함께 제공하는 문서는 `joinCommunity`에 `showcase`를 함께 전달해 같은 프리로드·즉시 표시 흐름을 사용합니다.
- 두 명이 시작할 때 `connection.duel()`을 게임의 기존 GameKit 방 옵션에 병합합니다. 쌀콩팡과 장기모리는 일반 방, 블룸 발 배구는 동적 방의 연결 신호를 사용합니다. 인증된 두 좌석 외에는 전달하지 않고, 플레이 중에는 경기 입력을 마을 서버에 보내지 않습니다.
- 다인 게임의 개인별 예약은 GameKit `openParty`와 `createPartyLobby`가 담당합니다. 게임이 시작 조건과 정원, 예약 및 취소 정책을 제공합니다.
- SDK 원본은 `src/integration/bridge.js`와 GameKit 공식 배포 모듈 `community.generated.js`, `vendor/browser-loader.js`입니다. `sdk.lock.json`에 세 파일 해시와 GameKit 태그·dist 커밋을 고정합니다. 수동 복사·해시 편집은 하지 않습니다. 새 GameKit 태그로 올릴 때는 한 명령으로 dist 수신·manifest 대조·해시 계산·lock 생성·게임 설치·(바뀐 게임만) 버전 범프와 해시 자산 재생성까지 수행합니다.

    ```sh
    node tools/install-sdk.mjs --tag v0.69.16 --games ../bloom-soulmori ../rally-frontier ../bloom-takraw ../bloom-janggimori ../pinmori
    ```

    `--dry-run`은 바뀔 파일만 보고하고, `--no-bump`·`--no-regen`은 범프·재생성을 끕니다. 재생성은 각 게임에서 `npm ci`가 끝난 상태를 전제합니다. 고정된 SDK를 임의 디렉터리에 복사만 할 때는 기존처럼 `node tools/install-sdk.mjs ../bloom-takraw/src/community`를 씁니다. 해시 검사는 커뮤니티 스테이징·`check:changed`와 각 게임의 체크/빌드 진입점(`scripts/verify-community-sdk.mjs`, 장기모리는 `tools/`)에서 강제되며, 복사본을 손으로 고치면 실패합니다.
