#!/bin/bash
# 07-7 RTO 측정 : 다시 만들기 시작 ~ 쇼핑몰이 상품을 돌려줄 때까지
# 실행 (repo 루트) : bash tests/07-7/rto.sh full     전체 재구축 (network부터)
#                    bash tests/07-7/rto.sh cluster  클러스터만 재구축 (eks부터)
set -euo pipefail

MODE=${1:?full 또는 cluster}
DOMAIN=hyuk-1610.com
REGION=ap-northeast-2
LOG=tests/07-7/result-$MODE.txt

case $MODE in
  full)
    # 토큰은 시간을 재기 전에 받아 둠 (화면, 명령 기록에 안 남음)
    read -rsp "GitHub 토큰: " GH_TOKEN; echo ;;
  cluster) ;;
  *) echo "full 또는 cluster"; exit 1 ;;
esac

START=$(date +%s)
LAST=$START
echo "시작 $(date '+%F %T') ($MODE)" | tee "$LOG"

# 직전 기록부터 걸린 시간, 시작부터 걸린 시간을 적음
mark() {
  local now; now=$(date +%s)
  printf '%s : 구간 %d분 %02d초, 누적 %d분 %02d초\n' "$1" \
    $(((now - LAST) / 60)) $(((now - LAST) % 60)) \
    $(((now - START) / 60)) $(((now - START) % 60)) | tee -a "$LOG"
  LAST=$now
}

apply() {
  terraform -chdir="infra/$1" apply -auto-approve -input=false
  mark "$1"
}

# 상품 API가 200인지 확인. frontend가 아니라 backend, RDS까지 살아야 200
# Route 53에 직접 물어봄 -> 레코드가 생기기 전의 "없음" 이 맥에 캐시되는 것을 피함
shop_ready() {
  local ip
  ip=$(dig +short "$DOMAIN" "@$NS" | head -1) || return 1
  [ -n "$ip" ] || return 1
  curl -sf -o /dev/null -m 5 --resolve "$DOMAIN:443:$ip" "https://$DOMAIN/api/products/db"
}

all_healthy() {
  local s
  s=$(kubectl get applications -n argocd -o jsonpath='{range .items[*]}{.status.health.status}{"\n"}{end}') || return 1
  [ -n "$s" ] && ! grep -qv '^Healthy$' <<<"$s"
}

if [ "$MODE" = full ]; then
  apply network
  apply data
  aws secretsmanager put-secret-value --region "$REGION" --secret-id hyuk-eks/argocd-repo \
    --secret-string "file://$HOME/.ssh/argocd-hyuk2-key" >/dev/null
  printf '{"token":"%s"}' "$GH_TOKEN" | aws secretsmanager put-secret-value --region "$REGION" \
    --secret-id hyuk-eks/github --secret-string file:///dev/stdin >/dev/null
  mark "Secret 값 입력"
fi

apply eks
apply platform
aws eks update-kubeconfig --name hyuk-eks --region "$REGION" >/dev/null

NS=$(dig +short NS "$DOMAIN" | head -1)
until shop_ready; do sleep 5; done
mark "쇼핑몰 응답 (RTO)"

until all_healthy; do sleep 5; done
mark "Application 전부 정상"
