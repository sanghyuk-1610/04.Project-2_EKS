variable "name" {
  description = "리소스 Name 태그 접두사 (e.g. hyuk-eks)"
  type        = string
}

variable "vpc_cidr" {
  description = "VPC CIDR"
  type        = string
}

variable "azs" {
  description = "사용할 AZ 목록. 순서대로 서브넷 CIDR과 짝지어짐"
  type        = list(string)
}

variable "public_subnet_cidrs" {
  description = "Public Subnet CIDR 목록 (azs와 같은 순서, 같은 개수)"
  type        = list(string)
}

variable "private_subnet_cidrs" {
  description = "Private Subnet CIDR 목록 (azs와 같은 순서, 같은 개수)"
  type        = list(string)
}

variable "public_subnet_tags" {
  description = "Public Subnet에 추가로 붙일 태그"
  type        = map(string)
  default     = {}
}

variable "private_subnet_tags" {
  description = "Private Subnet에 추가로 붙일 태그"
  type        = map(string)
  default     = {}
}

variable "nat_per_az" {
  description = "true면 AZ마다 NAT 1개, false면 첫 번째 AZ에 NAT 1개를 모든 Private Subnet이 같이 씀"
  type        = bool
  default     = false
}
