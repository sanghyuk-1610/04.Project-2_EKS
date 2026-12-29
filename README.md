# kubeadm 클러스터를 Amazon EKS로 이관

> [Project1](https://github.com/sanghyuk-1610/03.Project-1_kubeadm)에서 kubeadm으로 직접 운영하던 3-Tier 서비스를 Amazon EKS로 옮긴 프로젝트입니다. Control Plane과 DB는 관리형으로 바꾸고, AWS 권한은 Pod마다 따로 줬습니다. 클러스터 구성 요소는 ArgoCD가 Git에서 설치합니다. 옮긴 뒤 배포, 부하, 복구 시간을 직접 측정했습니다.

| 항목 | 내용 |
|---|---|
| 기간 | 2026.10 ~ 2026.12 (개인 프로젝트) |
| 클러스터 | Amazon EKS 1.36 → 1.37 |
| 노드 | 시스템 관리형 노드그룹 (t3.large 2 ~ 3) + **Karpenter 1.15** (앱 노드, Spot 우선) |
| IaC | Terraform 5개 레이어 (`global` / `network` / `data` / `eks` / `platform`), 레이어별 state 분리 |
| 권한 | EKS Pod Identity (8개 ServiceAccount), GitHub OIDC |
| 트래픽 | AWS Load Balancer Controller (Ingress → ALB, Pod IP로 직접 전달), external-dns (Route 53 자동 등록), ACM |
| 데이터 | Amazon RDS for MySQL 8.4 (Secrets Manager 비밀번호), Redis StatefulSet + EBS gp3 |
| CI/CD | GitHub Actions (OIDC) → Amazon ECR → ArgoCD app-of-apps (Application 15개) |
| 관측 | Prometheus, Grafana, Alertmanager → Amazon SNS, Fluent Bit → Loki (S3) |
| 시연 영상 | [YouTube 재생목록 (5개)](https://www.youtube.com/playlist?list=PLfBYq7GNnM9g) |
| 포트폴리오 | [노션 포트폴리오](https://subdued-seahorse-78c.notion.site/432851afe7ad81668c0ccf09ca318cd7) |

## 결과

| 확인한 것 | 결과 |
|---|---|
| 클러스터 복구 시간 (RTO) | 클러스터를 지운 상태에서 스크립트 하나로 다시 만들어 상품 API가 응답할 때까지 **20분 10초** (VPC, RDS는 남아 있는 조건) |
| 부하 테스트 | 사용자 400명, 초당 약 394건까지 늘려 15분 동안 169,667건 요청, **실패 0건**, p95 21ms |
| 자동 배포 | push부터 새 버전으로 전부 바뀔 때까지 8분 23초, 그동안 1초마다 확인한 상품 API 실패 0건 |
| 노드 교체 | 쇼핑몰 노드 1대를 비우고 2분 8초 뒤 목록에서 사라질 때까지, 1초마다 확인한 상품 API 실패 0건 |
| Pod 복구 | backend Pod 1개를 삭제한 뒤 68초 만에 새 Pod가 준비됨, 그동안 1초마다 확인한 상품 API 실패 0건 |
| 비용 (추정) | 같은 조건(NAT 3개)에서 월 $669.08 → $658.92, NAT를 1개로 줄인 현재 구성은 **$565.48 (약 -15%)** |

## 시연 영상

| 시연 | 내용 | 길이 | 영상 |
|---|---|---|---|
| 자동 배포 | push → GitHub Actions 빌드 → ArgoCD 자동 sync → 쇼핑몰 화면 변경 | 1분 44초 | [보기](https://youtu.be/9BQou3N7Tfg) |
| 부하 테스트 | 요청 증가 → HPA가 Pod 확장 → Karpenter가 Spot 노드 추가 → 부하가 끝나면 축소 | 1분 46초 | [보기](https://youtu.be/3wVbk3Vxh9E) |
| 노드 교체 | 쇼핑몰이 떠 있는 노드를 비움 → Karpenter가 새 Spot 노드 추가 → 그동안 접속 유지 | 1분 20초 | [보기](https://youtu.be/T_aqoOXyzBM) |
| Pod 복구 | backend Pod 1개를 삭제 → ReplicaSet이 새 Pod 생성 → 68초 뒤 정상, 그동안 접속 유지 | 44초 | [보기](https://youtu.be/Yvno4DuWmcM) |
| 알람 | 테스트 알람 → Alertmanager → SNS 전송 | 45초 | [보기](https://youtu.be/vedbx4-Pppc) |

---

## 아키텍처

![요청 흐름](docs/images/architecture-request.png)

- **진입점** : ALB 하나를 쇼핑몰, ArgoCD, Grafana Ingress가 같이 사용 (`group.name`). NodePort 없이 Pod IP로 바로 전달
- **DNS** : external-dns가 Ingress를 보고 Route 53 레코드를 만들고 지움. 클러스터를 다시 만들어도 손댈 것이 없음

![네트워크 배치](docs/images/architecture-network.png)

- **네트워크** : VPC `10.0.0.0/16`, 3개 AZ. VPC CNI는 Pod마다 VPC IP를 쓰므로 Private 서브넷을 `/20`으로 넓게 잡음
- **NAT Gateway 1개** : 테스트할 때만 띄우는 환경이라 AZ 장애 대비보다 비용을 우선함. `nat_per_az` 변수로 3개로 바꿀 수 있음

## Project1 → Project2에서 바뀐 것

| 구분 | Project1 (kubeadm) | Project2 (EKS) | 바꾼 이유 |
|---|---|---|---|
| Control Plane | master EC2 1대 직접 운영 | EKS 관리형 | 단일 장애점 제거, 업그레이드 부담 감소 |
| 노드 확장 | worker EC2를 서브넷마다 1대 고정, 추가는 Terraform + Ansible join | **Karpenter**가 Pending Pod 기준으로 노드 생성, 정리 | HPA로 Pod가 늘어도 자리가 없어 멈추는 문제 제거, Spot으로 비용 절감 |
| 노드 생성 권한 | 워커 Role에 `EC2FullAccess` (노드 위 모든 Pod가 사용 가능) | `karpenter` ServiceAccount 하나만, 자기가 만든 리소스만 | 최소 권한 |
| AWS 권한 | 노드 IAM Instance Profile | EKS Pod Identity | Pod 단위 최소 권한 |
| MySQL | StatefulSet + EBS | RDS | 백업, 패치 관리형, 노드 교체 시 데이터 걱정 없음 |
| 플랫폼 구성 요소 | Helm 수동 설치 | ArgoCD가 Git에서 설치 | 클러스터 구성까지 Git으로 추적, 재현 가능 |
| CI | Jenkins + Kaniko (클러스터 내부) | GitHub Actions + OIDC | 빌드 서버 운영 제거, AWS 장기 자격증명 제거 |

## 노드 구성

| 노드 | 만드는 주체 | 용도 | 설정 |
|---|---|---|---|
| system | 관리형 노드그룹 (Terraform) | ArgoCD, Karpenter, LBC 등 관리 Pod | t3.large 2 ~ 3, On-Demand, `CriticalAddonsOnly` taint |
| default | Karpenter NodePool | 일반 앱 Pod | c / m / r 5세대 이상 large ~ xlarge, **Spot 우선** (없으면 On-Demand), 비거나 덜 쓰이면 1분 뒤 정리 |
| stateful | Karpenter NodePool | Redis (EBS) | m 5세대 이상 large, **On-Demand만**, `workload=stateful` taint, 빈 노드만 5분 뒤 정리 |

- `stateful`을 On-Demand로 둔 이유 : EBS는 AZ에 묶여 있어 Spot 회수 때 같은 AZ에 자리가 없으면 오래 Pending
- `t` 계열을 뺀 이유 : CPU 크레딧 때문에 부하 테스트 결과가 흔들림
- Spot 중단 대응 : EventBridge Rule 4개(Spot 회수 예고, 리밸런스 권고, 인스턴스 상태 변경, 예정 이벤트) → SQS → Karpenter가 노드를 미리 비움
- AMI는 `al2023@v20261119`로 고정 → 새 AMI가 나올 때마다 노드가 저절로 교체되지 않게 하고, 업그레이드 때 직접 올림
- Karpenter 컨트롤러는 시스템 노드에만 배치 → 자기가 띄운 노드를 정리하다 자기 자신이 내려가는 것 방지

## CI/CD (GitOps)

![배포 흐름](docs/images/cicd.png)

1. `app-repo/` 변경을 push → **GitHub Actions** 실행
2. OIDC로 AWS Role을 받아(Access Key 없음) frontend, backend 이미지를 동시에 빌드하고 **ECR**에 push (태그 : Git SHA, 덮어쓰기 금지)
3. 워크플로가 `config-repo/overlays/prod`의 이미지 태그를 바꿔 커밋
4. **ArgoCD**가 변경을 감지해 자동 sync (`prune`, `selfHeal`)
5. ALB가 새 Pod를 정상으로 확인한 뒤에(readiness gate) 옛 Pod를 내림

### ArgoCD가 설치하는 순서 (sync-wave)

```text
Terraform(platform) ─ ArgoCD 설치 ─ root (app-of-apps)
  -3  cert-manager
  -2  aws-load-balancer-controller, karpenter, external-secrets
  -1  karpenter-nodepools, cluster-secret-store, storageclass
   0  external-dns, metrics-server, kube-prometheus-stack, loki, fluent-bit, argocd-ingress
   1  project2-prod-app (쇼핑몰)
```

- 앞 순서가 정상이 돼야 다음으로 넘어감 → 빈 클러스터에서도 사람이 순서를 챙기지 않아도 됨

## 안정성

| 구분 | 적용 내용 |
|---|---|
| Pod 확장 | backend HPA 2 ~ 10, CPU 60% 기준, 줄일 때는 5분 지켜본 뒤 축소 |
| 노드 확장 | 자리가 없어 `Pending`이 된 Pod를 보고 Karpenter가 노드 추가, 비면 정리 |
| 무중단 | PDB `maxUnavailable: 1`, AZ 분산 배치, ALB readiness gate, `preStop` 15초, frontend ALB 고정 세션 |
| 상태 확인 | Startup / Readiness / Liveness Probe |
| 데이터 | MySQL은 RDS, Redis는 On-Demand 노드 + EBS gp3 |

## 보안

허용한 접근이 되는지, 막아야 할 접근이 거부되는지 테스트 Pod로 확인했습니다.

| 구분 | 적용 내용 | 확인한 것 |
|---|---|---|
| Pod 권한 | 노드 대신 ServiceAccount마다 IAM Role 연결 (Pod Identity) | 연결한 Pod만 자기 Role로 인증, 허용하지 않은 S3 조회는 거부 |
| 노드 자격증명 | IMDSv2 필수, hop limit 1 | 일반 Pod는 노드 권한을 가져오지 못함 |
| RBAC | backend는 클러스터 상태 조회와 `app` 네임스페이스의 Pod 삭제만 | Secret 조회, 다른 네임스페이스 삭제, 배포 수정 거부 |
| NetworkPolicy | Redis는 backend에서만, frontend는 backend로만 나감 | 다른 Pod에서 Redis, RDS 접속 차단 |
| 컨테이너 | non-root, 읽기 전용 파일시스템, 권한 상승 차단, capability 제거 | 루트 경로 쓰기 거부 |
| 비밀값 | Secrets Manager → External Secrets. Git에는 이름만 있음 | - |

- hostNetwork Pod는 hop limit으로 막지 못하는 예외라는 것도 비교 Pod로 확인

## 관측

| 구성 | 내용 |
|---|---|
| 메트릭 | `kube-prometheus-stack`, backend `ServiceMonitor`, 보존 7일, Grafana 대시보드도 Git으로 관리 |
| 로그 | Fluent Bit (DaemonSet) → Loki → S3, 보존 14일 |
| 컨트롤 플레인 로그 | API, audit, authenticator 로그를 CloudWatch Logs로 수집, 보존 7일 |
| 알람 | 쇼핑몰 알람 규칙 5개 (중단, 5xx 비율, p95 지연, DB 커넥션 대기, 배치 실패) → Alertmanager → SNS → 이메일 |

## 부하 테스트

[Locust 시나리오](tests/07-6/locustfile.py)로 상품 조회와 주문 요청을 15분 동안 보냈습니다. (2026-12-29)

| 구간 | 사용자 | 초당 요청 | p95 | 실패 | backend Pod |
|---|---|---|---|---|---|
| 평소 | 20 | 약 19건 | 약 24ms | 0건 | 2 |
| 증가 | 150 | 약 148건 | 약 22ms | 0건 | 2 → 3 |
| 최대 | 400 | 약 394건 | 약 19ms | 0건 | 3 |
| 감소 | 20 | 약 20건 | - | 0건 | 3 → 2 |

1. CPU가 86%로 목표 60%를 넘자 HPA가 Pod를 늘림
2. 들어갈 노드가 없어 새 Pod가 `Pending`
3. Karpenter가 Spot 노드를 추가하고, 덜 쓰이던 노드 1대는 정리
4. `Pending`부터 Pod 3개가 모두 준비될 때까지 **88초**

- p95는 구간별 중간값. 최대 구간에서 한 번 890ms까지 튄 순간이 있었지만 실패는 없었음

## 노드 교체

backend가 떠 있는 노드 1대를 `kubectl drain`으로 비워, 업그레이드나 Spot 회수처럼 노드가 없어지는 상황을 만들었습니다. (2026-12-29)

- PDB 때문에 Pod는 한 번에 1개만 내려가고, 남은 Pod가 요청을 처리
- Karpenter가 새 Spot 노드를 추가해 새 Pod를 띄우고, 비운 노드는 `drain`을 시작한 지 2분 8초 뒤 `nodeclaims` 목록에서 사라짐
- 목록에서 사라진 뒤까지 상품 API를 1초마다 148번 확인한 결과 실패 0건

## 복구 시간 (RTO)

클러스터를 통째로 잃은 상황을 가정해 `eks`, `platform` 레이어를 지우고 [rto.sh](tests/07-7/rto.sh)로 다시 만들었습니다. 중간에 손댄 것은 없습니다. (2026-12-29)

| 구간 | 걸린 시간 | 하는 일 |
|---|---|---|
| `eks` | 10분 44초 | 클러스터, 시스템 노드, 애드온, Pod 권한 |
| `platform` | 1분 02초 | ArgoCD와 root Application |
| 쇼핑몰이 응답할 때까지 | 8분 24초 | ArgoCD가 나머지를 순서대로 설치, ALB와 DNS 연결 |
| **합계** | **20분 10초** | |

- VPC, RDS, Secrets Manager, ECR은 남아 있는 조건에서 한 번 잰 값

## 비용 비교 (추정)

서울 리전 On-Demand 단가, 월 730시간 기준. 트래픽처럼 사용량에 따라 달라지는 요금은 제외

| 구분 | 월 비용 | Project1 대비 |
|---|---|---|
| Project1 (kubeadm, NAT 3개) | $669.08 | - |
| Project2, NAT 3개로 같게 맞췄을 때 | $658.92 | 약 -2% |
| **Project2, NAT 1개 (현재 구성)** | **$565.48** | **약 -15%** |

- EKS로 옮겨도 비용은 거의 같음. 크게 줄인 것은 플랫폼이 아니라 NAT 개수이고, 대신 NAT가 있는 AZ가 멈추면 모든 노드의 외부 통신이 끊김

## EKS 1.36 → 1.37 업그레이드 실측 (2026-12-06)

| 단계 | 방법 | 걸린 시간 |
|---|---|---|
| 사전 확인 | Karpenter 1.15.3 호환표가 1.36까지라 *K8s보다 Karpenter를 먼저 올려야 하는지* 확인 | - |
| Control Plane | `kubernetes_version` 한 줄 수정 + `terraform apply` | 약 10 ~ 15분 (API 서버 응답 유지) |
| Karpenter 노드 | 1.37용 AMI를 다시 찾아 **Drift**로 새 노드 먼저 생성 → 옛 노드 비우고 삭제 | CP 직후 자동, 애드온보다 먼저 끝남 |
| 관리형 애드온 + 시스템 노드그룹 | 애드온 버전 수정 + apply, 노드그룹 롤링 (새 노드 추가 → drain → 정리) | 약 25분 |

- Drift 후 노드 : `default` Spot `c7i.large`, `c5.large` / `stateful` On-Demand `m5a.large`
- EBS를 쓰는 Pod는 같은 AZ의 새 노드로 옮겨져 볼륨이 다시 붙음
- PDB가 없는 Deployment는 Drift 교체 때 Pod 2개가 같은 시각에 함께 Evict되는 것을 확인 → 서비스 앱에 PDB `maxUnavailable: 1`, AZ 분산, readiness gate, preStop을 적용하고 다시 확인 (아래 *노드 교체*)

## 트러블슈팅 (9건)

| 문제 | 원인 | 해결 |
|---|---|---|
| 새 클러스터에서 Service 생성이 webhook x509 에러로 실패 | LBC 차트가 렌더링할 때마다 webhook 인증서를 새로 만들어 서로 어긋남 | cert-manager가 인증서를 관리하도록 변경 |
| Karpenter가 Spot 대신 On-Demand 노드만 생성 | 계정에 Spot 서비스 연결 역할이 없음 | 역할을 `global` 레이어에서 미리 생성 |
| 노드 교체 때 테스트 앱의 Pod 2개가 동시에 내려감 | 두 Pod가 같은 노드에 있었고 PDB가 없음 | PDB, AZ 분산, readiness gate, preStop 적용 |
| 클러스터를 지운 뒤 루트 도메인 레코드가 남음 | external-dns의 소유 표시 TXT가 호스팅 영역 밖의 이름이라 만들어지지 않음 | `txtPrefix`로 이름 형식 변경, 다음 삭제 때 자동 정리 확인 |
| HPA 최대 확장 시 DB 커넥션 부족 가능성 | `db.t4g.micro`의 `max_connections`가 60 | Pod당 커넥션풀을 5개에서 3개로 조정 |
| 애드온만 올리려 했는데 노드그룹까지 업그레이드됨 | `terraform apply -target`이 의존하는 리소스까지 적용 | plan의 리소스 목록과 의존 관계를 먼저 확인 |
| Karpenter 추가 후 `Invalid count argument`로 plan 실패 | apply해야 정해지는 값으로 `count`를 판단 | bool 변수로 분리 |
| 배포 중 새로 연 화면이 비어 보임 (API는 정상) | 옛 Pod와 새 Pod의 JS 파일 이름이 달라, 화면과 JS를 다른 Pod에서 받으면 404 | frontend에 ALB 고정 세션 적용. 교체 중 화면 열기 실패 264번 중 84번 → 1번, 남은 경우는 화면을 자동으로 다시 열어 복구 |
| `kube-prometheus-stack` 삭제가 끝나지 않음 | finalizer를 지워 줄 Operator가 먼저 삭제됨 | Pod와 디스크가 없는 것을 확인하고 finalizer 제거 |

## Terraform 레이어

```text
infra/
├── global/     # ECR, ACM, GitHub OIDC, Spot 서비스 연결 역할, Route 53 Hosted Zone 조회   (무료 리소스, 유지)
├── network/    # VPC 3 AZ, Public / Private 서브넷, NAT                  (VPC CNI Pod IP 소모 고려해 서브넷 재설계)
├── data/       # RDS MySQL, Secrets Manager, S3
├── eks/        # 클러스터, 애드온, 시스템 노드그룹, Pod Identity, Karpenter(IAM, SQS, EventBridge)
├── platform/   # ArgoCD 설치, root-app (app-of-apps 시작점)
└── modules/    # vpc, pod-identity
```

- 적용 순서 `network → data → eks → platform`, 삭제는 역순
- 레이어마다 state를 나눠 **변경 영향 범위를 줄이고**, 과금 레이어는 테스트 후 같은 날 destroy

## 디렉터리 구조

```text
.
├── .github/workflows/ci.yml   # 이미지 빌드, ECR push, 태그 커밋
├── infra/                     # Terraform 레이어 (위 참고)
├── app-repo/
│   ├── frontend/              # React + Nginx
│   └── backend/               # Spring Boot 3.2, Fabric8 Kubernetes Client
├── config-repo/
│   ├── base/                  # 쇼핑몰 매니페스트 (frontend, backend, redis, secrets, network-policy)
│   ├── overlays/prod/         # 이미지 태그 (CI가 수정)
│   └── platform/              # ArgoCD가 설치하는 구성 요소 (apps, values, manifests)
└── tests/                     # Karpenter, 권한 검증, 부하 테스트, RTO 측정
```
