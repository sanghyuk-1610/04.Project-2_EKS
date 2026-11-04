variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값, 클러스터 이름 (e.g. hyuk-eks)"
  type        = string
}
