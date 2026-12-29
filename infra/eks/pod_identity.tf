# vpc cni 용 Role
module "pod_identity_vpc_cni" {
  source = "../modules/pod-identity"

  name            = "${var.project}-vpc-cni"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "kube-system"
  service_account = "aws-node"

  policy_arns = {
    cni = "arn:aws:iam::aws:policy/AmazonEKS_CNI_Policy"
  }

  create_association = false
}

# EBS CSI controller
# 연결은 aws-ebs-csi-driver 애드온이 함
module "pod_identity_ebs_csi" {
  source = "../modules/pod-identity"

  name            = "${var.project}-ebs-csi"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "kube-system"
  service_account = "ebs-csi-controller-sa"

  policy_arns = {
    ebs_csi = "arn:aws:iam::aws:policy/service-role/AmazonEBSCSIDriverPolicy"
  }

  create_association = false
}

# AWS Load Balancer Controller
module "pod_identity_lbc" {
  source = "../modules/pod-identity"

  name            = "${var.project}-lbc"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "kube-system"
  service_account = "aws-load-balancer-controller"

  policy_json          = file("${path.module}/policies/lbc_iam_policy.json")
  attach_inline_policy = true
}

# external-dns
data "aws_iam_policy_document" "external_dns" {
  statement {
    actions   = ["route53:ChangeResourceRecordSets"]
    resources = [data.terraform_remote_state.global.outputs.zone_arn]
  }

  statement {
    actions = [
      "route53:ListHostedZones",
      "route53:ListResourceRecordSets",
      "route53:ListTagsForResources",
    ]
    resources = ["*"]
  }
}

module "pod_identity_external_dns" {
  source = "../modules/pod-identity"

  name            = "${var.project}-external-dns"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "kube-system"
  service_account = "external-dns"

  policy_json          = data.aws_iam_policy_document.external_dns.json
  attach_inline_policy = true
}

# ESO : Secret Manager 3개만 읽기
data "aws_iam_policy_document" "eso" {
  statement {
    actions = [
      "secretsmanager:GetSecretValue",
      "secretsmanager:DescribeSecret",
    ]
    resources = values(data.terraform_remote_state.data.outputs.secret_arns)
  }
}

module "pod_identity_eso" {
  source = "../modules/pod-identity"

  name            = "${var.project}-eso"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "external-secrets"
  service_account = "external-secrets"

  policy_json          = data.aws_iam_policy_document.eso.json
  attach_inline_policy = true
}

# Loki : 로그 버킷만 읽기, 쓰기, 삭제 (삭제는 보관 기간이 지난 로그)
data "aws_iam_policy_document" "loki" {
  statement {
    actions   = ["s3:ListBucket"]
    resources = [data.terraform_remote_state.data.outputs.loki_bucket_arn]
  }

  statement {
    actions = [
      "s3:GetObject",
      "s3:PutObject",
      "s3:DeleteObject",
    ]
    resources = ["${data.terraform_remote_state.data.outputs.loki_bucket_arn}/*"]
  }
}

module "pod_identity_loki" {
  source = "../modules/pod-identity"

  name            = "${var.project}-loki"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "monitoring"
  service_account = "loki"

  policy_json          = data.aws_iam_policy_document.loki.json
  attach_inline_policy = true
}

# Alertmanager : 알람 토픽에 보내기만 가능
data "aws_iam_policy_document" "alertmanager" {
  statement {
    actions   = ["sns:Publish"]
    resources = [data.terraform_remote_state.global.outputs.alerts_topic_arn]
  }
}

module "pod_identity_alertmanager" {
  source = "../modules/pod-identity"

  name            = "${var.project}-alertmanager"
  cluster_name    = aws_eks_cluster.this.name
  namespace       = "monitoring"
  service_account = "kube-prometheus-stack-alertmanager"

  policy_json          = data.aws_iam_policy_document.alertmanager.json
  attach_inline_policy = true
}
