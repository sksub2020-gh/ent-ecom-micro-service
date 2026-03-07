"""
Load test with locust.
Install: pip install locust
Run:     locust -f scripts/locustfile.py --host http://localhost:8001
Then open: http://localhost:8089
"""
import random
from locust import HttpUser, task, between


class OrderServiceUser(HttpUser):
    wait_time = between(0.5, 2)

    @task(3)
    def create_order(self):
        skus = ["PROD-1", "PROD-2"]
        self.client.post(
            "/v1/orders",
            json={
                "customer_id": f"cust_{random.randint(1, 100)}",
                "items": [
                    {
                        "sku": random.choice(skus),
                        "quantity": random.randint(1, 3),
                        "unit_price": round(random.uniform(5, 50), 2),
                    }
                ],
            },
        )

    @task(1)
    def health_check(self):
        self.client.get("/health/live")
