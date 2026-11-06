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


