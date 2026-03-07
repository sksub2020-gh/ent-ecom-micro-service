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
	curl -4 http://localhost:8001/health/live | python3 -m json.tool
	curl -4 http://localhost:8002/health/live | python3 -m json.tool
	@echo "\n=== Create order ==="
	curl -4 -X POST http://localhost:8001/v1/orders \
	  -H "Content-Type: application/json" \
	  -d '{"customer_id":"cust_abc","items":[{"sku":"PROD-1","quantity":2,"unit_price":9.99}]}' \
	  | python3 -m json.tool

# ── Interactive shells ────────────────────────────────────────
shell-orders:
	docker compose exec orders /bin/bash

shell-db:
	docker compose exec postgres psql -U ecom -d ecom

# ── Alembic Migrations ───────────────────────────────────────
# Run all migrations to latest for all services
migrate:
	@echo "--- Migrating orders ---"
	docker compose exec orders alembic upgrade head
	@echo "--- Migrating inventory ---"
	docker compose exec inventory alembic upgrade head
	@echo "✅ All migrations complete"

# Roll back one migration on a specific service
# Usage: make rollback service=orders
rollback:
	docker compose exec $(service) alembic downgrade -1

# Show current migration version
status:
	@echo "--- Orders ---"
	docker compose exec orders alembic current
	@echo "--- Inventory ---"
	docker compose exec inventory alembic current

# Show full migration history
history:
	@echo "--- Orders ---"
	docker compose exec orders alembic history --verbose
	@echo "--- Inventory ---"
	docker compose exec inventory alembic history --verbose

# Autogenerate a new migration (detects model changes)
# Usage: make migration service=orders msg="add_email_to_orders"
migration:
	docker compose exec $(service) alembic revision --autogenerate -m "$(msg)"
