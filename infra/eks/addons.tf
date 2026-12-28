# 1.37 기준 default 버전
locals {
  addon_versions = {
    pod_identity_agent = "v1.4.1-eksbuild.3"
    vpc_cni            = "v1.23.3-eksbuild.2"
    kube_proxy         = "v1.37.0-eksbuild.45"
    coredns            = "v1.14.7-eksbuild.42"
    ebs_csi            = "v1.70.0-eksbuild.1"
  }
}

# node에서 pod에 iam 자격증명 전달하는 DaemonSet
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
  # NetworkPolicy를 실제로 적용하는 agent를 켬 (값은 문자열 "true")
  configuration_values = jsonencode({
    enableNetworkPolicy = "true"
  })

  depends_on = [aws_eks_addon.pod_identity_agent]
}

# Service -> Pod 라우팅 (DaemonSet)
resource "aws_eks_addon" "kube_proxy" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "kube-proxy"
  addon_version = local.addon_versions.kube_proxy
}

# Cluster DNS
resource "aws_eks_addon" "coredns" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "coredns"
  addon_version = local.addon_versions.coredns

  configuration_values = jsonencode({
    nodeSelector = { role = "system" }
  })

  depends_on = [aws_eks_node_group.system]
}

# EBS 볼륨 생성 및 연결
resource "aws_eks_addon" "ebs_csi" {
  cluster_name  = aws_eks_cluster.this.name
  addon_name    = "aws-ebs-csi-driver"
  addon_version = local.addon_versions.ebs_csi

  pod_identity_association {
    role_arn        = module.pod_identity_ebs_csi.role_arn
    service_account = "ebs-csi-controller-sa"
  }

  configuration_values = jsonencode({
    controller = {
      nodeSelector = { role = "system" }
    }
    # node DaemonSet은 모든 노드에 있어야 볼륨을 붙임 (Karpenter stateful taint 포함)
    # 차트 기본값도 true지만 01-3 2-D(DaemonSet은 모든 taint 허용)를 코드로 고정
    node = {
      tolerateAllTaints = true
    }
  })

  depends_on = [aws_eks_node_group.system]
}
