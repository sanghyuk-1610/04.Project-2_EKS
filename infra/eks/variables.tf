variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값, 클러스터 이름 (e.g. hyuk-eks)"
  type        = string
}

variable "kubernetes_version" {
  description = "EKS 버전"
  type        = string
}

variable "admin_cidrs" {
  description = "퍼블릭 엔드포인트에 접속 허용할 IP"
  type        = list(string)
}
