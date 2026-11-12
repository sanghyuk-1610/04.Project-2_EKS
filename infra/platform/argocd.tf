# ArgoCD 설치. argocd namespace + Pod들 + Application/AppProject CRD
resource "helm_release" "argocd" {
  name             = "argocd"
  namespace        = "argocd"
  create_namespace = true

  repository = "https://argoproj.github.io/argo-helm"
  chart      = "argo-cd"
  version    = "10.18.0" # ArgoCD v3.6.1

  values = [file("${path.module}/values/argocd.yaml")]

  wait    = true # Pod가 Ready 될 때까지 기다림 -> 다음 단계(Secret, root 앱)가 안전
  timeout = 600
}
