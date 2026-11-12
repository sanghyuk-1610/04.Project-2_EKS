variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값 (e.g. hyuk-eks)"
  type        = string
}

variable "repo_url" {
  description = "ArgoCD가 읽을 Git repo (SSH)"
  type        = string
}

variable "repo_revision" {
  description = "root Application이 따라갈 브랜치"
  type        = string
}
