# Alertmanager가 보낸 알람을 이메일로 전달
# 토픽을 지우면 구독 확인을 다시 해야 해서 global 레이어(평소 안 지움)에 둠
resource "aws_sns_topic" "alerts" {
  name = "${var.project}-alerts"
}

# apply 후 확인 메일의 링크를 눌러야 구독이 시작됨
resource "aws_sns_topic_subscription" "alerts_email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
