# 기존 인증서 가져오기
import {
  to = aws_acm_certificate.main
  id = "arn:aws:acm:ap-northeast-2:159607424416:certificate/76c8be8f-37e4-467b-be42-56978e48d890"
}

import {
  to = aws_route53_record.acm_validation
  id = "Z098129434VMPY7FDNWV4__19870e58e3f0c9f052d1ddb78bc94914.hyuk-1610.com_CNAME"
}

# 인증서 : apex + wildcard로 모든 서브도메인 커버
resource "aws_acm_certificate" "main" {
  domain_name               = var.domain_name
  subject_alternative_names = ["*.${var.domain_name}"]
  validation_method         = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

# 검증 레코드 정보 (apex와 wildcard가 같은 레코드를 공유해서 첫 번째 것만 사용)
locals {
  acm_validation_record = tolist(aws_acm_certificate.main.domain_validation_options)[0]
}

# 검증 CNAME : ACM이 갱신할 때마다 이 레코드를 확인함 -> 지우면 자동 갱신 실패
resource "aws_route53_record" "acm_validation" {
  zone_id = data.aws_route53_zone.main.zone_id
  name    = local.acm_validation_record.resource_record_name
  type    = local.acm_validation_record.resource_record_type
  records = [local.acm_validation_record.resource_record_value]
  ttl     = 300 # 기존 값과 같게
}

# 검증 완료를 기다리는 리소스 (AWS에 실제로 만들어지는 건 없음)
resource "aws_acm_certificate_validation" "main" {
  certificate_arn         = aws_acm_certificate.main.arn
  validation_record_fqdns = [aws_route53_record.acm_validation.fqdn]
}
