variable "region" {
  description = "AWS Region"
  type        = string
}

variable "project" {
  description = "resource name prefix. 태그값 (e.g. hyuk-eks)"
  type        = string
}

variable "vpc_cidr" {
  description = "VPC CIDR"
  type        = string
}

variable "azs" {
  description = "사용할 AZ 목록"
  type        = list(string)
}

variable "public_subnet_cidrs" {
  description = "Public Subnet CIDR (azs 순서)"
  type        = list(string)
}

variable "private_subnet_cidrs" {
  description = "Private Subnet CIDR (azs 순서)"
  type        = list(string)
}

variable "nat_per_az" {
  description = "true면 AZ마다 NAT, false면 NAT 1개 (01-1 결정)"
  type        = bool
}
