# 기존 repo 가져오기
# for_each로 ㄱepo마다 import 블록 생성
import {
  for_each = toset(var.ecr_repositories)
  to       = aws_ecr_repository.app[each.key]
  id       = each.key
}

resource "aws_ecr_repository" "app" {
  for_each = toset(var.ecr_repositories)

  name = each.key
  # 같은 태그로 덮어쓰기 금지
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

# image lifecycle
resource "aws_ecr_lifecycle_policy" "app" {
  for_each = aws_ecr_repository.app

  repository = each.value.name
  policy = jsonencode({
    rules = [{
      rulePriority = 1
      description  = "Keep last 20 images"
      selection = {
        tagStatus   = "any"                # 태그 있는 것, 없는 것 모두 대상
        countType   = "imageCountMoreThan" # 개수 기준
        countNumber = 20
      }
      action = { type = "expire" }
    }]
  })
}
