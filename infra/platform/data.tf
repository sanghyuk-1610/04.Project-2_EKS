data "terraform_remote_state" "eks" {
  backend = "s3"

  config = {
    bucket = "hyuk1610-study"
    key    = "project2/eks/terraform.tfstate"
    region = "ap-northeast-2"
  }
}

data "terraform_remote_state" "data" {
  backend = "s3"

  config = {
    bucket = "hyuk1610-study"
    key    = "project2/data/terraform.tfstate"
    region = "ap-northeast-2"
  }
}
