// 아키텍처 페이지 다이어그램 3장 (그림 하나에 주장 하나)
// 좌표 : stack-diagram references/geometry.md 규칙
//   타일 중앙 y = top + 30, 가로 화살표는 타일 옆면끼리, 세로 화살표는 상자 아래 -> 타일 위
//   세로 구간은 노드 상자가 없는 x 통로로만 지나감
// live 값은 페이지가 K8s API 조회 결과로 채움

// ───── 1. 요청 흐름 ─────
export function requestDiagram(live = {}) {
  return {
    id: 'request',
    title: '요청 흐름',
    width: 1072,
    height: 840,
    caption:
      '사용자는 Route 53에서 ALB 주소를 받아 HTTPS로 접속합니다. ALB는 NodePort를 거치지 않고 Pod IP로 바로 보냅니다(VPC CNI, target type ip). Backend는 Redis에서 캐시를 먼저 찾고, 없으면 RDS를 조회합니다.',
    groups: [
      { id: 'aws', kind: 'aws', label: 'AWS Cloud', left: 160, top: 20, width: 888, height: 798 },
      { id: 'region', kind: 'region', label: 'ap-northeast-2 (서울)', left: 340, top: 68, width: 684, height: 726 },
      { id: 'vpc', kind: 'vpc', label: 'VPC 10.0.0.0/16', left: 364, top: 116, width: 636, height: 654 },
      { id: 'public', kind: 'public', label: 'Public 서브넷', left: 388, top: 287, width: 180, height: 210 },
      { id: 'private', kind: 'private', label: 'Private 서브넷', left: 592, top: 164, width: 384, height: 582 },
      { id: 'cluster', kind: 'cluster', icon: 'eks', label: 'EKS hyuk-eks', left: 616, top: 212, width: 180, height: 510 },
    ],
    nodes: [
      { id: 'user', cx: 70, top: 347, icon: 'user', tile: 'res', name: '사용자', role: '브라우저' },
      { id: 'route53', cx: 250, top: 202, icon: 'route53', name: 'Amazon Route 53', role: 'hyuk-1610.com' },
      { id: 'alb', cx: 478, top: 347, icon: 'elb', name: 'Elastic Load Balancing', role: 'ALB, HTTPS 443' },
      { id: 'frontend', cx: 706, top: 272, icon: 'react', tile: 'white', name: 'Frontend', role: 'React, nginx', live: live.frontend },
      { id: 'backend', cx: 706, top: 422, icon: 'spring', tile: 'white', name: 'Backend', role: 'HPA 2~10', live: live.backend },
      { id: 'redis', cx: 706, top: 572, icon: 'redis', tile: 'white', name: 'Redis', role: 'StatefulSet', live: live.redis },
      { id: 'rds', cx: 886, top: 422, icon: 'rds', name: 'Amazon RDS', role: 'MySQL 8.4, 2a' },
    ],
    edges: [
      { kind: 'main', d: 'M104 377 H444', label: { x: 274, y: 369, text: 'HTTPS 443' } },
      { kind: 'sub', d: 'M70 343 V232 H212', label: { x: 100, y: 224, text: 'DNS 조회' } },
      { kind: 'main', d: 'M512 377 H580 V302 H668', label: { x: 646, y: 294, text: '/*' } },
      { kind: 'main', d: 'M580 377 V452 H668', label: { x: 646, y: 444, text: '/api/*' } },
      { kind: 'sub', d: 'M706 541 V568', label: { x: 716, y: 559, text: '6379', anchor: 'start' } },
      { kind: 'sub', d: 'M740 452 H848', label: { x: 822, y: 444, text: '3306' } },
    ],
  };
}

// ───── 2. 네트워크 배치 ─────
// 개요 그림의 리소스 번호 (그림의 번호 = 리소스 상태 번호). ALB는 AZ마다 그려서 2a에만 번호를 붙임
export const NETWORK_CALLOUTS = {
  eks: 1, s3: 2, ecr: 3, secrets: 4, cloudwatch: 5, iam: 6, alb: 7, nat: 8, rds: 9, 'nodes-a': 10, 'nodes-c': 11, 'nodes-d': 12,
};

// live[zone] : 글자 하나 (아키텍처 페이지) 또는 { text, tone, chips } (개요 도면)
const zoneLive = (v) => (v && typeof v === 'object' ? { live: { text: v.text, tone: v.tone }, chips: v.chips } : { live: v });

export function networkDiagram(live = {}, opts = {}) {
  const d = networkBase(live);
  if (!opts.callouts) return d;
  return { ...d, nodes: d.nodes.map((n) => ({ ...n, callout: NETWORK_CALLOUTS[n.key || n.id] })) };
}

function networkBase(live) {
  return {
    id: 'network',
    title: '네트워크 배치',
    width: 1070,
    height: 940,
    caption:
      'Private 서브넷 3개에 EKS 노드가 퍼져 있고, NAT Gateway와 RDS는 둘 다 2a에 하나씩 있습니다. 노드가 ECR 이미지 레이어와 Loki 로그를 S3로 보낼 때는 Gateway Endpoint를 써서 NAT를 거치지 않습니다.',
    groups: [
      { id: 'aws', kind: 'aws', label: 'AWS Cloud', left: 30, top: 20, width: 1010, height: 900 },
      { id: 'region', kind: 'region', label: 'ap-northeast-2 (서울)', left: 54, top: 68, width: 962, height: 828 },
      { id: 'vpc', kind: 'vpc', label: 'VPC 10.0.0.0/16', left: 78, top: 268, width: 914, height: 604 },
      { id: 'az-a', kind: 'az', label: 'ap-northeast-2a', left: 102, top: 316, width: 378, height: 532 },
      { id: 'az-c', kind: 'az', label: 'ap-northeast-2c', left: 496, top: 316, width: 228, height: 532 },
      { id: 'az-d', kind: 'az', label: 'ap-northeast-2d', left: 740, top: 316, width: 228, height: 532 },
      { id: 'pub-a', kind: 'public', label: 'Public 10.0.1.0/24', left: 126, top: 364, width: 330, height: 210 },
      { id: 'pub-c', kind: 'public', label: 'Public 10.0.2.0/24', left: 520, top: 364, width: 180, height: 210 },
      { id: 'pub-d', kind: 'public', label: 'Public 10.0.3.0/24', left: 764, top: 364, width: 180, height: 210 },
      { id: 'pri-a', kind: 'private', label: 'Private 10.0.16.0/20', left: 126, top: 594, width: 330, height: 230 },
      { id: 'pri-c', kind: 'private', label: 'Private 10.0.32.0/20', left: 520, top: 594, width: 180, height: 230 },
      { id: 'pri-d', kind: 'private', label: 'Private 10.0.48.0/20', left: 764, top: 594, width: 180, height: 230 },
    ],
    nodes: [
      { id: 'eks', cx: 144, top: 128, icon: 'eks', name: 'Amazon EKS', role: 'control plane' },
      { id: 's3', cx: 291, top: 128, icon: 's3', name: 'Amazon S3', role: 'Loki, ECR 레이어' },
      { id: 'ecr', cx: 450, top: 128, icon: 'ecr', name: 'Amazon ECR', role: 'frontend, backend' },
      { id: 'secrets', cx: 600, top: 128, icon: 'secrets', name: 'AWS Secrets Manager', role: 'hyuk-eks/*' },
      { id: 'cloudwatch', cx: 750, top: 128, icon: 'cloudwatch', name: 'Amazon CloudWatch', role: 'control plane 로그' },
      { id: 'iam', cx: 900, top: 128, icon: 'iam', name: 'AWS IAM', role: 'Pod Identity 7개' },

      { id: 'alb', cx: 216, top: 424, icon: 'elb', name: 'Elastic Load Balancing', role: 'ALB 노드' },
      { id: 'nat', cx: 370, top: 424, icon: 'nat', tile: 'res', name: 'NAT Gateway', role: 'Private 3개 공용' },
      { id: 'alb', cx: 610, top: 424, icon: 'elb', name: 'Elastic Load Balancing', role: 'ALB 노드', key: 'alb-c' },
      { id: 'alb', cx: 854, top: 424, icon: 'elb', name: 'Elastic Load Balancing', role: 'ALB 노드', key: 'alb-d' },

      { id: 'rds', cx: 216, top: 654, icon: 'rds', name: 'Amazon RDS', role: 'Single-AZ' },
      { id: 'nodes', cx: 370, top: 654, width: 152, icon: 'ec2', name: 'Amazon EC2', role: 'system, default', ...zoneLive(live['ap-northeast-2a']), key: 'nodes-a' },
      { id: 'nodes', cx: 610, top: 654, width: 152, icon: 'ec2', name: 'Amazon EC2', role: 'system, stateful', ...zoneLive(live['ap-northeast-2c']), key: 'nodes-c' },
      { id: 'nodes', cx: 854, top: 654, width: 152, icon: 'ec2', name: 'Amazon EC2', role: 'default', ...zoneLive(live['ap-northeast-2d']), key: 'nodes-d' },
    ],
    edges: [
      { kind: 'sub', d: 'M370 650 V528', label: { x: 380, y: 587, text: '0.0.0.0/0', anchor: 'start' } },
      { kind: 'sub', d: 'M336 684 H291 V232', label: { x: 301, y: 300, text: 'Gateway Endpoint', anchor: 'start' } },
    ],
  };
}

// ───── 3. 배포 흐름 (순서가 있어서 번호를 붙임) ─────
export function deployDiagram(live = {}) {
  return {
    id: 'deploy',
    title: '배포 흐름',
    width: 1080,
    height: 670,
    caption:
      'main에 push하면 GitHub Actions가 OIDC로 IAM Role을 받아 이미지를 ECR에 올리고(커밋 SHA 태그), config-repo의 이미지 태그를 바꿉니다. ArgoCD가 바뀐 태그를 감지해 Sync하면 Deployment가 Rolling Update로 새 이미지를 받습니다. CI는 클러스터에 접근하지 않습니다.',
    groups: [
      { id: 'github', kind: 'neutral', icon: 'github', label: 'GitHub sanghyuk-1610/04.Project-2_EKS', left: 180, top: 50, width: 830, height: 210 },
      { id: 'aws', kind: 'aws', label: 'AWS Cloud', left: 200, top: 290, width: 858, height: 354 },
      { id: 'region', kind: 'region', label: 'ap-northeast-2', left: 224, top: 338, width: 810, height: 282 },
      { id: 'cluster', kind: 'cluster', icon: 'eks', label: 'EKS hyuk-eks', left: 670, top: 386, width: 340, height: 210 },
    ],
    nodes: [
      { id: 'dev', cx: 70, top: 110, icon: 'dev', tile: 'white', name: '개발자', role: 'git push' },
      { id: 'apprepo', cx: 270, top: 110, icon: 'github', tile: 'white', name: 'app-repo', role: 'React, Spring' },
      { id: 'actions', cx: 480, top: 110, icon: 'ghactions', tile: 'white', name: 'GitHub Actions', role: 'ci.yml', live: live.actions },
      { id: 'configrepo', cx: 920, top: 110, icon: 'github', tile: 'white', name: 'config-repo', role: 'overlays/prod' },
      { id: 'iam', cx: 420, top: 446, icon: 'iam', name: 'AWS IAM', role: 'OIDC Role' },
      { id: 'ecr', cx: 580, top: 446, icon: 'ecr', name: 'Amazon ECR', role: 'IMMUTABLE 태그' },
      { id: 'workload', cx: 760, top: 446, icon: 'kubernetes', tile: 'white', name: 'Deployment', role: 'Rolling Update', live: live.workload },
      { id: 'argocd', cx: 920, top: 446, icon: 'argocd', tile: 'white', name: 'ArgoCD', role: 'app-of-apps', live: live.argocd },
    ],
    edges: [
      { kind: 'main', d: 'M104 140 H236', label: { x: 170, y: 132, text: '1 push' } },
      { kind: 'main', d: 'M304 140 H446', label: { x: 375, y: 132, text: '2 실행' } },
      { kind: 'main', d: 'M480 229 V314 H420 V442', label: { x: 430, y: 384, text: '3 OIDC로 Role 받기', anchor: 'start' } },
      { kind: 'main', d: 'M480 314 H580 V442', label: { x: 590, y: 384, text: '4 이미지 push', anchor: 'start' } },
      { kind: 'main', d: 'M514 140 H882', label: { x: 700, y: 132, text: '5 이미지 태그 변경 commit' } },
      { kind: 'main', d: 'M920 214 V442', label: { x: 930, y: 279, text: '6 변경 감지', anchor: 'start' } },
      { kind: 'main', d: 'M886 476 H794', label: { x: 840, y: 468, text: '7 Sync' } },
      { kind: 'sub', d: 'M614 476 H722', label: { x: 641, y: 468, text: '8 pull' } },
    ],
  };
}

// ───── 노드 상세 (명세 01-2, 01-3, 01-4 기준) ─────
export const DETAILS = {
  user: {
    title: '사용자',
    desc: '브라우저로 hyuk-1610.com에 접속합니다. 화면은 Frontend가, /api 요청은 Backend가 처리합니다.',
    specs: [['접속 주소', 'hyuk-1610.com, www.hyuk-1610.com'], ['프로토콜', 'HTTPS (HTTP는 HTTPS로 리디렉션)']],
  },
  route53: {
    title: 'Amazon Route 53',
    desc: 'Hosted Zone은 global 레이어에서 data source로 읽기만 합니다. 레코드는 external-dns가 Ingress를 보고 만들고 지웁니다.',
    specs: [
      ['Hosted Zone', 'hyuk-1610.com (Public)'],
      ['레코드 관리', 'external-dns (apex, www, argocd, grafana)'],
      ['ACM 검증 레코드', 'Terraform global 레이어'],
      ['재구축', 'ALB 주소가 바뀌어도 레코드가 자동으로 따라감'],
    ],
  },
  alb: {
    title: 'Application Load Balancer',
    desc: 'Terraform이 아니라 AWS Load Balancer Controller가 Ingress를 보고 만듭니다. group.name이 같은 Ingress끼리 ALB 하나를 같이 씁니다.',
    specs: [
      ['Scheme', 'internet-facing, Public 서브넷 3개'],
      ['Target type', 'ip (Pod IP로 직접, NodePort 없음)'],
      ['Listener', '443 (ACM *.hyuk-1610.com), 80은 443으로 리디렉션'],
      ['라우팅', '/api/* -> Backend, /* -> Frontend'],
      ['공유', 'group.name hyuk-public (ArgoCD, Grafana 포함)'],
      ['Health check', 'Frontend /healthz, Backend /readyz'],
      ['무중단', 'readiness gate, preStop 15s, deregistration 30s'],
    ],
  },
  frontend: {
    title: 'Frontend',
    desc: 'React 빌드 결과를 nginx로 서빙합니다. Karpenter default NodePool 노드에 AZ별로 나눠서 뜹니다.',
    specs: [
      ['이미지', 'ECR frontend:{커밋 SHA}'],
      ['Replicas', '2 (topology spread maxSkew 1)'],
      ['Service', 'ClusterIP :80 (Project1은 NodePort 30080)'],
      ['리소스', 'CPU 100m / 300m, Memory 128Mi / 256Mi'],
      ['Probe', '/healthz'],
      ['보안', 'runAsUser 101, readOnlyRootFilesystem'],
    ],
  },
  backend: {
    title: 'Backend',
    desc: 'Spring Boot API입니다. CPU 60%를 넘으면 HPA가 Pod를 늘리고, 노드 자리가 모자라면 Karpenter가 노드를 추가합니다.',
    specs: [
      ['이미지', 'ECR backend:{커밋 SHA}'],
      ['HPA', '2 ~ 10, CPU 60% (Deployment replicas 필드는 삭제)'],
      ['Service', 'ClusterIP :8080 (Project1은 NodePort 30081)'],
      ['리소스', 'CPU 250m / 500m, Memory 512Mi / 1Gi'],
      ['Probe', 'startup, liveness /healthz, readiness /readyz'],
      ['Secret', 'db-secret, redis-secret, github-secret (ESO)'],
      ['보안', 'runAsUser 999, readOnlyRootFilesystem'],
    ],
  },
  redis: {
    title: 'Redis 7',
    desc: '상품 목록 캐시(TTL 10분)입니다. EBS가 AZ에 묶여 있어서 Spot 회수를 피하려고 On-Demand인 stateful NodePool에 둡니다.',
    specs: [
      ['형태', 'StatefulSet 1, Headless Service'],
      ['스토리지', 'PVC 5Gi (fast-ebs-gp3, WaitForFirstConsumer)'],
      ['배치', 'Karpenter stateful (workload=stateful taint)'],
      ['인증', '--requirepass (redis-secret)'],
    ],
  },
  rds: {
    title: 'Amazon RDS for MySQL',
    desc: '자체 운영하던 MySQL StatefulSet을 관리형으로 바꿨습니다. 앱 설정은 DB_HOST만 바뀝니다.',
    specs: [
      ['엔진', 'MySQL 8.4, db.t4g.micro'],
      ['배치', 'Single-AZ ap-northeast-2a (NAT와 같은 AZ)'],
      ['스토리지', 'gp3 20GiB, 암호화'],
      ['DB, 계정', 'demodb, demo (Project1과 같음)'],
      ['비밀번호', 'Terraform random_password -> Secrets Manager hyuk-eks/rds'],
      ['접근', 'RDS SG Inbound 3306 from Cluster SG'],
      ['백업', '7일, 삭제 보호 끔 (재구축 실습)'],
    ],
  },
  eks: {
    title: 'Amazon EKS 컨트롤 플레인',
    desc: 'AWS가 운영하는 컨트롤 플레인입니다. 노드는 VPC 안의 프라이빗 엔드포인트로 붙고, kubectl은 내 IP만 허용한 퍼블릭 엔드포인트로 붙습니다.',
    specs: [
      ['클러스터', 'hyuk-eks (최신 - 1 버전)'],
      ['엔드포인트', '퍼블릭 (내 IP /32) + 프라이빗'],
      ['인증 모드', 'API (Access Entry, aws-auth 미사용)'],
      ['로그', 'api, audit, authenticator (CloudWatch 7일)'],
      ['지원 정책', 'STANDARD'],
    ],
  },
  s3: {
    title: 'Amazon S3 (Gateway Endpoint)',
    desc: 'Loki 로그 버킷이 있고, ECR 이미지 레이어도 S3에서 내려옵니다. Gateway Endpoint라서 이 트래픽은 NAT를 거치지 않습니다.',
    specs: [
      ['Loki 버킷', 'hyuk-eks-loki-{계정 ID}, 14일 후 삭제'],
      ['Endpoint', 'Gateway 타입 (무료), Private 라우팅 테이블에 연결'],
      ['효과', 'NAT 처리 요금 절감'],
    ],
  },
  ecr: {
    title: 'Amazon ECR',
    desc: 'frontend, backend 이미지 저장소입니다. GitHub Actions만 push할 수 있고, 노드는 pull만 합니다.',
    specs: [
      ['저장소', 'frontend, backend (global 레이어, 평소 유지)'],
      ['태그', 'IMMUTABLE, 커밋 SHA'],
      ['Lifecycle', '최근 20개 유지'],
      ['스캔', 'push할 때 기본 스캔'],
      ['권한', 'push : GHA OIDC Role, pull : Node Role (PullOnly)'],
    ],
  },
  secrets: {
    title: 'AWS Secrets Manager',
    desc: 'DB, Redis 비밀번호와 GitHub 토큰을 보관합니다. ESO가 읽어서 K8s Secret으로 만들고, 값은 Git에 남지 않습니다.',
    specs: [
      ['hyuk-eks/rds', 'db-secret (username, password)'],
      ['hyuk-eks/redis', 'redis-secret (password)'],
      ['hyuk-eks/github', 'github-secret (token)'],
      ['hyuk-eks/argocd-repo', 'platform 레이어가 직접 읽음'],
    ],
  },
  cloudwatch: {
    title: 'Amazon CloudWatch Logs',
    desc: '컨트롤 플레인 로그만 보냅니다. 컨테이너 로그는 Fluent Bit이 Loki로 보냅니다.',
    specs: [['로그 종류', 'api, audit, authenticator'], ['보관', '7일']],
  },
  iam: {
    title: 'AWS IAM',
    desc: 'Pod가 AWS API를 부를 때는 Pod Identity로 자기 Role만 받습니다. 노드 Role은 최소 권한이고, IMDS hop limit 1이라 Pod가 노드 Role을 쓰지 못합니다.',
    specs: [
      ['Pod Identity', 'VPC CNI, EBS CSI, LBC, Karpenter, external-dns, ESO, Loki'],
      ['Node Role', 'WorkerNode, ECR PullOnly, SSM'],
      ['GHA Role', 'OIDC, main 브랜치만, ECR push만'],
    ],
  },
  nat: {
    title: 'NAT Gateway',
    desc: 'Private 서브넷 3개가 2a의 NAT 하나를 같이 씁니다. RDS도 2a라서 2a 장애는 어차피 서비스 중단이고, NAT를 늘려도 가용성이 오르지 않습니다.',
    specs: [
      ['개수', '1개 (nat_per_az = false), 변수로 AZ마다 전환 가능'],
      ['멈추는 것', '이미지 pull, Karpenter 확장, ESO 갱신 (사용자 요청 경로는 아님)'],
      ['실무 대안', 'RDS Multi-AZ + NAT AZ마다 (Regional NAT)'],
    ],
  },
  nodes: {
    title: 'EKS 노드 (EC2)',
    desc: '시스템 노드그룹은 관리 컴포넌트를, Karpenter 노드는 앱을 맡습니다. Spot 노드는 회수될 수 있어서 상태가 있는 Redis는 On-Demand stateful 풀에 둡니다.',
    specs: [
      ['시스템 노드그룹', 't3.large x 2, On-Demand, CriticalAddonsOnly taint'],
      ['Karpenter default', 'c, m, r 5세대 이후, Spot 우선 + On-Demand'],
      ['Karpenter stateful', 'On-Demand만, Redis 전용'],
      ['서브넷', 'Private /20 (VPC CNI가 Pod마다 IP를 씀)'],
      ['IMDS', 'v2 필수, hop limit 1'],
    ],
  },
  dev: {
    title: '개발자',
    desc: 'app-repo의 main 브랜치에 push하면 배포가 시작됩니다. 사람이 클러스터에 직접 배포하지 않습니다.',
    specs: [['트리거', 'main push (app-repo/** 변경)'], ['수동 실행', '대시보드의 워크플로 실행 버튼 (workflow_dispatch)']],
  },
  apprepo: {
    title: 'app-repo',
    desc: 'Frontend, Backend 코드와 Dockerfile이 있는 폴더입니다. 매니페스트는 config-repo로 분리했습니다.',
    specs: [['경로', '04.Project-2_EKS/app-repo'], ['구성', 'frontend (React), backend (Spring Boot)']],
  },
  actions: {
    title: 'GitHub Actions',
    desc: 'Access Key 없이 OIDC로 IAM Role을 받아 ECR에 push합니다. 클러스터 권한이 없어서 배포는 ArgoCD가 합니다.',
    specs: [
      ['워크플로', '.github/workflows/ci.yml'],
      ['트리거', 'push (main, app-repo/**), workflow_dispatch'],
      ['인증', 'OIDC -> hyuk-eks-gha-ecr-push Role'],
      ['태그 갱신', 'kustomize edit set image -> config-repo commit'],
      ['무한 루프 방지', '태그 commit은 config-repo/** 만 바꿔서 트리거에 안 걸림'],
    ],
  },
  configrepo: {
    title: 'config-repo',
    desc: 'Kustomize 매니페스트입니다. ArgoCD가 이 폴더만 봅니다.',
    specs: [
      ['base', 'frontend, backend, redis, secrets (ExternalSecret)'],
      ['overlays/prod', '이미지 태그, RDS 주소, Ingress'],
      ['Git으로 옮긴 것', 'Secret(ExternalSecret), backend-sa RBAC, ServiceMonitor'],
    ],
  },
  workload: {
    title: 'Deployment (frontend, backend)',
    desc: 'ArgoCD가 Sync하면 Rolling Update로 새 이미지의 Pod를 띄우고, Ready가 되면 이전 Pod를 내립니다.',
    specs: [['전략', 'RollingUpdate'], ['네임스페이스', 'app'], ['롤백', 'ArgoCD 이전 revision으로 Sync']],
  },
  argocd: {
    title: 'ArgoCD',
    desc: 'Terraform platform 레이어가 설치하고, 나머지 클러스터 구성 요소는 app-of-apps로 ArgoCD가 설치합니다.',
    specs: [
      ['설치', 'Terraform helm_release (platform 레이어)'],
      ['repo 인증', 'Secrets Manager hyuk-eks/argocd-repo (SSH 키)'],
      ['syncPolicy', 'automated (prune, selfHeal), CreateNamespace'],
      ['순서', 'sync-wave -2 (컨트롤러) -> -1 (CR) -> 0 (관측) -> 1 (앱)'],
      ['대시보드 연동', '토큰 없이 K8s API로 Application CR 조회, Sync'],
    ],
  },
};

// 아키텍처 페이지 하단 표 (01-3 명세 B, I)
export const COMPONENTS = [
  { name: 'VPC CNI', ns: 'kube-system', install: 'EKS 애드온', place: '전체 노드', aws: 'Pod Identity' },
  { name: 'CoreDNS', ns: 'kube-system', install: 'EKS 애드온', place: '시스템', aws: '없음' },
  { name: 'EBS CSI Driver', ns: 'kube-system', install: 'EKS 애드온', place: '시스템, 전체 노드', aws: 'Pod Identity' },
  { name: 'Pod Identity Agent', ns: 'kube-system', install: 'EKS 애드온', place: '전체 노드', aws: '없음' },
  { name: 'ArgoCD', ns: 'argocd', install: 'Terraform', place: '시스템', aws: '없음' },
  { name: 'Karpenter', ns: 'kube-system', install: 'ArgoCD (wave -2)', place: '시스템', aws: 'Pod Identity' },
  { name: 'AWS Load Balancer Controller', ns: 'kube-system', install: 'ArgoCD (wave -2)', place: '시스템', aws: 'Pod Identity' },
  { name: 'External Secrets Operator', ns: 'external-secrets', install: 'ArgoCD (wave -2)', place: '시스템', aws: 'Pod Identity' },
  { name: 'external-dns', ns: 'kube-system', install: 'ArgoCD (wave 0)', place: '시스템', aws: 'Pod Identity' },
  { name: 'metrics-server', ns: 'kube-system', install: 'ArgoCD (wave 0)', place: '시스템', aws: '없음' },
  { name: 'kube-prometheus-stack', ns: 'monitoring', install: 'ArgoCD (wave 0)', place: '시스템', aws: '없음' },
  { name: 'Loki', ns: 'monitoring', install: 'ArgoCD (wave 0)', place: '시스템', aws: 'Pod Identity' },
  { name: 'Fluent Bit', ns: 'monitoring', install: 'ArgoCD (wave 0)', place: '전체 노드', aws: '없음' },
  { name: 'Frontend, Backend, Redis', ns: 'app', install: 'ArgoCD (wave 1)', place: 'Karpenter 노드', aws: '없음' },
];

// 탭별로 같이 보여줄 설계 결정
export const DECISIONS = {
  request: [
    ['ALB가 Pod IP로 바로 보냄', 'target type ip. NodePort, kube-proxy, 노드 간 재전달이 없음'],
    ['ALB 1개 공유', 'Ingress group.name으로 앱, ArgoCD, Grafana가 같은 ALB를 씀'],
    ['DNS 자동화', 'external-dns가 Ingress 기준으로 레코드 관리, 재구축해도 수동 작업 없음'],
    ['DB는 관리형', 'RDS로 옮겨서 노드 교체, drain에도 데이터 걱정이 없음'],
  ],
  network: [
    ['NAT 1개 (2a)', 'RDS도 2a Single-AZ라 장애 범위를 하나로 맞춤. 변수로 AZ마다 전환 가능'],
    ['Private /20', 'VPC CNI는 Pod마다 서브넷 IP를 씀. /24면 Karpenter 확장 때 IP가 모자람'],
    ['S3 Gateway Endpoint', 'ECR 이미지 레이어, Loki 로그가 NAT를 거치지 않아 처리 요금 절감'],
    ['Bastion 없음', 'kubectl은 퍼블릭 엔드포인트(내 IP), 노드 접속은 SSM'],
  ],
  deploy: [
    ['장기 자격증명 없음', 'GitHub Actions는 OIDC로 1시간짜리 자격증명만 받음'],
    ['CI는 클러스터 접근 없음', 'ECR push와 config-repo commit만 하고 배포는 ArgoCD가 클러스터 안에서 함'],
    ['태그 = 커밋 SHA', 'ECR IMMUTABLE이라 같은 태그로 덮어쓸 수 없음'],
    ['토큰 없는 대시보드 연동', 'ArgoCD를 재설치해도 깨지지 않게 K8s API로 Application CR을 직접 조회'],
  ],
};
