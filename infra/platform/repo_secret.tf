# Secrets Manager에 수동으로 넣어 둔 SSH 개인키 읽기
data "aws_secretsmanager_secret_version" "argocd_repo" {
  secret_id = data.terraform_remote_state.data.outputs.argocd_repo_secret_name
}

# ArgoCD repo Secret. 
# 이 label이 붙은 Secret을 ArgoCD가 repo 접속 정보로 인식
resource "kubernetes_secret_v1" "argocd_repo" {
  metadata {
    name      = "config-repo"
    namespace = "argocd"
    labels = {
      "argocd.argoproj.io/secret-type" = "repository"
    }
  }

  data = {
    type          = "git"
    url           = var.repo_url
    sshPrivateKey = data.aws_secretsmanager_secret_version.argocd_repo.secret_string
  }

  depends_on = [helm_release.argocd]
}
