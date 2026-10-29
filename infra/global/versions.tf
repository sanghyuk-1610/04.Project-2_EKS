# >= 이상 / ~> 메이저버전 고정, 버전 1.10이상은 dynamodb없이 lock 가능
terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
