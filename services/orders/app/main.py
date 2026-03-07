import time
import uuid
import structlog
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from arq import create_pool
from arq.connections import RedisSettings

from .config import get_settings
from .database import init_db, close_db
from .routers import orders, health
from .services.inventory_client import InventoryClient

# ── Logging setup ────────────────────────────────────────────
structlog.configure(
    processors=[
        structlog.contextvars.merge_contextvars,
        structlog.processors.add_log_level,
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.dev.ConsoleRenderer() if get_settings().DEBUG
        else structlog.processors.JSONRenderer(),
    ],
)

log = structlog.get_logger()


# ── Lifespan ─────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    log.info("orders_service_starting")

    # Init DB (creates tables — use Alembic in prod)
    await init_db()

    # Shared HTTP client for inventory service
    app.state.inventory_client = InventoryClient(settings.INVENTORY_SERVICE_URL)

    # ARQ Redis pool for background jobs
    app.state.arq_redis = await create_pool(
        RedisSettings.from_dsn(settings.REDIS_URL)
    )

    log.info("orders_service_ready")
    yield

    # Shutdown — clean up all resources
    log.info("orders_service_stopping")
    await app.state.inventory_client.close()
    await app.state.arq_redis.close()
    await close_db()
    log.info("orders_service_stopped")


# ── App factory ──────────────────────────────────────────────
def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="Orders Service",
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/docs" if settings.DEBUG else None,
        redoc_url=None,
    )

    # CORS
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:3000"],  # frontend dev
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    # Request logging middleware
    @app.middleware("http")
    async def logging_middleware(request: Request, call_next):
        from structlog.contextvars import clear_contextvars, bind_contextvars
        clear_contextvars()
        request_id = request.headers.get("X-Request-Id", str(uuid.uuid4()))
        bind_contextvars(
            request_id=request_id,
            method=request.method,
            path=request.url.path,
            service="orders-service",
        )
        start = time.perf_counter()
        response: Response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        log.info("request_complete",
                 status=response.status_code,
                 duration_ms=duration_ms)
        response.headers["X-Request-Id"] = request_id
        return response

    # Generic error handler — never leak internals
    @app.exception_handler(Exception)
    async def unhandled_exception(request: Request, exc: Exception):
        log.error("unhandled_exception", exc_info=exc)
        return JSONResponse(
            status_code=500,
            content={"detail": "Internal server error"}
        )

    # Routers
    app.include_router(orders.router, prefix="/v1/orders")
    app.include_router(health.router, prefix="/health")

    return app


app = create_app()
