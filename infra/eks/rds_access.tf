# RDS SG(data layer) 에 3306 Inbound 추가
# 출발지 = Cluster SG
resource "aws_vpc_security_group_ingress_rule" "rds_from_cluster" {
  security_group_id            = data.terraform_remote_state.data.outputs.rds_sg_id
  referenced_security_group_id = aws_eks_cluster.this.vpc_config[0].cluster_security_group_id
  ip_protocol                  = "tcp"
  from_port                    = 3306
  to_port                      = 3306
  description                  = "MySQL from EKS Cluster SG"

  tags = { Name = "${var.project}-rds-from-cluster" }
}
