# network 레이어 state의 output 읽기 (VPC ID, Private Subnet ID)
data "terraform_remote_state" "network" {
  backend = "s3"

  config = {
    bucket = "hyuk1610-study"
    key    = "project2/network/terraform.tfstate"
    region = "ap-northeast-2"
  }
}

# 계정 ID 조회 (S3 버킷 이름을 전 세계에서 유일하게 만드는 용도)
data "aws_caller_identity" "current" {}

locals {
  network = data.terraform_remote_state.network.outputs
}
