variable "name" {
  description = "IAM Role 이름"
  type        = string
}

variable "cluster_name" {
  description = "연결할 EKS 클러스터 이름"
  type        = string
}

variable "namespace" {
  description = "ServiceAccount의 Namespace"
  type        = string
}

variable "service_account" {
  description = "Role을 쓸 ServiceAccount 이름"
  type        = string
}

variable "policy_arns" {
  description = "붙일 관리형 정책(짧은 이름 => ARN)"
  type        = map(string)
  default     = {}
}

variable "policy_json" {
  description = "직접 작성한 정책 JSON(없으면 null)"
  type        = string
  default     = null
}

variable "attach_inline_policy" {
  description = "policy_json을 인라인 정책으로 붙일지. policy_json이 apply 때 정해지는 값이어도 count를 plan 때 알 수 있게 따로 받음"
  type        = bool
  default     = false
}

variable "create_association" {
  description = "Pod Identity 연결 생성 여부. 애드온 안에서 연결하면 false"
  type        = bool
  default     = true
}
