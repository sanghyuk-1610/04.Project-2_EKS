output "rds_address" {
  description = "RDS 엔드포인트 호스트명 (config-repo overlay의 DB_HOST)"
  value       = aws_db_instance.this.address
}

output "rds_port" {
  value = aws_db_instance.this.port
}

output "rds_sg_id" {
  description = "eks 레이어에서 Inbound 3306 from Cluster SG 규칙을 붙일 SG"
  value       = aws_security_group.rds.id
}

output "secret_arns" {
  description = "ESO Pod Identity 정책의 Resource (rds, redis, github만)"
  value = {
    rds     = aws_secretsmanager_secret.rds.arn
    redis   = aws_secretsmanager_secret.redis.arn
    github  = aws_secretsmanager_secret.manual["github"].arn
    grafana = aws_secretsmanager_secret.grafana.arn
  }
}

output "argocd_repo_secret_name" {
  description = "platform 레이어가 직접 읽는 Secret (ESO를 거치지 않음)"
  value       = aws_secretsmanager_secret.manual["argocd-repo"].name
}

output "loki_bucket_name" {
  value = aws_s3_bucket.loki.bucket
}

output "loki_bucket_arn" {
  description = "Loki Pod Identity 정책의 Resource"
  value       = aws_s3_bucket.loki.arn
}


