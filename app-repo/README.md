# hyuk-eks 인프라 데모 대시보드

kubeadm으로 운영하던 3-Tier 이커머스 서비스를 Amazon EKS로 옮기면서, 클러스터의 동작(오토스케일링, 자가 복구, 캐시, 배포)을 화면에서 직접 실행하고 확인하기 위한 웹 애플리케이션.

> EKS 배포와 GitHub Actions 연동까지 마쳤고, 2026-12-29에 실제 클러스터에서 동작을 확인했습니다. 측정 결과와 시연 영상은 [프로젝트 README](../README.md)에 있습니다.

- **도메인** : `hyuk-1610.com` (ALB, ACM, external-dns)
- **Swagger UI** : `/swagger-ui.html`
- **Project1과 차이** : Jenkins -> GitHub Actions, MySQL StatefulSet -> RDS, NodePort -> ALB target type ip, kubeadm 노드 -> 시스템 노드그룹 + Karpenter

---

## 기술 스택

| 구분 | 기술 |
| --- | --- |
| Frontend | React 18, React Router 6, Axios (차트, 타임라인은 SVG로 직접 그림) |
| Frontend 컨테이너 | Nginx (멀티 스테이지 빌드, `npm ci`) |
| Backend | Spring Boot 3.2 (Java 17), Spring Data JPA, Spring Data Redis |
| K8s 연동 | Fabric8 Kubernetes Client (Node, Pod, HPA, Event, ExternalSecret, ArgoCD Application CR) |
| CI 연동 | GitHub Actions REST API |
| API 문서 | SpringDoc OpenAPI (Swagger UI) |
| Database | Amazon RDS for MySQL 8.4 (로컬은 `mysql:8.4` 컨테이너) |
| Cache | Redis 7 (StatefulSet, EBS gp3 5Gi). 상품 캐시 + 대시보드 공유 상태 (타임라인, 부하) |
| 로컬 실행 | docker compose |

---

## 페이지 구성

| 경로 | 페이지 | 내용 |
| --- | --- | --- |
| `/` | 입장 | 이름, 방문 목적 입력 -> RDS `visitors` 저장 -> 개요로 이동 |
| `/app/overview` | 개요 | 네트워크 배치 그림, 리소스 상태 (번호마다 실시간 상태), 배포 정보, 최근 이벤트 |
| `/app/architecture` | 아키텍처 | AWS 공식 아이콘 다이어그램 3장 (요청 흐름, 네트워크 배치, 배포 흐름), 부품 상세, 결정, 클러스터 구성 요소 |
| `/app/k8s` | 쿠버네티스 | 최근 30분 타임라인, 바로 실행 (부하, Pod 삭제, Probe), 변경 기록, 노드와 Pod 배치, 로드밸런싱, 리소스 사용량, 이벤트 |
| `/app/data` | 데이터 | RDS 쓰기, 읽기, 1,000건 쓰기 / Redis 캐시 HIT, MISS, DB 직접 응답 시간 비교 / 방문 기록 |
| `/app/cicd` | 배포 파이프라인 | 6단계 배포 순서, GitHub Actions 실행, ArgoCD Sync, 배포된 버전 비교 |

---

## 디자인 원칙

- 인프라 도면 형식 : 단색 바탕, 모눈은 아키텍처 그림 안에만, 잉크색 테두리 상자, 그림의 번호 원 = 리소스 상태, 변경 기록의 번호
- 화면 크롬은 무채색, 색은 상태(정상, 주의, 장애, 진행 중)에만 사용. 상태는 색 점 + 글자로 표시해서 색만으로 전달하지 않음
- 상태색은 색각 이상 시뮬레이션에서도 서로 구분되는지 dataviz 검증기로 확인
- Spot 노드는 점선, On-Demand 노드는 실선 (끊길 수 있는 것을 선 모양으로 구분)
- 서체 : IBM Plex Sans KR (UI), IBM Plex Mono (Pod 이름, IP, SHA 같은 식별자만)
- 한국어 줄바꿈은 어절 단위 (`word-break: keep-all`)
- 이모지, 그라데이션, 그림자, 대문자 라벨 없음. 움직임은 새로 생긴 노드, Pod가 나타날 때만
- 다이어그램 : stack-diagram 형식 + AWS 그리기 규칙 (AWS 아이콘은 `src/diagrams/icons.js` 에 data URI로 포함, 아키텍처 다이어그램 용도로만 사용)
- 타임라인 : 상태 줄과 CPU, Pod 수, 노드 수 차트가 같은 시간축. 차트 하나에 축 하나, 마우스를 올리면 그 시각의 값 전체, 같은 내용을 변경 기록 표로도 제공
- 반응형 (860px 이하 한 줄 배치), 키보드 포커스 표시, `prefers-reduced-motion` 존중

---

## API

### 방문자, 주문, 상품

```
POST   /api/visitors              방문 기록 저장
GET    /api/visitors              방문 기록 전체
GET    /api/visitors/stats        방문 통계 (전체, 오늘, 목적별)

POST   /api/orders                주문 1건 쓰기
GET    /api/orders                최근 주문 8건, 전체 건수
POST   /api/orders/bulk           주문 대량 쓰기 (기본 1,000건, 한 트랜잭션)

GET    /api/products/db           상품 조회 (DB 직접)
GET    /api/products              상품 조회 (Spring Cache, 첫 호출 MISS 이후 HIT)
DELETE /api/products/cache        캐시 비우기
GET    /api/products/cache/info   캐시 키 상태 (저장 여부, TTL)
```

### 쿠버네티스

```
GET  /api/infra/nodes         노드 (역할, NodePool, Spot 여부, 인스턴스 타입, AZ, 상태)
GET  /api/infra/pods          Pod (기본 namespace app, 상태, Ready, 재시작, 노드, IP)
GET  /api/infra/hpa           HPA (현재, 희망, 범위, CPU 현재값과 목표값)
GET  /api/infra/deployments   Deployment 이미지 태그, Rolling Update 상태
GET  /api/infra/events        app namespace 이벤트 (최신순)
GET  /api/infra/metrics       Pod CPU, 메모리 (metrics-server)
GET  /api/infra/timeline      최근 30분 (10초 간격 상태, CPU, Pod 수, 노드 수, 사건)
GET  /api/infra/cluster       EKS 버전, API 응답 여부
GET  /api/infra/secrets       ExternalSecret 동기화 상태
GET  /api/infra/dependencies  RDS, Redis 연결 확인과 응답 시간
POST /api/infra/pods/delete   Pod 삭제 (app namespace의 frontend, backend Pod만 허용)
POST /api/infra/load/start    모든 backend Pod에 CPU 부하 (Redis로 공유, 5분 뒤 자동 중지)
POST /api/infra/load/stop     CPU 부하 중지 (어느 Pod가 받아도 전체에 적용)
GET  /api/infra/load/status   부하 여부, 종료 시각
```

### Probe

```
POST /api/test/probe/liveness/fail    Liveness 실패 모드 (/healthz -> 500, kubelet이 재시작)
POST /api/test/probe/liveness/pass    Liveness 정상
POST /api/test/probe/readiness/fail   Readiness 실패 모드 (/readyz -> 503, 60초 뒤 자동 복구)
POST /api/test/probe/readiness/pass   Readiness 정상
GET  /api/test/probe/status           현재 Probe 상태
```

### 배포 파이프라인

```
GET  /api/pipeline/ci             GitHub Actions 마지막 실행 (15초 캐시, API 호출 한도 보호)
POST /api/pipeline/ci/trigger     워크플로 실행 요청 (workflow_dispatch)
GET  /api/pipeline/argocd         ArgoCD Application CR 상태 (K8s API, 토큰 없음)
POST /api/pipeline/argocd/sync    Application CR에 operation patch -> Sync
```

- `/ci` 경로는 CI 도구와 무관 -> CI 도구가 바뀌어도 Frontend 수정 없음
- 실패하면 502 + `{"error": ...}` (화면에 원인 표시)

### 시스템

```
GET /healthz      Liveness Probe, Frontend ALB Health check (nginx)
GET /readyz       Readiness Probe, Backend ALB Health check
GET /api/whoami   요청을 처리한 Pod (이름, IP, uptime) -> 로드밸런싱 확인
```

---

## 설정 (prod 프로파일 환경 변수)

| 변수 | 기본값 | 출처 |
| --- | --- | --- |
| `DB_HOST` | 없음 (필수) | config-repo overlay (RDS 엔드포인트) |
| `DB_USER`, `DB_PASSWORD` | `demo`, 없음 | `db-secret` <- Secrets Manager `hyuk-eks/rds` |
| `REDIS_PASSWORD` | 없음 | `redis-secret` <- `hyuk-eks/redis` |
| `GITHUB_TOKEN` | 없음 | `github-secret` <- `hyuk-eks/github` (`token`) |
| `GITHUB_OWNER`, `GITHUB_REPO` | `sanghyuk-1610`, `04.Project-2_EKS` | |
| `GITHUB_WORKFLOW_FILE`, `GITHUB_BRANCH` | `ci.yml`, `main` | GHA 기본 변수 `GITHUB_WORKFLOW` 와 겹치지 않게 이름을 다르게 둠 |
| `ARGOCD_NAMESPACE`, `ARGOCD_APP` | `argocd`, `project2-prod-app` | |
| `APP_NAMESPACE` | `app` | 조회 기본값, Pod 삭제 허용 범위 |
| `ESO_API_VERSION` | `external-secrets.io/v1` | ESO 설치 버전에 맞춤 |

- **GitHub 토큰** : fine-grained PAT, 이 repo만, Actions read/write
- **RBAC (config-repo)** : backend SA에 `app` namespace 조회 (statefulsets, externalsecrets 포함), Pod 삭제 + `argocd` namespace `applications.argoproj.io` get, patch + 노드 조회 (ClusterRole)
- **시간대** : Backend 이미지 `TZ=Asia/Seoul` (방문, 주문 시각을 한국 시간으로 저장. JDBC `serverTimezone` 과 같음)

---

## 로컬 실행

```bash
# 전체 (Frontend 3000, Backend 8080, MySQL, Redis)
docker compose up -d --build

# Backend 로그
docker compose logs -f backend
```

- Backend는 `local` 프로파일 : K8s, GitHub Actions, ArgoCD 응답은 Mock (화면에 `Mock 데이터` 표시)
- Mock도 실제처럼 움직임 : 부하를 걸면 15초마다 backend Pod가 늘고, 5개 이상이면 Karpenter Spot 노드가 하나 추가됨
- 타임라인 : Redis에 최근 기록이 없으면 예시 30분(배포, 자가 복구, 부하, 축소)으로 채우고, 그 뒤로는 Mock 상태를 10초마다 기록
- Frontend만 고칠 때 : Backend 묶음을 띄우고 `frontend` 에서 아래처럼 실행

```bash
REACT_APP_API_URL=http://localhost:8080/api npm start
```

| 프로파일 | 환경 | K8s, CI, CD |
| --- | --- | --- |
| `local` | docker compose | Mock |
| `prod` | EKS | Fabric8 (in-cluster SA), GitHub API, ArgoCD CR |

---

## DB 스키마

| 테이블 | 컬럼 |
| --- | --- |
| `visitors` | `id`, `name` (100), `purpose` (255), `visited_at` |
| `orders` | `id`, `product_name` (100), `quantity`, `created_at` |
| `products` | `id`, `name` (100), `price`, `stock` (기동할 때 8건 시드) |

---

## 디렉터리 구조

```
app-repo/
├── README.md
├── docker-compose.yml                  # 로컬 실행 (프로젝트 이름 hyuk-eks-app)
├── backend/
│   ├── Dockerfile                      # 멀티 스테이지, TZ=Asia/Seoul
│   └── src/main/
│       ├── java/com/hyuk/demo/
│       │   ├── config/AppConfig.java   # CORS, Redis, K8s Client, 시드 데이터
│       │   ├── controller/Controllers.java
│       │   ├── entity/, repository/
│       │   └── service/
│       │       ├── K8sService.java     # 노드, Pod, HPA, Event, ExternalSecret, 워크로드 상태, Mock 시뮬레이션
│       │       ├── PipelineService.java  # GitHub Actions, ArgoCD CR
│       │       ├── TimelineService.java  # 최근 30분 기록 (Redis), 사건
│       │       ├── DependencyService.java # RDS, Redis 연결 확인
│       │       ├── MockScenario.java   # local 모드 기준 시각, 예시 30분
│       │       └── LoadTestService.java  # CPU 부하 (Redis 공유), Probe 실패 모드
│       └── resources/application-{local,prod}.yml
└── frontend/
    ├── Dockerfile                      # node 20 (npm ci) -> nginx
    ├── nginx.conf                      # /api, Swagger -> backend 프록시, /healthz
    └── src/
        ├── index.css                   # 디자인 토큰, 컴포넌트 스타일
        ├── api/index.js
        ├── hooks/usePolling.js         # 탭이 보일 때만 주기적으로 갱신
        ├── lib/format.js, events.js    # 표시 형식, 상태 -> 톤, 쿠버네티스 Event 한국어 문구
        ├── components/                 # Layout, Timeline, ClusterMap, ui (SheetHead, Box, Status, Callout ...)
        ├── diagrams/                   # StackDiagram 렌더러, 다이어그램 좌표, 아이콘
        └── pages/                      # Login, Overview, Architecture, K8sFeatures, DataLayer, CiCd
```
