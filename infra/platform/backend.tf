terraform {
  backend "s3" {
    bucket = "hyuk1610-study"
    key    = "project2/platform/terraform.tfstate"

    region  = "ap-northeast-2"
    encrypt = true

    use_lockfile = true
  }
}
