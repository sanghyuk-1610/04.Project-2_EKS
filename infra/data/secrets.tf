# Terraform 안에서 랜덤 문자열을 만들어 state에 저장 (AWS 리소스 아님)
# special = false : RDS 마스터 비밀번호는 /, @, ", 공백을 못 씀 -> 특수문자를 빼고 길이로 강도 확보
resource "random_password" "rds" {
  length  = 24
  special = false
}

resource "random_password" "redis" {
  length  = 24
  special = false
}

# 이름 고정 (hyuk-eks/rds) -> ExternalSecret에 이름을 Git으로 고정할 수 있음
# recovery_window_in_days = 0 : 바로 삭제. 기본값(30일)이면 삭제 후 같은 이름으로 다시 못 만듦
resource "aws_secretsmanager_secret" "rds" {
  name                    = "${var.project}/rds"
  recovery_window_in_days = 0
}

# Secret의 실제 값 (Secret = 상자, Version = 안에 든 값)
resource "aws_secretsmanager_secret_version" "rds" {
  secret_id = aws_secretsmanager_secret.rds.id
  secret_string = jsonencode({
    username = var.db_username
    password = random_password.rds.result
  })
}

resource "aws_secretsmanager_secret" "redis" {
  name                    = "${var.project}/redis"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "redis" {
  secret_id = aws_secretsmanager_secret.redis.id
  secret_string = jsonencode({
    password = random_password.redis.result
  })
}

# github : 대시보드 CI/CD 페이지용 토큰 / argocd-repo : ArgoCD가 private repo를 읽는 SSH 키
# 값을 코드에 쓰면 Git과 state에 남아서 Terraform은 이름만 만듦
resource "aws_secretsmanager_secret" "manual" {
  for_each = toset(["github", "argocd-repo"])

  name                    = "${var.project}/${each.key}"
  recovery_window_in_days = 0
}

# Grafana admin 비밀번호. ESO가 monitoring 네임스페이스의 Secret으로 만듦
resource "random_password" "grafana" {
  length  = 24
  special = false
}

resource "aws_secretsmanager_secret" "grafana" {
  name                    = "${var.project}/grafana"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "grafana" {
  secret_id = aws_secretsmanager_secret.grafana.id
  secret_string = jsonencode({
    username = "admin"
    password = random_password.grafana.result
  })
}
