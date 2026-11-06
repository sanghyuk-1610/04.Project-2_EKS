# 1.36 기준 default 버전
locals {
  addon_versions = {
    pod_identity_agent = "v1.4.1-eksbuild.3"
    vpc_cni            = "v1.22.4-eksbuild.10"
    kube_proxy         = "v1.36.0-eksbuild.60"
  }
}

# node에서 pod에 iam 자격증 전달 하는 daemonset
resource "aws_eks_addon" "pod_identity_agent" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "eks-pod-identity-agent"
  addon_version = local.addon_versions.pod_identity_agent
}

# Pod에 VPC IP 할당 (DaemonSet aws-node)
resource "aws_eks_addon" "vpc_cni" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "vpc-cni"
  addon_version = local.addon_versions.vpc_cni

  pod_identity_association {
    role_arn        = module.pod_identity_vpc_cni.role_arn
    service_account = "aws-node"
  }

  depends_on = [aws_eks_addon.pod_identity_agent]
}

# Service -> Pod 라우팅 (DaemonSet)
resource "aws_eks_addon" "kube_proxy" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "kube-proxy"
  addon_version = local.addon_versions.kube_proxy
}
