# Runtime — 기술 검증 계획

상태: 설계 후보. 실제 배포/브라우저 검증 미실행.

## 배포 및 런타임

GitHub Pages의 동일 origin 내 저장소별 경로를 유지한다. Community Shell은 iframe으로 게임을 표시하며 파티/접속 연결을 유지한다. 마을 렌더/시뮬레이션/오디오는 게임 입장 시 종료한다. 게임 종료 시 Worker, WebGL 자원, 이벤트, 오디오, 소켓을 정리하고 iframe을 제거한 뒤 마을을 복원한다. 정적 파일 사전 다운로드와 런타임 사전 실행은 구분한다.

브라우저 Dedicated Worker는 시뮬레이션/롤백, 메인 스레드는 렌더/UI/입력, Service Worker는 캐시/응답 처리, Cloudflare Worker 및 Durable Object는 서버 기능을 담당한다. iframe은 별도 CPU 스레드를 보장하지 않는다.

## SAB와 GitHub Pages

일반 Worker와 Transferable ArrayBuffer는 SAB의 격리 조건을 요구하지 않는다. SAB는 crossOriginIsolated 조건이 필요하며 최상위 문서, iframe, Worker, 리소스 정책을 함께 검증해야 한다. GitHub Pages는 임의 응답 헤더 직접 설정을 지원하지 않는 제약이 있다.

후보 A: Service Worker로 COOP/COEP 응답 헤더 추가. 최초 등록/재로딩, 게임별 scope, 기존 PWA 캐시 통합 검증 필요.
후보 B: Cloudflare 프록시로 실제 HTTP 헤더 설정. 요청 비용, 캐시, 경로, 독립 배포 호환 검증 필요.
Transferable 통신은 기존 GameKit 지원 계약에 따라 별도 검증한다. SAB 미지원 시 무조건 우회하거나 메인 스레드로 전환하는 정책을 여기서 확정하지 않는다.

동일 origin의 localStorage/IndexedDB/Cache Storage 이름을 게임별로 분리한다. Service Worker scope 및 manifest id/start_url을 검증한다.

## PoC 인수 기준

| 사례 | 기대 결과 |
| --- | --- |
| 독립 및 iframe 실행 | 같은 게임 기능, 기존 진입 경로 유지 |
| 격리 확인 | 부모/iframe/Worker의 실제 crossOriginIsolated 값 기록 |
| SAB 왕복 | 실제 공유 메모리 읽기/쓰기 및 Atomics 확인 |
| PWA 공존 | 캐시 업데이트 및 다른 게임 scope 침범 없음 |
| 두 클라이언트 이동 | 같은 launchId와 파티, 게임 자체 매칭으로 동일 세션 |
| 입장 실패/거절 | 무한 대기 및 강제 파티 해체 없음 |
| 게임 종료/반복 전환 | 이전 Worker/렌더/오디오 종료, 자원 누적 확인 |
| 모바일 | Android Chrome 및 iOS Safari 터치, 포커스, 백그라운드 복귀 |
| 성능 비교 | 동일 시드/장면에서 독립 대비 iframe FPS, P95 프레임 시간, backlog, 메모리 기록 |

측정 결과는 미실행 상태이며 성공을 가정하지 않는다. 실제 GameKit 모듈 및 기존 게임 코드와 대조 후 구현한다.

## 참고 자료

- [MDN SharedArrayBuffer](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/SharedArrayBuffer)
- [MDN postMessage](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)
- [coi-serviceworker](https://github.com/gzuidhof/coi-serviceworker)
- [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)
- [Cloudflare Durable Objects WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
