# root Application (app-of-apps). 
# argocd-apps 차트로 Application CR 1개를 만듦
resource "helm_release" "root_app" {
  name      = "root-app"
  namespace = "argocd"

  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argocd-apps"
  version    = "2.0.8"

  values = [templatefile("${path.module}/values/root-app.yaml", {
    repo_url      = var.repo_url
    repo_revision = var.repo_revision
  })]

  depends_on = [kubernetes_secret_v1.argocd_repo]
}
