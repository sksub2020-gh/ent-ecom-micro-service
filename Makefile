.PHONY: up down logs ps test seed shell-orders shell-inventory

# ── Start / Stop ─────────────────────────────────────────────
up:
	docker compose up --build -d
	@echo "\n✅ Services running:"
	@echo "   Orders API:        http://localhost:8001/docs"
	@echo "   Inventory API:     http://localhost:8002/docs"
	@echo "   Notifications API: http://localhost:8003/docs"
	@echo "   Mailpit (emails):  http://localhost:8025"

down:
	docker compose down

clean:
	docker compose down -v  # also removes volumes (resets DB)

# ── Logs ─────────────────────────────────────────────────────
logs:
	docker compose logs -f

logs-orders:
	docker compose logs -f orders

logs-worker:
	docker compose logs -f notifications-worker

# ── Status ───────────────────────────────────────────────────
ps:
	docker compose ps

# ── Seed test data ───────────────────────────────────────────
seed:
	@echo "Seeding inventory..."
	curl -s -X POST http://localhost:8002/v1/inventory/seed | python3 -m json.tool

# ── Quick smoke test ─────────────────────────────────────────
smoke:
	@echo "\n=== Health checks ==="
	curl -4 -s http://localhost:8001/health/live | python3 -m json.tool
	curl -4 -s http://localhost:8002/health/live | python3 -m json.tool
	@echo "\n=== Create order ==="
	curl -s -X POST http://localhost:8001/v1/orders \
	  -H "Content-Type: application/json" \
	  -d '{"customer_id":"cust_abc","items":[{"sku":"PROD-1","quantity":2,"unit_price":9.99}]}' \
	  | python3 -m json.tool

# ── Interactive shells ────────────────────────────────────────
shell-orders:
	docker compose exec orders /bin/bash

shell-db:
	docker compose exec postgres psql -U ecom -d ecom
