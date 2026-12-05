data "aws_iam_policy_document" "assume" {
  statement {
    actions = ["sts:AssumeRole", "sts:TagSession"]

    principals {
      type        = "Service"
      identifiers = ["pods.eks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "this" {
  name               = var.name
  assume_role_policy = data.aws_iam_policy_document.assume.json
}

# 관리형 정책
resource "aws_iam_role_policy_attachment" "managed" {
  for_each = var.policy_arns

  role       = aws_iam_role.this.name
  policy_arn = each.value
}

# 인라인 정책
resource "aws_iam_role_policy" "inline" {
  # policy_json 값이 apply 때 정해져도(큐, 클러스터 ARN 등) plan 때 개수를 알 수 있게 bool로 정함
  count = var.attach_inline_policy ? 1 : 0

  name   = var.name
  role   = aws_iam_role.this.id
  policy = var.policy_json
}

# Namespace/ServiceAccount <-> Role 연결
resource "aws_eks_pod_identity_association" "this" {
  count = var.create_association ? 1 : 0

  cluster_name    = var.cluster_name
  namespace       = var.namespace
  service_account = var.service_account
  role_arn        = aws_iam_role.this.arn
}
