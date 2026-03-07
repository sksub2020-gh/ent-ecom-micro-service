import { useState } from "react";

const sections = [
  {
    id: "design",
    icon: "⬡",
    label: "Architecture Design",
    color: "#00FFB2",
    topics: [
      {
        title: "Service Boundaries (Domain-Driven Design)",
        tag: "CRITICAL",
        content: `Define services around **business capabilities**, not technical layers.

**Bad**: UserService, DatabaseService, ValidationService
**Good**: OrderService, InventoryService, NotificationService

Rules of thumb:
- Each service owns its data — no shared databases between services
- If 2 services share a table, they should probably be 1 service
- Ask: "Can this service be deployed independently?" — if no, rethink
- Team size heuristic: one service = one team (2-pizza rule)

FastAPI tip: Use **APIRouter** to namespace routes per domain within a single app during early stages, then extract to separate services when traffic justifies it.`,
        code: `# project structure (production)
services/
  orders/
    app/
      main.py         # FastAPI app factory
      routers/        # APIRouter per domain
      models/         # SQLAlchemy/Pydantic
      services/       # Business logic (no FastAPI deps)
      repositories/   # DB access layer
      dependencies.py # DI container
    Dockerfile
    pyproject.toml
  inventory/
    ...
  notifications/
    ...
infra/
  docker-compose.yml
  k8s/`
      },
      {
        title: "App Factory Pattern",
        tag: "BEST PRACTICE",
        content: `Never instantiate FastAPI at module level in production. Use a **create_app() factory** — enables testing, config injection, and plugin architecture.`,
        code: `# app/main.py
from fastapi import FastAPI
from contextlib import asynccontextmanager
from .routers import orders, health
from .database import init_db
from .config import Settings

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    await init_db()
    app.state.settings = Settings()
    yield
    # Shutdown — close connections, flush queues
    await close_db()

def create_app(settings: Settings = None) -> FastAPI:
    app = FastAPI(
        title="Order Service",
        lifespan=lifespan,
        docs_url="/docs" if settings.DEBUG else None,  # Hide in prod
        redoc_url=None,
    )
    app.include_router(orders.router, prefix="/v1/orders")
    app.include_router(health.router, prefix="/health")
    return app

app = create_app()`
      },
      {
        title: "Dependency Injection — The Right Way",
        tag: "CORE SKILL",
        content: `FastAPI's DI is powerful. Use it for DB sessions, auth, config, and service classes. **Never** use global state or singletons directly.

Key patterns:
- **Yield dependencies** for resources that need cleanup (DB sessions)
- **Lru_cache** for config (loaded once)
- **Protocol classes** for testable service interfaces`,
        code: `# dependencies.py
from functools import lru_cache
from typing import Annotated, AsyncGenerator
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession
from .database import AsyncSessionFactory
from .config import Settings

@lru_cache
def get_settings() -> Settings:
    return Settings()  # Reads from env once

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionFactory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise

# Type aliases — clean, reusable
DBSession = Annotated[AsyncSession, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]

# In router
@router.post("/orders")
async def create_order(
    payload: OrderCreate,
    db: DBSession,
    settings: AppSettings,
    current_user: Annotated[User, Depends(require_auth)],
):
    ...`
      },
      {
        title: "Inter-Service Communication",
        tag: "ARCHITECTURE",
        content: `Two patterns — choose based on use case:

**Synchronous (HTTP/gRPC)**: Use when you need an immediate response. Keep with gRPC for internal service-to-service calls (faster, typed, streaming). Use httpx AsyncClient, never requests.

**Asynchronous (Message Queue)**: Use for anything that can be eventually consistent — emails, inventory updates, audit logs. Kafka for high throughput, RabbitMQ for complex routing, Redis Streams for simple cases.

**Golden rule**: Prefer async messaging. If Service A calls Service B synchronously, A's availability depends on B — you've coupled them.`,
        code: `# Async HTTP client — shared, not per-request
# services/clients/inventory_client.py
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential

class InventoryClient:
    def __init__(self, base_url: str, timeout: float = 5.0):
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=timeout,
            headers={"X-Internal-Token": "..."},
        )

    @retry(stop=stop_after_attempt(3),
           wait=wait_exponential(min=0.5, max=4))
    async def reserve_items(self, items: list[dict]) -> dict:
        response = await self._client.post("/reserve", json=items)
        response.raise_for_status()
        return response.json()

    async def close(self):
        await self._client.aclose()

# Register in lifespan
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.inventory = InventoryClient(settings.INVENTORY_URL)
    yield
    await app.state.inventory.close()`
      }
    ]
  },
  {
    id: "async",
    icon: "⟳",
    label: "Async & Performance",
    color: "#FF6B35",
    topics: [
      {
        title: "Async All the Way Down",
        tag: "CRITICAL",
        content: `FastAPI is ASGI — use **async/await** everywhere or you kill concurrency. A single sync blocking call blocks the entire event loop.

Rules:
- Use **asyncpg** or SQLAlchemy async for DB
- Use **httpx.AsyncClient** for HTTP calls
- Use **aioboto3** for AWS, **aioredis** for Redis
- If you MUST use a sync library, run it in a threadpool: \`await run_in_threadpool(sync_fn)\`
- CPU-bound work (ML inference, image processing) → **ProcessPoolExecutor**, not threads`,
        code: `import asyncio
from fastapi.concurrency import run_in_threadpool
from concurrent.futures import ProcessPoolExecutor

executor = ProcessPoolExecutor(max_workers=4)

# CPU-bound task (e.g., image resize, ML)
@router.post("/process-image")
async def process_image(file: UploadFile):
    data = await file.read()
    # Offload to process pool — doesn't block event loop
    result = await asyncio.get_event_loop().run_in_executor(
        executor, cpu_heavy_transform, data
    )
    return result

# Legacy sync DB library — wrap it
@router.get("/legacy")
async def legacy_endpoint(db=Depends(get_sync_db)):
    result = await run_in_threadpool(db.execute, "SELECT ...")
    return result`
      },
      {
        title: "Database Connection Pooling",
        tag: "PERFORMANCE",
        content: `Connection pool misconfiguration is the #1 FastAPI performance killer in production.

**SQLAlchemy async pool settings:**
- \`pool_size\`: Persistent connections (default: 5 — WAY too low)
- \`max_overflow\`: Extra connections under load
- \`pool_timeout\`: How long to wait for a connection
- \`pool_pre_ping\`: Test connections before use (prevents stale conn errors)

Rule of thumb: \`pool_size = (num_workers * 2) + 1\` per service instance.`,
        code: `# database.py
from sqlalchemy.ext.asyncio import (
    create_async_engine, AsyncSession, async_sessionmaker
)

DATABASE_URL = "postgresql+asyncpg://user:pass@host/db"

engine = create_async_engine(
    DATABASE_URL,
    pool_size=20,           # Base pool
    max_overflow=10,        # Burst capacity
    pool_timeout=30,        # Seconds to wait
    pool_pre_ping=True,     # Health check connections
    pool_recycle=3600,      # Recycle after 1hr (avoid stale)
    echo=False,             # Never True in prod (massive logs)
)

AsyncSessionFactory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,  # Avoid lazy-load issues post-commit
)`
      },
      {
        title: "Background Tasks vs Celery vs ARQ",
        tag: "GOTCHA",
        content: `**FastAPI BackgroundTasks**: OK for fire-and-forget (send email, log event). NOT for reliability — if the server dies, the task is lost. No retries, no queue.

**Celery**: Battle-tested, great ecosystem. But uses sync workers by default. Use \`gevent\` pool for I/O-bound, or \`solo\` for simple cases.

**ARQ** (async redis queue): Best for async FastAPI apps. Native async, simple, Redis-backed, built-in retries.

**Rule**: BackgroundTasks for < 1s work with no retry needs. ARQ/Celery for anything else.`,
        code: `# ARQ worker setup
# workers/tasks.py
import arq

async def send_order_email(ctx, order_id: str):
    """Retried automatically on failure"""
    db = ctx["db"]
    order = await db.get_order(order_id)
    await send_email(order.user_email, order)

class WorkerSettings:
    functions = [send_order_email]
    redis_settings = arq.connections.RedisSettings(host="redis")
    max_jobs = 50
    job_timeout = 300
    retry_jobs = True

# In FastAPI endpoint
from arq import create_pool

@router.post("/orders")
async def create_order(payload: OrderCreate, request: Request):
    order = await order_service.create(payload)
    # Enqueue — non-blocking
    redis = request.app.state.arq_redis
    await redis.enqueue_job("send_order_email", order.id)
    return order`
      }
    ]
  },
  {
    id: "reliability",
    icon: "⬤",
    label: "Reliability & Resilience",
    color: "#A78BFA",
    topics: [
      {
        title: "Circuit Breakers & Timeouts",
        tag: "PRODUCTION MUST",
        content: `In microservices, cascading failures kill systems. Service A calls B which calls C — if C is slow, A's threads pile up and crash.

**Always set timeouts** on every external call. No exceptions.

**Circuit breaker pattern**: After N failures, "open" the circuit and fast-fail for T seconds. Prevents hammering a down service. Use \`pybreaker\` or build with \`tenacity\`.`,
        code: `# Resilient HTTP client with circuit breaker
import pybreaker
import httpx
from tenacity import retry, stop_after_attempt, wait_exponential, retry_if_exception_type

breaker = pybreaker.CircuitBreaker(
    fail_max=5,        # Open after 5 failures
    reset_timeout=30,  # Try again after 30s
)

class ResilientServiceClient:
    def __init__(self, base_url: str):
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(
                connect=2.0,  # Connection timeout
                read=5.0,     # Read timeout
                write=2.0,
            )
        )

    @breaker
    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=0.5, max=4),
        retry=retry_if_exception_type(httpx.TransientError),
    )
    async def call(self, path: str, **kwargs):
        resp = await self._client.get(path, **kwargs)
        resp.raise_for_status()
        return resp.json()`
      },
      {
        title: "Health Checks — Deep vs Shallow",
        tag: "DEPLOYMENT",
        content: `Two types of health checks:

**Shallow** (/health/live): "Is the process running?" Just return 200. Used by k8s **liveness** probe to restart crashed pods.

**Deep** (/health/ready): "Can I serve traffic?" Check DB, cache, dependencies. Used by k8s **readiness** probe to route traffic. If DB is down, return 503 — load balancer stops sending requests.

**Never** mix them. A deep check on liveness = unnecessary restarts when DB is slow.`,
        code: `# routers/health.py
from fastapi import APIRouter, status
from sqlalchemy import text
import redis.asyncio as redis

router = APIRouter(tags=["health"])

@router.get("/health/live")
async def liveness():
    """k8s liveness — just confirm process is up"""
    return {"status": "alive"}

@router.get("/health/ready", status_code=status.HTTP_200_OK)
async def readiness(
    db: DBSession,
    request: Request,
):
    """k8s readiness — check all dependencies"""
    checks = {}
    overall = True

    # DB check
    try:
        await db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception as e:
        checks["database"] = f"error: {e}"
        overall = False

    # Redis check
    try:
        r = request.app.state.redis
        await r.ping()
        checks["cache"] = "ok"
    except Exception as e:
        checks["cache"] = f"error: {e}"
        overall = False

    if not overall:
        raise HTTPException(503, detail=checks)
    return {"status": "ready", "checks": checks}`
      },
      {
        title: "Idempotency — Handle Retries Safely",
        tag: "GOTCHA",
        content: `Networks fail. Clients retry. Without idempotency, a "Create Order" called twice creates two orders.

**Idempotency keys**: Client sends a unique key per logical operation. Server stores the result and returns it on duplicate requests.

Critical for: payment processing, order creation, any state-mutating operation. Use Redis with TTL to store results.`,
        code: `# Idempotency middleware
import hashlib, json
from fastapi import Request, Response

async def idempotency_middleware(request: Request, call_next):
    idem_key = request.headers.get("Idempotency-Key")
    
    if not idem_key or request.method not in ("POST", "PUT"):
        return await call_next(request)
    
    redis = request.app.state.redis
    cache_key = f"idem:{idem_key}"
    
    # Check cache
    cached = await redis.get(cache_key)
    if cached:
        data = json.loads(cached)
        return Response(
            content=data["body"],
            status_code=data["status"],
            headers={"X-Idempotent-Replayed": "true"},
            media_type="application/json",
        )
    
    response = await call_next(request)
    
    # Cache result for 24h
    body = b""
    async for chunk in response.body_iterator:
        body += chunk
    
    await redis.setex(cache_key, 86400, json.dumps({
        "body": body.decode(),
        "status": response.status_code,
    }))
    
    return Response(content=body, status_code=response.status_code,
                    headers=dict(response.headers), media_type="application/json")`
      }
    ]
  },
  {
    id: "scaling",
    icon: "△",
    label: "Scaling Strategies",
    color: "#38BDF8",
    topics: [
      {
        title: "Horizontal Scaling with Uvicorn + Gunicorn",
        tag: "DEPLOYMENT",
        content: `**Uvicorn** = ASGI server (single process, async).
**Gunicorn** = Process manager (multi-process).

In production: Gunicorn manages workers, each worker is a Uvicorn process. Workers = 2-4x CPU cores for I/O-bound apps.

Behind the scenes: Nginx/Traefik → Gunicorn → N Uvicorn workers → FastAPI.

In Kubernetes: Skip Gunicorn, use \`uvicorn\` directly per pod, and scale via HPA (Horizontal Pod Autoscaler). Let k8s manage process count.`,
        code: `# Dockerfile (production)
FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Kubernetes: use uvicorn directly, scale via HPA
CMD ["uvicorn", "app.main:app",
     "--host", "0.0.0.0",
     "--port", "8000",
     "--workers", "1",     # 1 worker per pod
     "--loop", "uvloop",   # Faster event loop
     "--http", "httptools"]  # Faster HTTP parser

# --- gunicorn.conf.py (VM/bare metal) ---
# workers = multiprocessing.cpu_count() * 2 + 1
# worker_class = "uvicorn.workers.UvicornWorker"
# bind = "0.0.0.0:8000"
# keepalive = 65
# timeout = 120`
      },
      {
        title: "Caching Strategies",
        tag: "PERFORMANCE",
        content: `Three levels of caching:

1. **In-process cache**: \`functools.lru_cache\` or \`cachetools\`. Fast, but not shared between workers/pods.
2. **Redis cache**: Shared across all instances. Use for responses, DB query results, computed data.
3. **HTTP caching**: Set Cache-Control headers for CDN/proxy caching of public endpoints.

**Cache-Aside pattern**: Check cache → if miss, query DB → write to cache → return. Always set TTL.`,
        code: `# Redis caching decorator
import json, hashlib
from functools import wraps

def cache(ttl: int = 300, key_prefix: str = ""):
    def decorator(func):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            # Build cache key from function args
            key_data = f"{key_prefix}:{func.__name__}:{args}:{kwargs}"
            cache_key = hashlib.md5(key_data.encode()).hexdigest()
            
            redis = get_redis()  # From app state
            
            cached = await redis.get(cache_key)
            if cached:
                return json.loads(cached)
            
            result = await func(*args, **kwargs)
            await redis.setex(cache_key, ttl, json.dumps(result))
            return result
        return wrapper
    return decorator

# Usage
@router.get("/products/{category}")
@cache(ttl=60, key_prefix="products")
async def get_products(category: str, db: DBSession):
    return await db.get_products(category)

# Invalidation on mutation
@router.post("/products")
async def create_product(payload: ProductCreate, redis=Depends(get_redis)):
    product = await product_service.create(payload)
    # Invalidate category cache
    keys = await redis.keys(f"*products*{payload.category}*")
    if keys:
        await redis.delete(*keys)
    return product`
      },
      {
        title: "Rate Limiting",
        tag: "SECURITY",
        content: `Rate limiting protects services from abuse and prevents noisy neighbors in multi-tenant systems. Two approaches:

**Token bucket** (burst-friendly): Allow short bursts, then throttle. Best for APIs.
**Fixed window**: Simple, but allows 2x burst at window boundary.
**Sliding window** (Redis): Most accurate, use in production.

Implement at the **gateway level first** (Nginx, Kong, AWS API GW), then add per-service limits for fine-grained control.`,
        code: `# Sliding window rate limiter with Redis
import time
from fastapi import HTTPException, Request

async def rate_limit(
    request: Request,
    limit: int = 100,
    window: int = 60
):
    redis = request.app.state.redis
    # Identify by IP or API key
    identifier = request.headers.get(
        "X-API-Key",
        request.client.host
    )
    key = f"ratelimit:{identifier}"
    now = time.time()
    
    pipe = redis.pipeline()
    # Remove old entries outside window
    pipe.zremrangebyscore(key, 0, now - window)
    # Count current requests
    pipe.zcard(key)
    # Add this request
    pipe.zadd(key, {str(now): now})
    pipe.expire(key, window)
    
    results = await pipe.execute()
    request_count = results[1]
    
    if request_count >= limit:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded",
            headers={"Retry-After": str(window)}
        )

# Apply as dependency
@router.get("/api/resource")
async def endpoint(
    _=Depends(lambda req: rate_limit(req, limit=100, window=60))
):
    ...`
      }
    ]
  },
  {
    id: "observability",
    icon: "◈",
    label: "Observability",
    color: "#FB923C",
    topics: [
      {
        title: "Structured Logging",
        tag: "MUST HAVE",
        content: `Plain text logs are useless at scale. Use **structured JSON logging** so logs can be queried, aggregated, and alerted on (Datadog, CloudWatch, Loki).

**Every log entry should have**: timestamp, level, service name, trace_id, span_id, request_id, user_id (if applicable), duration.

Use **structlog** — pairs perfectly with FastAPI. Bind context once, it flows through all logs in the request.`,
        code: `# logging_config.py
import structlog, logging, sys

def setup_logging():
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,  # Request context
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.JSONRenderer(),  # JSON output
        ],
        wrapper_class=structlog.BoundLogger,
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(),
    )

# Middleware — bind request context to all logs
import uuid
from structlog.contextvars import clear_contextvars, bind_contextvars

@app.middleware("http")
async def logging_middleware(request: Request, call_next):
    clear_contextvars()
    request_id = request.headers.get("X-Request-Id", str(uuid.uuid4()))
    bind_contextvars(
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        service="order-service",
    )
    
    start = time.time()
    response = await call_next(request)
    duration = time.time() - start
    
    log = structlog.get_logger()
    log.info("request_complete",
             status=response.status_code,
             duration_ms=round(duration * 1000, 2))
    
    response.headers["X-Request-Id"] = request_id
    return response`
      },
      {
        title: "Distributed Tracing with OpenTelemetry",
        tag: "ADVANCED",
        content: `When a request touches 5 services, how do you debug a slowdown? **Distributed tracing** — each service adds spans to a trace, giving you a full waterfall view.

**OpenTelemetry** is the standard. Auto-instruments FastAPI, SQLAlchemy, httpx with minimal code. Export to Jaeger, Tempo, or Datadog.

The correlation ID / trace ID must flow through all service calls via HTTP headers (\`traceparent\`).`,
        code: `# telemetry.py
from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor

def setup_tracing(app, service_name: str):
    provider = TracerProvider()
    exporter = OTLPSpanExporter(
        endpoint="http://otel-collector:4317"
    )
    provider.add_span_processor(BatchSpanProcessor(exporter))
    trace.set_tracer_provider(provider)
    
    # Auto-instrument everything
    FastAPIInstrumentor.instrument_app(app)
    SQLAlchemyInstrumentor().instrument(engine=engine)
    HTTPXClientInstrumentor().instrument()

# Adding custom spans for business logic
tracer = trace.get_tracer(__name__)

async def process_payment(order_id: str, amount: float):
    with tracer.start_as_current_span("process_payment") as span:
        span.set_attribute("order.id", order_id)
        span.set_attribute("payment.amount", amount)
        result = await payment_gateway.charge(amount)
        span.set_attribute("payment.status", result.status)
        return result`
      }
    ]
  },
  {
    id: "gotchas",
    icon: "⚠",
    label: "Gotchas & Pitfalls",
    color: "#F43F5E",
    topics: [
      {
        title: "Pydantic V2 Performance Traps",
        tag: "GOTCHA",
        content: `FastAPI uses Pydantic for validation. V2 is 5-50x faster than V1, but has subtle traps:

- **model_validate vs __init__**: Use \`model_validate()\` for dicts from DB/external sources
- **Avoid validators that query DB** — keep models pure, put DB logic in services
- **response_model serialization cost**: Serializing large nested models is slow. Use \`response_model_exclude_unset=True\` and \`model_fields_set\` to only serialize changed fields
- **Circular imports**: Pydantic models importing each other → use \`model_rebuild()\``,
        code: `from pydantic import BaseModel, field_validator, model_validator
from typing import Annotated
from pydantic import StringConstraints

# V2 patterns
class OrderCreate(BaseModel):
    model_config = {"str_strip_whitespace": True}
    
    # Use Annotated for reusable constraints
    customer_id: Annotated[str, StringConstraints(min_length=1, max_length=50)]
    items: list[OrderItem]
    
    @model_validator(mode="after")
    def validate_business_rules(self):
        if len(self.items) == 0:
            raise ValueError("Order must have at least one item")
        return self

# Efficient response serialization
@router.get("/orders/{id}")
async def get_order(id: str, db: DBSession):
    order = await order_repo.get(db, id)
    # Only serialize fields actually set
    return order.model_dump(exclude_unset=True, exclude_none=True)`
      },
      {
        title: "The N+1 Query Problem",
        tag: "PERFORMANCE KILLER",
        content: `The most common DB performance issue. You fetch 100 orders, then for each order, you make a DB call to fetch the user. = 101 queries instead of 1.

**SQLAlchemy fix**: Use \`selectinload\` or \`joinedload\` for relationships. **Never** access lazy-loaded relationships after the session is closed (causes \`MissingGreenlet\` in async).

Always profile queries in development with \`echo=True\` or pg_stat_statements.`,
        code: `from sqlalchemy.orm import selectinload, joinedload
from sqlalchemy import select

# BAD — N+1 queries
async def get_orders_bad(db: AsyncSession):
    orders = (await db.execute(select(Order))).scalars().all()
    for order in orders:
        print(order.user.name)  # NEW QUERY per order!

# GOOD — 2 queries total (select in load)
async def get_orders_good(db: AsyncSession):
    stmt = (
        select(Order)
        .options(selectinload(Order.user))         # Loads users in 1 query
        .options(selectinload(Order.items))        # Loads items in 1 query
        .where(Order.status == "pending")
        .limit(100)
    )
    result = await db.execute(stmt)
    return result.scalars().all()

# ALSO GOOD — joined load for single items
async def get_order_with_user(db: AsyncSession, order_id: str):
    stmt = (
        select(Order)
        .options(joinedload(Order.user))  # JOIN — 1 query
        .where(Order.id == order_id)
    )
    return (await db.execute(stmt)).scalar_one_or_none()`
      },
      {
        title: "Security Checklist",
        tag: "SECURITY",
        content: `Most common FastAPI security mistakes:

1. **JWT without expiry** — always set \`exp\` claim, use short-lived access tokens (15min) + refresh tokens
2. **No input sanitization** — use Pydantic constraints, never raw SQL strings
3. **Verbose error responses** — never expose stack traces or DB errors to clients in production
4. **CORS misconfigured** — never use \`allow_origins=["*"]\` with \`allow_credentials=True\`
5. **Secrets in code/config files** — use environment variables + secret manager (Vault, AWS Secrets Manager)
6. **No rate limiting on auth endpoints** — trivial to brute-force`,
        code: `# Security setup
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
import secrets

# CORS — explicit origins only
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.ALLOWED_ORIGINS,  # From config
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

# Prevent host header injection
app.add_middleware(TrustedHostMiddleware,
                   allowed_hosts=["api.yourapp.com", "*.yourapp.com"])

# Generic error handler — hide internals
@app.exception_handler(Exception)
async def generic_exception_handler(request, exc):
    # Log the REAL error internally
    logger.error("unhandled_exception", exc_info=exc)
    # Return generic message externally
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error",
                 "request_id": request.state.request_id}
    )

# Secure token comparison (timing-safe)
def verify_api_key(provided: str, stored: str) -> bool:
    return secrets.compare_digest(provided, stored)`
      },
      {
        title: "Testing Microservices",
        tag: "TESTING",
        content: `Testing pyramid for microservices:

**Unit tests (70%)**: Test service/business logic in isolation. Mock all external dependencies.

**Integration tests (20%)**: Test with real DB (use testcontainers), mock external services with httpx mock.

**Contract tests (8%)**: Pact tests — verify service A's expectations match service B's actual API. Prevents integration surprises.

**E2E tests (2%)**: Full flows, run in CI against staging. Slow, keep minimal.`,
        code: `# conftest.py — async test setup
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from testcontainers.postgres import PostgresContainer

@pytest.fixture(scope="session")
def postgres_container():
    with PostgresContainer("postgres:16") as pg:
        yield pg

@pytest_asyncio.fixture
async def db_session(postgres_container):
    engine = create_async_engine(postgres_container.get_connection_url())
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSession(engine) as session:
        yield session
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)

@pytest_asyncio.fixture
async def client(db_session):
    app = create_app()
    app.dependency_overrides[get_db] = lambda: db_session
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://test"
    ) as ac:
        yield ac

# Clean test
async def test_create_order(client, db_session):
    response = await client.post("/v1/orders", json={
        "customer_id": "cust_123",
        "items": [{"sku": "PROD-1", "qty": 2}]
    })
    assert response.status_code == 201
    assert response.json()["status"] == "pending"`
      }
    ]
  }
];

export default function FastAPIGuide() {
  const [activeSection, setActiveSection] = useState("design");
  const [activeTopic, setActiveTopic] = useState(0);
  const [showCode, setShowCode] = useState({});

  const section = sections.find(s => s.id === activeSection);
  const topic = section?.topics[activeTopic];

  const toggleCode = (key) => {
    setShowCode(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const codeKey = `${activeSection}-${activeTopic}`;

  const tagColors = {
    "CRITICAL": "#F43F5E",
    "BEST PRACTICE": "#00FFB2",
    "CORE SKILL": "#A78BFA",
    "ARCHITECTURE": "#38BDF8",
    "PERFORMANCE": "#FB923C",
    "PERFORMANCE KILLER": "#F43F5E",
    "GOTCHA": "#FBBF24",
    "DEPLOYMENT": "#34D399",
    "PRODUCTION MUST": "#F43F5E",
    "MUST HAVE": "#00FFB2",
    "ADVANCED": "#A78BFA",
    "SECURITY": "#FB7185",
    "TESTING": "#60A5FA",
  };

  const renderContent = (text) => {
    const parts = text.split(/\*\*(.*?)\*\*/g);
    return parts.map((part, i) =>
      i % 2 === 1
        ? <strong key={i} style={{ color: section?.color, fontWeight: 700 }}>{part}</strong>
        : part
    );
  };

  return (
    <div style={{
      minHeight: "100vh",
      background: "#0A0A0F",
      color: "#E2E8F0",
      fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
      display: "flex",
      flexDirection: "column",
    }}>
      {/* Header */}
      <div style={{
        borderBottom: "1px solid #1E1E2E",
        padding: "24px 32px",
        background: "linear-gradient(90deg, #0A0A0F 0%, #0F0F1A 100%)",
        display: "flex",
        alignItems: "center",
        gap: 16,
      }}>
        <div style={{
          width: 44, height: 44,
          background: "linear-gradient(135deg, #00FFB2, #38BDF8)",
          borderRadius: 8,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 22,
          fontWeight: 900,
          color: "#0A0A0F",
        }}>⚡</div>
        <div>
          <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.03em", color: "#F8FAFC" }}>
            FastAPI × Microservices
          </div>
          <div style={{ fontSize: 12, color: "#64748B", letterSpacing: "0.08em", marginTop: 2 }}>
            PRODUCTION MASTERY GUIDE
          </div>
        </div>
        <div style={{ marginLeft: "auto", fontSize: 11, color: "#334155", letterSpacing: "0.05em" }}>
          {sections.reduce((a, s) => a + s.topics.length, 0)} TOPICS · 6 MODULES
        </div>
      </div>

      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>
        {/* Sidebar */}
        <div style={{
          width: 220,
          background: "#0D0D17",
          borderRight: "1px solid #1E1E2E",
          padding: "20px 0",
          flexShrink: 0,
        }}>
          {sections.map(s => (
            <button
              key={s.id}
              onClick={() => { setActiveSection(s.id); setActiveTopic(0); setShowCode({}); }}
              style={{
                width: "100%",
                background: activeSection === s.id
                  ? `linear-gradient(90deg, ${s.color}18 0%, transparent 100%)`
                  : "transparent",
                border: "none",
                borderLeft: activeSection === s.id ? `3px solid ${s.color}` : "3px solid transparent",
                color: activeSection === s.id ? s.color : "#475569",
                padding: "12px 20px",
                textAlign: "left",
                cursor: "pointer",
                fontSize: 12,
                fontWeight: activeSection === s.id ? 700 : 500,
                letterSpacing: "0.04em",
                display: "flex",
                alignItems: "center",
                gap: 10,
                transition: "all 0.15s",
              }}
            >
              <span style={{ fontSize: 16, opacity: activeSection === s.id ? 1 : 0.5 }}>{s.icon}</span>
              {s.label}
            </button>
          ))}

          {/* Module overview */}
          <div style={{ marginTop: 32, padding: "0 20px" }}>
            <div style={{ fontSize: 10, color: "#1E293B", letterSpacing: "0.1em", marginBottom: 12 }}>
              PROGRESS
            </div>
            {section?.topics.map((t, i) => (
              <div
                key={i}
                onClick={() => { setActiveTopic(i); setShowCode({}); }}
                style={{
                  padding: "8px 10px",
                  marginBottom: 4,
                  borderRadius: 4,
                  background: activeTopic === i ? `${section.color}15` : "transparent",
                  cursor: "pointer",
                  fontSize: 10,
                  color: activeTopic === i ? section.color : "#334155",
                  borderLeft: activeTopic === i ? `2px solid ${section.color}` : "2px solid transparent",
                  lineHeight: 1.4,
                  transition: "all 0.1s",
                }}
              >
                {t.title}
              </div>
            ))}
          </div>
        </div>

        {/* Main content */}
        <div style={{ flex: 1, overflow: "auto", padding: "32px 40px" }}>
          {topic && (
            <div style={{ maxWidth: 820 }}>
              {/* Topic header */}
              <div style={{ display: "flex", alignItems: "flex-start", gap: 16, marginBottom: 28 }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
                    <span style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.1em",
                      padding: "3px 10px",
                      borderRadius: 4,
                      background: `${tagColors[topic.tag] || "#475569"}22`,
                      color: tagColors[topic.tag] || "#94A3B8",
                      border: `1px solid ${tagColors[topic.tag] || "#475569"}44`,
                    }}>{topic.tag}</span>
                    <span style={{ fontSize: 11, color: "#334155" }}>
                      {section.label} · {activeTopic + 1}/{section.topics.length}
                    </span>
                  </div>
                  <h1 style={{
                    fontSize: 26,
                    fontWeight: 800,
                    color: "#F8FAFC",
                    margin: 0,
                    letterSpacing: "-0.03em",
                    lineHeight: 1.2,
                  }}>{topic.title}</h1>
                </div>
              </div>

              {/* Content */}
              <div style={{
                background: "#0F0F1A",
                border: "1px solid #1E1E2E",
                borderRadius: 10,
                padding: 28,
                marginBottom: 20,
                lineHeight: 1.8,
                fontSize: 14,
                color: "#94A3B8",
              }}>
                {topic.content.split("\n").map((line, i) => {
                  if (line.startsWith("**") && line.endsWith("**") && !line.slice(2, -2).includes("**")) {
                    return <div key={i} style={{ color: "#CBD5E1", fontWeight: 700, marginTop: 16, marginBottom: 4 }}>{line.slice(2, -2)}</div>;
                  }
                  if (line.startsWith("- ")) {
                    return (
                      <div key={i} style={{ display: "flex", gap: 10, marginBottom: 6, paddingLeft: 8 }}>
                        <span style={{ color: section.color, flexShrink: 0 }}>▸</span>
                        <span>{renderContent(line.slice(2))}</span>
                      </div>
                    );
                  }
                  if (line.trim() === "") return <div key={i} style={{ height: 8 }} />;
                  return <p key={i} style={{ margin: "0 0 8px 0" }}>{renderContent(line)}</p>;
                })}
              </div>

              {/* Code toggle */}
              {topic.code && (
                <div>
                  <button
                    onClick={() => toggleCode(codeKey)}
                    style={{
                      background: showCode[codeKey] ? `${section.color}20` : "#0F0F1A",
                      border: `1px solid ${showCode[codeKey] ? section.color + "60" : "#1E1E2E"}`,
                      color: showCode[codeKey] ? section.color : "#475569",
                      padding: "10px 20px",
                      borderRadius: 6,
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 700,
                      letterSpacing: "0.06em",
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: showCode[codeKey] ? 0 : 0,
                      width: "100%",
                      transition: "all 0.15s",
                    }}
                  >
                    <span>{showCode[codeKey] ? "▼" : "▶"}</span>
                    {showCode[codeKey] ? "HIDE CODE EXAMPLE" : "SHOW CODE EXAMPLE"}
                  </button>

                  {showCode[codeKey] && (
                    <div style={{
                      background: "#070710",
                      border: `1px solid ${section.color}30`,
                      borderTop: "none",
                      borderRadius: "0 0 8px 8px",
                      padding: 24,
                      overflow: "auto",
                    }}>
                      <pre style={{
                        margin: 0,
                        fontSize: 12,
                        lineHeight: 1.7,
                        color: "#CBD5E1",
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                      }}>
                        {topic.code.split("\n").map((line, i) => {
                          const isComment = line.trim().startsWith("#");
                          const isKeyword = /^(from|import|async|await|def|class|return|if|else|elif|for|with|try|except|raise|yield)\b/.test(line.trim());
                          return (
                            <span key={i} style={{
                              display: "block",
                              color: isComment ? "#334155"
                                : isKeyword ? "#A78BFA"
                                : undefined,
                            }}>{line}</span>
                          );
                        })}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {/* Navigation */}
              <div style={{ display: "flex", gap: 12, marginTop: 32 }}>
                {activeTopic > 0 && (
                  <button
                    onClick={() => { setActiveTopic(activeTopic - 1); setShowCode({}); }}
                    style={{
                      background: "#0F0F1A",
                      border: "1px solid #1E1E2E",
                      color: "#475569",
                      padding: "10px 20px",
                      borderRadius: 6,
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >← Previous</button>
                )}
                {activeTopic < section.topics.length - 1 && (
                  <button
                    onClick={() => { setActiveTopic(activeTopic + 1); setShowCode({}); }}
                    style={{
                      background: `linear-gradient(135deg, ${section.color}30, ${section.color}15)`,
                      border: `1px solid ${section.color}50`,
                      color: section.color,
                      padding: "10px 24px",
                      borderRadius: 6,
                      cursor: "pointer",
                      fontSize: 12,
                      fontWeight: 700,
                      letterSpacing: "0.04em",
                      marginLeft: "auto",
                    }}
                  >Next Topic →</button>
                )}
                {activeTopic === section.topics.length - 1 && (
                  (() => {
                    const nextSectionIdx = sections.findIndex(s => s.id === activeSection) + 1;
                    const nextSection = sections[nextSectionIdx];
                    return nextSection ? (
                      <button
                        onClick={() => { setActiveSection(nextSection.id); setActiveTopic(0); setShowCode({}); }}
                        style={{
                          background: `linear-gradient(135deg, ${nextSection.color}30, ${nextSection.color}15)`,
                          border: `1px solid ${nextSection.color}50`,
                          color: nextSection.color,
                          padding: "10px 24px",
                          borderRadius: 6,
                          cursor: "pointer",
                          fontSize: 12,
                          fontWeight: 700,
                          letterSpacing: "0.04em",
                          marginLeft: "auto",
                        }}
                      >Next Module: {nextSection.label} →</button>
                    ) : (
                      <div style={{
                        marginLeft: "auto",
                        fontSize: 12,
                        color: "#00FFB2",
                        padding: "10px 24px",
                        border: "1px solid #00FFB230",
                        borderRadius: 6,
                        background: "#00FFB210",
                      }}>✓ Guide Complete</div>
                    );
                  })()
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
