output "zone_id" {
  description = "ACM 검증 레코드, external-dns 설정에서 사용"
  value       = data.aws_route53_zone.main.zone_id
}

output "zone_arn" {
  description = "external-dns IAM 정책의 Resource"
  value       = data.aws_route53_zone.main.arn
}

output "domain_name" {
  value = var.domain_name
}

output "certificate_arn" {
  description = "ALB HTTPS 리스너 인증서(Ingress annotation에서 사용)"
  value       = aws_acm_certificate_validation.main.certificate_arn
}

output "ecr_repository_urls" {
  description = "이미지 주소(CI push, 매니페스트 image 필드에서 사용)"
  value       = { for name, repo in aws_ecr_repository.app : name => repo.repository_url }
}

output "gha_ecr_push_role_arn" {
  description = "GHA 워크플로의 role-to-assume 값"
  value       = aws_iam_role.gha_ecr_push.arn
}

output "alerts_topic_arn" {
  description = "Alertmanager가 알람을 보낼 SNS 토픽(eks 레이어 IAM 정책, Alertmanager values에서 사용)"
  value       = aws_sns_topic.alerts.arn
}
