# 수동으로 만들어진 hosted zone 읽기
data "aws_route53_zone" "main" {
  name         = var.domain_name
  private_zone = false
}
