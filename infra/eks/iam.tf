# EKS Control Plane이 계정 Resource를 다루는 Role
data "aws_iam_policy_document" "cluster_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["eks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "cluster" {
  name               = "${var.project}-cluster"
  assume_role_policy = data.aws_iam_policy_document.cluster_assume.json
}

resource "aws_iam_role_policy_attachment" "cluster" {
  role       = aws_iam_role.cluster.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonEKSClusterPolicy"
}

# EC2 노드(kubelet)가 쓰는 Role. 시스템 노드그룹과 Karpenter 노드가 같이 씀
data "aws_iam_policy_document" "node_assume" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ec2.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "node" {
  name               = "${var.project}-node"
  assume_role_policy = data.aws_iam_policy_document.node_assume.json
}

# AWS 관리형 정책 3개
locals {
  node_policies = {
    worker = "arn:aws:iam::aws:policy/AmazonEKSWorkerNodePolicy"          # 클러스터 참여, Pod Identity Agent 호출
    ecr    = "arn:aws:iam::aws:policy/AmazonEC2ContainerRegistryPullOnly" # 이미지 pull만 (push 불가)
    ssm    = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"       # Bastion 대신 Session Manager 접속
  }
}

resource "aws_iam_role_policy_attachment" "node" {
  for_each = local.node_policies

  role       = aws_iam_role.node.name
  policy_arn = each.value
}
