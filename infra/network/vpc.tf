module "vpc" {
  source = "../modules/vpc"

  name                 = var.project
  vpc_cidr             = var.vpc_cidr
  azs                  = var.azs
  public_subnet_cidrs  = var.public_subnet_cidrs
  private_subnet_cidrs = var.private_subnet_cidrs
  nat_per_az           = var.nat_per_az

  # LBC가 internet-facing ALB를 만들 서브넷을 이 태그로 찾음
  public_subnet_tags = {
    "kubernetes.io/role/elb" = "1"
  }

  private_subnet_tags = {
    "kubernetes.io/role/internal-elb" = "1"         # internal 요ㅇ
    "karpenter.sh/discovery"          = var.project # Karpenter가 노드를 띄울 서브넷을 찾음 (값 = 클러스터 이름)
  }
}
