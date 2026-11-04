terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    # random_password용. AWS가 아니라 Terraform 안에서 값을 만드는 provider
    random = {
      source  = "hashicorp/random"
      version = "~> 3.9"
    }
  }
}
