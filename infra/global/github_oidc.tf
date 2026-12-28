# GitHub Actions를 AWS의 신원 제공자(IdP)로 등록
# 계정에 URL당 하나만 만들 수 있음
resource "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
  # 토큰의 aud 값. aws-actions/configure-aws-credentials 기본값
  client_id_list = ["sts.amazonaws.com"]
  # thumbprint_list 생략 : AWS가 GitHub 인증서를 직접 검증해서 provider 6.x에선 필요 없음
}

# 신뢰 정책 : 누가 이 Role을 가져갈 수 있나
data "aws_iam_policy_document" "gha_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }

    # 토큰이 AWS용으로 발급된 것인지
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    # 토큰이 내 repo의 main 브랜치에서 나온 것인지 (다른 repo, PR, 다른 브랜치는 거부)
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repo}:ref:refs/heads/main"]
    }
  }
}

resource "aws_iam_role" "gha_ecr_push" {
  name               = "${var.project}-gha-ecr-push"
  assume_role_policy = data.aws_iam_policy_document.gha_trust.json
}

# 권한 정책 : Role을 가져간 뒤 무엇을 할 수 있나
data "aws_iam_policy_document" "gha_ecr_push" {
  # docker login용 토큰 발급. 리소스를 지정할 수 없는 API라 "*"
  statement {
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  # 이미지 push에 필요한 최소 권한. frontend, backend repo만
  statement {
    actions = [
      "ecr:BatchCheckLayerAvailability", # 레이어가 이미 있는지 확인 (있으면 업로드 생략)
      "ecr:InitiateLayerUpload",
      "ecr:UploadLayerPart",
      "ecr:CompleteLayerUpload",
      "ecr:PutImage",      # 태그와 매니페스트 등록
      "ecr:BatchGetImage", # 같은 태그가 이미 있는지 확인
    ]
    resources = [for repo in aws_ecr_repository.app : repo.arn]
  }
}
# Role에 직접 붙는 인라인 정책 (이 Role 전용이라 별도 관리형 정책으로 만들지 않음)
resource "aws_iam_role_policy" "gha_ecr_push" {
  name   = "ecr-push"
  role   = aws_iam_role.gha_ecr_push.id
  policy = data.aws_iam_policy_document.gha_ecr_push.json
}
