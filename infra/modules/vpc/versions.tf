# 자식 모듈은 provider 설정(region 등)을 하지 않고, 필요한 provider와 버전 범위만 선언
# 실제 provider는 호출한 루트 모듈(network 레이어)의 것을 물려받음
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~>6.0"
    }
  }
}
