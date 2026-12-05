# EC2 Spot 서비스 연결 역할 (AWSServiceRoleForEC2Spot)
# 계정에 하나만 있는 역할. Spot을 처음 띄울 때 AWS가 자동으로 만들려고 하는데,
# Karpenter Role에는 iam:CreateServiceLinkedRole 권한이 없어서 실패함 -> On-Demand로 대체됨 (2026-12-06 확인)
# 클러스터를 지웠다 만들어도 계속 필요해서 global 레이어(평소 안 지움)에 둠
resource "aws_iam_service_linked_role" "spot" {
  aws_service_name = "spot.amazonaws.com"
  description      = "Karpenter default NodePool Spot instances"
}
