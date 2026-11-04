# data, eks 레이어가 terraform_remote_state로 읽는 값
output "vpc_id" {
  value = module.vpc.vpc_id
}

output "vpc_cidr" {
  value = module.vpc.vpc_cidr
}

output "public_subnet_ids" {
  value = module.vpc.public_subnet_ids
}

output "private_subnet_ids" {
  description = "EKS 클러스터, 노드그룹, RDS Subnet Group에서 사용"
  value       = module.vpc.private_subnet_ids
}

output "nat_public_ips" {
  value = module.vpc.nat_public_ips
}
