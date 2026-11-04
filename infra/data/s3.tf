# Loki 로그 저장 버킷. 버킷 이름은 유일해야하니까 계정 ID를 붙임
resource "aws_s3_bucket" "loki" {
  bucket        = "${var.project}-loki-${data.aws_caller_identity.current.account_id}"
  force_destroy = true # 객체가 남아 있어도 destroy 가능 (없으면 로그가 있을 때 삭제 실패)
}

# 퍼블릭 접근 전부 차단 (새 버킷의 기본값이지만 코드로 명시)
resource "aws_s3_bucket_public_access_block" "loki" {
  bucket = aws_s3_bucket.loki.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# 보관 기간이 지난 로그 자동 삭제
resource "aws_s3_bucket_lifecycle_configuration" "loki" {
  bucket = aws_s3_bucket.loki.id

  rule {
    id     = "expire-logs"
    status = "Enabled"
    filter {} # 버킷 전체 객체 대상

    expiration {
      days = var.loki_retention_days
    }
  }
}
