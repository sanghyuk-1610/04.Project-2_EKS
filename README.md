# kubeadm 클러스터를 Amazon EKS로 이관 (진행 중)

> [Project1](https://github.com/sanghyuk-1610/03.Project-1_kubeadm)에서 kubeadm으로 직접 운영하던 3-Tier 서비스를 **Amazon EKS**로 옮기는 프로젝트입니다.
> 목표는 *직접 운영하던 영역을 관리형으로*, *노드 단위로 넓게 주던 권한을 Pod 단위로*, *수동 설치를 Git 선언으로* 바꾸는 것입니다.

| 항목 | 내용 |
|---|---|
| 기간 | 2026.10 ~ 진행 중 (개인 프로젝트) |
| 클러스터 | Amazon EKS 1.36 → 1.37 |
| 노드 | 시스템 관리형 노드그룹 (t3.large 2 ~ 3) + **Karpenter 1.15** (앱 노드, Spot 우선) |
| IaC | Terraform 5개 레이어 (`global` / `network` / `data` / `eks` / `platform`), 레이어별 state 분리 |
| 권한 | EKS Pod Identity (VPC CNI, EBS CSI, LBC, external-dns, Karpenter), GitHub OIDC |
| 트래픽 | AWS Load Balancer Controller (Ingress → ALB), external-dns (Route 53 자동 등록), ACM |
| 데이터 | Amazon RDS for MySQL 8.4 (Secrets Manager 비밀번호), Redis StatefulSet + EBS gp3 |
| 배포 | ArgoCD app-of-apps, Helm chart + Git values (multi-source) |

---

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

## 레포 구성

| 디렉터리 | 내용 |
|---|---|
| `infra/` | Terraform 레이어 (아래 참고) |
| `config-repo/platform/` | ArgoCD가 설치하는 플랫폼 구성 요소 (Application, Helm values, Karpenter NodePool, StorageClass) |
| `app-repo/` | 데모 대시보드 앱 (React, Spring Boot). EKS 배포 완료, ArgoCD 자동 배포는 진행 중 |
| `tests/` | Karpenter, Ingress, EBS 동작 확인용 매니페스트 |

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

## GitOps 구조 (app-of-apps)

```text
Terraform(platform) ─ ArgoCD 설치 ─ root-app
                                      └─ config-repo/platform/apps/*.yaml
                                           ├─ karpenter                     (Helm + values, sync-wave -2)
                                           ├─ karpenter-nodepools           (NodePool 2개 + EC2NodeClass)
                                           ├─ metrics-server                (HPA 지표)
                                           ├─ aws-load-balancer-controller  (Helm + values)
                                           ├─ external-dns                  (Helm + values)
                                           ├─ storageclass                  (EBS gp3)
                                           └─ (진행 중) 서비스 앱, 관측
```

- 확장 흐름 : 부하 → HPA가 Pod 증가 → 자리가 없어 `Pending` → Karpenter가 노드 추가

## EKS 1.36 → 1.37 업그레이드 실측 (2026-12-06)

| 단계 | 방법 | 걸린 시간 |
|---|---|---|
| 사전 확인 | Karpenter 1.15.3 호환표가 1.36까지라 *K8s보다 Karpenter를 먼저 올려야 하는지* 확인 | - |
| Control Plane | `kubernetes_version` 한 줄 수정 + `terraform apply` | 약 10 ~ 15분 (API 서버 응답 유지) |
| Karpenter 노드 | 1.37용 AMI를 다시 찾아 **Drift**로 새 노드 먼저 생성 → 옛 노드 비우고 삭제 | CP 직후 자동, 애드온보다 먼저 끝남 |
| 관리형 애드온 + 시스템 노드그룹 | 애드온 버전 수정 + apply, 노드그룹 롤링 (새 노드 추가 → drain → 정리) | 약 25분 |

- Drift 후 노드 : `default` Spot `c7i.large`, `c5.large` / `stateful` On-Demand `m5a.large`
- EBS를 쓰는 Pod는 같은 AZ의 새 노드로 옮겨져 볼륨이 다시 붙음
- PDB가 없는 Deployment는 Drift 교체 때 Pod 2개가 같은 시각에 함께 Evict되는 것을 확인 → 서비스 앱에는 PDB `maxUnavailable: 1` + readiness gate + preStop 적용 예정

## 진행 상황

- [x] Terraform 5개 레이어, VPC CNI 기준 서브넷 설계
- [x] EKS 클러스터, 관리형 애드온, Pod Identity
- [x] AWS Load Balancer Controller, external-dns, StorageClass (ArgoCD)
- [x] Karpenter (Spot / On-Demand NodePool 2개, Spot 중단 대응), metrics-server
- [x] EKS 1.36 → 1.37 업그레이드와 소요 시간 실측 (Karpenter Drift 교체 포함)
- [x] 서비스 앱 배포, External Secrets로 RDS 비밀번호 주입
- [x] GitHub Actions + OIDC 이미지 빌드
- [ ] ArgoCD로 서비스 앱 자동 배포
- [ ] Prometheus / Grafana + Loki 관측
- [ ] 부하 테스트 (HPA → Karpenter 노드 확장), 장애 복구 시간(RTO), kubeadm 대비 비용 실측 비교
