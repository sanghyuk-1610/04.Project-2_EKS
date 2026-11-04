variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값 (e.g. hyuk-eks)"
  type        = string
}

variable "db_name" {
  description = "RDS 초기 DB 이름 (Project1과 같게)"
  type        = string
}

variable "db_username" {
  description = "RDS 마스터 유저 (Project1과 같게)"
  type        = string
}

variable "rds_instance_class" {
  description = "RDS 인스턴스 타입"
  type        = string
}

variable "rds_engine_version" {
  description = "MySQL 버전. 메이저.마이너만 쓰면 그 안의 기본 패치 버전으로 생성"
  type        = string
}

variable "rds_az" {
  description = "Single-AZ RDS 위치 (NAT와 같은 AZ)"
  type        = string
}

variable "loki_retention_days" {
  description = "Loki 로그 보관 일수 (S3 Lifecycle)"
  type        = number
}
