output "cluster_role_arn" {
  value = aws_iam_role.cluster.arn
}

output "node_role_arn" {
  description = "노드그룹 node_role_arn, Karpenter Role의 iam:PassRole 대상"
  value       = aws_iam_role.node.arn
}

output "node_role_name" {
  description = "Karpenter EC2NodeClass spec.role (config-repo)"
  value       = aws_iam_role.node.name
}

output "cluster_name" {
  value = aws_eks_cluster.this.name
}

output "cluster_endpoint" {
  value = aws_eks_cluster.this.endpoint
}

output "cluster_security_group_id" {
  description = "EKS가 만든 Cluster SG. RDS Inbound 3306 허용에 사용"
  value       = aws_eks_cluster.this.vpc_config[0].cluster_security_group_id
}

output "cluster_certificate_authority_data" {
  description = "platform 레이어 kubernetes/helm provider"
  value       = aws_eks_cluster.this.certificate_authority[0].data
}

output "karpenter_queue_name" {
  description = "Karpenter Helm values settings.interruptionQueue (config-repo)"
  value       = aws_sqs_queue.karpenter.name
}
