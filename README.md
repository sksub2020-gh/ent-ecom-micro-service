# ecom — FastAPI Microservices Learning Project

Three services that cover every concept in the production guide.

## Architecture

```
┌─────────────────────────────────────────────────────┐
│                    Client / curl                     │
└──────────┬──────────────────────────┬───────────────┘
           │ :8001                    │ :8002
    ┌──────▼──────┐           ┌───────▼──────┐
    │   orders    │──httpx───▶│  inventory   │
    │   service   │           │   service    │
    └──────┬──────┘           └───────┬──────┘
           │ ARQ enqueue              │
           ▼                          │
    ┌─────────────┐           ┌───────▼──────┐
    │    Redis    │           │  PostgreSQL  │
    └──────┬──────┘           │  (schemas:   │
           │ dequeue          │  orders +    │
    ┌──────▼──────┐           │  inventory)  │
    │  notif.     │           └──────────────┘
    │  worker     │
    └──────┬──────┘
           │ SMTP
    ┌──────▼──────┐
    │   Mailpit   │  ← view emails at localhost:8025
    └─────────────┘
```

## Prerequisites

- OrbStack (you have this ✅)
- Python 3.12+ (for running tests locally)

## Setup

```bash
# 1. Start everything
make up

# 2. Wait ~10s for DB to init, then smoke test
make smoke

# 3. View logs
make logs
```

## Services

| Service | URL | Docs |
|---------|-----|------|
| Orders | http://localhost:8001 | http://localhost:8001/docs |
| Inventory | http://localhost:8002 | http://localhost:8002/docs |
| Notifications | http://localhost:8003 | http://localhost:8003/docs |
| Mailpit | http://localhost:8025 | — |

## Try it manually

```bash
# Check inventory
curl http://localhost:8002/v1/inventory/PROD-1

# Create an order (triggers inventory reservation + email)
curl -X POST http://localhost:8001/v1/orders \
  -H "Content-Type: application/json" \
  -d '{
    "customer_id": "cust_abc",
    "items": [
      {"sku": "PROD-1", "quantity": 2, "unit_price": 9.99},
      {"sku": "PROD-2", "quantity": 1, "unit_price": 24.99}
    ]
  }'

# Get the order back (note the order ID from above)
curl http://localhost:8001/v1/orders/<order_id>

# Try out-of-stock item (PROD-3 has 0 stock)
curl -X POST http://localhost:8001/v1/orders \
  -H "Content-Type: application/json" \
  -d '{"customer_id":"cust_abc","items":[{"sku":"PROD-3","quantity":1,"unit_price":5.00}]}'

# Check your email was "sent" — open http://localhost:8025
```

## Deliberate Experiments (learning exercises)

### 1. Trigger the circuit breaker
```bash
# Stop inventory service
docker compose stop inventory

# Hit orders 6 times — watch logs switch from "retrying" to "circuit open"
for i in {1..6}; do
  curl -s -X POST http://localhost:8001/v1/orders \
    -H "Content-Type: application/json" \
    -d '{"customer_id":"test","items":[{"sku":"PROD-1","quantity":1,"unit_price":9.99}]}'
  echo ""
done

# Restart inventory
docker compose start inventory
```

### 2. See the connection pool in action
```bash
# Install locust
pip install locust

# Run load test
locust -f scripts/locustfile.py --host http://localhost:8001 \
  --users 50 --spawn-rate 10 --run-time 30s --headless
```

### 3. See N+1 would look like
```bash
# Connect to DB
make shell-db

# In psql — enable query logging
ALTER SYSTEM SET log_min_duration_statement = 0;
SELECT pg_reload_conf();

# Now hit the orders endpoint and watch logs
\q
make logs-orders
```

### 4. Test idempotency
```bash
# Same idempotency key twice — should create only 1 order
KEY=$(uuidgen)
for i in {1..3}; do
  curl -s -X POST http://localhost:8001/v1/orders \
    -H "Content-Type: application/json" \
    -H "Idempotency-Key: $KEY" \
    -d '{"customer_id":"cust_abc","items":[{"sku":"PROD-1","quantity":1,"unit_price":9.99}]}'
  echo ""
done
# All 3 return the same order ID
```

## Project Structure

```
ecom/
├── docker-compose.yml
├── Makefile
├── infra/
│   └── postgres/init.sql      # Schema setup
└── services/
    ├── orders/
    │   ├── Dockerfile
    │   ├── requirements.txt
    │   └── app/
    │       ├── main.py         # App factory + lifespan
    │       ├── config.py       # Settings (pydantic-settings)
    │       ├── database.py     # Engine + session factory
    │       ├── dependencies.py # DI container
    │       ├── models/
    │       │   ├── order.py    # SQLAlchemy models
    │       │   └── schemas.py  # Pydantic schemas
    │       ├── repositories/
    │       │   └── order_repository.py  # DB queries only
    │       ├── services/
    │       │   ├── order_service.py     # Business logic
    │       │   └── inventory_client.py  # httpx + circuit breaker
    │       └── routers/
    │           ├── orders.py   # HTTP endpoints
    │           └── health.py   # Health checks
    ├── inventory/              # Leaner, same pattern
    └── notifications/
        └── app/workers/tasks.py  # ARQ background tasks
```

---

## Alembic Migrations

Schema changes are now managed by Alembic, not `create_all`.

### First time setup (after make up)
```bash
# Apply all migrations to latest
make migrate

# Verify current version
make status
```

### Daily workflow
```bash
# 1. Change a SQLAlchemy model in app/models/
# 2. Autogenerate migration (detects the diff)
make migration service=orders msg="add_email_to_orders"

# 3. Review the generated file in alembic/versions/ — always review before running
# 4. Apply it
make migrate

# Oops, need to roll back?
make rollback service=orders
```

### Understanding the migration chain
```
001_initial_schema.py    (down_revision = None)   ← first ever
002_add_notes_to_orders  (down_revision = '001')  ← builds on 001
003_...                  (down_revision = '002')  ← builds on 002
```

Alembic walks this chain to know what to run and in what order.

### Key rule
**Never edit a migration that has already run in production.**
If you made a mistake, write a new migration that fixes it.
Migration files are append-only history — like git commits.
