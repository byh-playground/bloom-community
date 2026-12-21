# BLOOM Community 작업 지침

작업 전 [BLOOM Reference AGENTS.md](https://github.com/byh-playground/bloom-reference/blob/main/AGENTS.md)를 전체 읽고 적용한다. 제품 고유 계약은 [Architecture](docs/architecture.md), [Integration](docs/integration.md), [Runtime](docs/runtime.md), [PRD](docs/prd.md)를 따른다. 초안 API를 확정 계약으로 간주하지 않는다. 검증되지 않은 지식을 공통 Reference나 GameKit으로 승격하지 않는다.

## 제품 버전

PM-001·PM-002에 따라 `index.html`의 `#communityVersion` 한 곳에서 커뮤니티 제품 버전을 관리한다. 사용자 동작이나 계약을 바꾸면 같은 PR에서 버전 변경 여부를 판정한다. 로딩, 오류, 광장, 대기방, 패널, 게임 실행 중에도 화면 왼쪽 아래에 항상 표시한다. SDK·GameKit·입장한 게임의 번호와 구분한다.
