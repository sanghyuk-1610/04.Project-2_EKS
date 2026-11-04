data "aws_region" "current" {}

locals {
  # list로 받은 AZ와 CIDR을 map으로 변환 (for_each 키를 AZ 이름으로)
  public_subnets  = { for i, az in var.azs : az => var.public_subnet_cidrs[i] }
  private_subnets = { for i, az in var.azs : az => var.private_subnet_cidrs[i] }

  # nat_per_az면 전부, 아니면 첫 번째 AZ 하나
  nat_azs = var.nat_per_az ? var.azs : [var.azs[0]]
}


resource "aws_vpc" "this" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true # EKS 노드, VPC Endpoint가 DNS 이름을 쓰려면 필요
  enable_dns_support   = true

  tags = { Name = "${var.name}-vpc" }
}

resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id

  tags = { Name = "${var.name}-igw" }
}

resource "aws_subnet" "public" {
  for_each = local.public_subnets

  vpc_id                  = aws_vpc.this.id
  availability_zone       = each.key
  cidr_block              = each.value
  map_public_ip_on_launch = true

  tags = merge(var.public_subnet_tags, { Name = "${var.name}-public-${each.key}" })
}

resource "aws_subnet" "private" {
  for_each = local.private_subnets

  vpc_id                  = aws_vpc.this.id
  availability_zone       = each.key
  cidr_block              = each.value
  map_public_ip_on_launch = false

  tags = merge(var.private_subnet_tags, { Name = "${var.name}-private-${each.key}" })
}

resource "aws_eip" "nat" {
  for_each = toset(local.nat_azs)
  domain   = "vpc"

  tags = { Name = "${var.name}-nat-eip-${each.key}" }
}

resource "aws_nat_gateway" "this" {
  for_each = toset(local.nat_azs)

  allocation_id = aws_eip.nat[each.key].id
  subnet_id     = aws_subnet.public[each.key].id # NAT는 Public Subnet에 위치

  tags = { Name = "${var.name}-nat-${each.key}" }
  # IGW가 먼저 있어야 NAT가 외부로 나갈 수 있음
  depends_on = [aws_internet_gateway.this]
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id

  tags = { Name = "${var.name}-public-rt" }
}

resource "aws_route" "public_internet" {
  route_table_id         = aws_route_table.public.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = aws_internet_gateway.this.id
}

resource "aws_route_table_association" "public" {
  for_each = aws_subnet.public

  subnet_id      = each.value.id
  route_table_id = aws_route_table.public.id
}

# NAT 1개면 1개, AZ마다 NAT면 AZ마다 1개
resource "aws_route_table" "private" {
  for_each = toset(local.nat_azs)
  vpc_id   = aws_vpc.this.id

  tags = { Name = "${var.name}-private-rt-${each.key}" }
}

resource "aws_route" "private_nat" {
  for_each = aws_route_table.private

  route_table_id         = each.value.id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = aws_nat_gateway.this[each.key].id
}

resource "aws_route_table_association" "private" {
  for_each = aws_subnet.private

  subnet_id = each.value.id
  # AZ마다 NAT면 자기 AZ의 테이블, 아니면 하나뿐인 테이블
  route_table_id = aws_route_table.private[var.nat_per_az ? each.key : local.nat_azs[0]].id
}


# S3 트래픽(ECR 이미지 레이어, Loki 로그)이 NAT를 거치지 않게 함. Gateway 타입은 무료
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.this.id
  service_name      = "com.amazonaws.${data.aws_region.current.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [for rt in aws_route_table.private : rt.id]

  tags = { Name = "${var.name}-s3-endpoint" }
}
