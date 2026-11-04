provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project   = var.project
      Layer     = "network"
      ManagedBy = "terraform"
    }
  }
}
