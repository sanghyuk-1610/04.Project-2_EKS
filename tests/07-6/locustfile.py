# 07-6 부하 테스트 : 맥에서 ALB를 거쳐 쇼핑몰에 요청을 보냄
# 실행 : uvx locust -f tests/07-6/locustfile.py --headless --host https://hyuk-1610.com --html tests/07-6/report.html
from locust import HttpUser, LoadTestShape, between, task


class Shopper(HttpUser):
    # 요청 하나를 마치고 0.5~1.5초 쉼 -> 사용자 1명이 초당 약 1번 요청
    wait_time = between(0.5, 1.5)

    # 괄호 안 숫자는 비율. 10 : 3 : 2 : 1로 섞어서 보냄
    @task(10)
    def products(self):
        self.client.get("/api/products")  # Redis 캐시

    @task(3)
    def products_db(self):
        self.client.get("/api/products/db")  # RDS 직접 조회

    @task(2)
    def main_page(self):
        self.client.get("/")  # frontend

    @task(1)
    def order(self):
        self.client.post("/api/orders")  # RDS 쓰기


class Steps(LoadTestShape):
    # (끝나는 시각(초), 사용자 수, 초당 늘리는 수)
    stages = [
        (120, 20, 5),  # 2분 : 평소 상태
        (420, 150, 10),  # 5분 : Pod가 늘어나는지
        (720, 400, 20),  # 5분 : 노드까지 늘어나는지
        (900, 20, 20),  # 3분 : 부하가 빠진 뒤
    ]

    def tick(self):
        now = self.get_run_time()
        for end, users, rate in self.stages:
            if now < end:
                return users, rate
        return None  # 끝
