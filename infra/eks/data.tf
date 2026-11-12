data "terraform_remote_state" "network" {
  backend = "s3"

  config = {
    bucket = "hyuk1610-study"
    key    = "project2/network/terraform.tfstate"
    region = "ap-northeast-2"
  }
}

data "terraform_remote_state" "global" {
  backend = "s3"

  config = {
    bucket = "hyuk1610-study"
    key    = "project2/global/terraform.tfstate"
    region = "ap-northeast-2"
  }
}
