terraform {
  backend "s3" {
    bucket = "hyuk1610-study"
    # 레이어마다 key 다르게
    key = "project2/network/terraform.tfstate"

    region  = "ap-northeast-2"
    encrypt = true

    use_lockfile = true
  }
}
