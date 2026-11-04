# RDS를 둘 수 있는 서브넷 목록 (Single-AZ여도 서브넷 그룹은 2개 AZ 이상 필요)
resource "aws_db_subnet_group" "this" {
  name       = "${var.project}-db"
  subnet_ids = local.network.private_subnet_ids

  tags = { Name = "${var.project}-db" }
}

# RDS SG : 여기선 빈 SG만 만듦
# Inbound 3306 from Cluster SG 규칙은 eks 레이어(rds_access.tf)에서 추가 (Cluster SG는 EKS가 만들어서)
# Terraform은 새 SG의 기본 Outbound(전체 허용)를 지움 -> RDS는 밖으로 나갈 일이 없어서 그대로 둠
resource "aws_security_group" "rds" {
  name        = "${var.project}-rds"
  description = "RDS MySQL. Inbound 3306 from Cluster SG is added in eks layer"
  vpc_id      = local.network.vpc_id

  tags = { Name = "${var.project}-rds" }
}

resource "aws_db_instance" "this" {
  identifier     = "${var.project}-mysql"
  engine         = "mysql"
  engine_version = var.rds_engine_version
  instance_class = var.rds_instance_class

  # 스토리지
  allocated_storage = 20
  storage_type      = "gp3"
  storage_encrypted = true # 기본 KMS 키(aws/rds)로 암호화

  db_name  = var.db_name
  username = var.db_username
  password = random_password.rds.result

  db_subnet_group_name   = aws_db_subnet_group.this.name
  vpc_security_group_ids = [aws_security_group.rds.id]
  availability_zone      = var.rds_az
  multi_az               = false
  publicly_accessible    = false

  backup_retention_period = 7
  deletion_protection     = false
  skip_final_snapshot     = true # destroy할 때 최종 스냅샷을 만들지 않음 (만들면 삭제가 느려지고 스냅샷 요금 발생)
  apply_immediately       = true # 설정 변경을 다음 유지보수 시간까지 미루지 않고 바로 적용

  tags = { Name = "${var.project}-mysql" }
}
