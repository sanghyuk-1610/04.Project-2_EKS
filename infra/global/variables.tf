variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값 (e.g. hyuk-eks)"
  type        = string
}

variable "domain_name" {
  description = "Service Domain Name(Hosted Zone)"
  type        = string
}

variable "ecr_repositories" {
  description = "ECR 리포지토리 이름 목록"
  type        = list(string)
}

variable "github_repo" {
  description = "GHA OIDC 신뢰 대상 repo (owner/name)"
  type        = string
}

variable "alert_email" {
  description = "알람을 받을 이메일 (alert.auto.tfvars, Git 제외)"
  type        = string
}
