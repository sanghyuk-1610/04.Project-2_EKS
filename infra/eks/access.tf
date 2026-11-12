# Access Entry (authentication_mode = "API")
# 나 : cluster.tf bootstrap_cluster_creator_admin_permissions = true 로 자동 생성 (AmazonEKSClusterAdminPolicy, cluster 범위)
# 노드 : 관리형 노드그룹이 hyuk-eks-node Role로 EC2_LINUX Entry 자동 생성
# Karpenter 노드도 같은 Role이라 이 Entry를 같이 씀 -> IAM principal 하나 = Access Entry 하나. 같은 Role로 또 만들면 ResourceInUseException
# 다른 IAM principal에게 접속을 줄 때만 aws_eks_access_entry + aws_eks_access_policy_association 추가
