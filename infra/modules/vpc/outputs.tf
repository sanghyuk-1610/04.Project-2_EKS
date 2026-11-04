output "vpc_id" {
  value = aws_vpc.this.id
}

output "vpc_cidr" {
  value = aws_vpc.this.cidr_block
}

# for_each 리소스는 map이라 values()로 꺼내서 ID만 모음
output "public_subnet_ids" {
  value = [for s in aws_subnet.public : s.id]
}

output "private_subnet_ids" {
  value = [for s in aws_subnet.private : s.id]
}

output "nat_public_ips" {
  description = "NAT EIP (외부에서 보이는 출발지 IP)"
  value       = [for e in aws_eip.nat : e.public_ip]
}
