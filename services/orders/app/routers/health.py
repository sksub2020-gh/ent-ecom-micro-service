from fastapi import APIRouter, Request, HTTPException
from sqlalchemy import text
from ..dependencies import DBSession

router = APIRouter(tags=["health"])


@router.get("/live")
async def liveness():
    """Kubernetes liveness probe — is the process alive?"""
    return {"status": "alive"}


@router.get("/ready")
async def readiness(db: DBSession, request: Request):
    """Kubernetes readiness probe — can we serve traffic?"""
    checks = {}
    healthy = True

    # Check DB
    try:
        await db.execute(text("SELECT 1"))
        checks["database"] = "ok"
    except Exception as e:
        checks["database"] = f"error: {e}"
        healthy = False

    # Check Redis
    try:
        redis = request.app.state.arq_redis
        await redis.ping()
        checks["redis"] = "ok"
    except Exception as e:
        checks["redis"] = f"error: {e}"
        healthy = False

    if not healthy:
        raise HTTPException(status_code=503, detail=checks)

    return {"status": "ready", "checks": checks}
