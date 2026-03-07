from typing import Annotated, AsyncGenerator
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession
from .database import AsyncSessionFactory
from .config import Settings, get_settings
from .services.inventory_client import InventoryClient


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionFactory() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def get_inventory_client(request: Request) -> InventoryClient:
    return request.app.state.inventory_client


async def get_arq_redis(request: Request):
    return request.app.state.arq_redis


# ── Type aliases — use these in route signatures ─────────────
DBSession = Annotated[AsyncSession, Depends(get_db)]
AppSettings = Annotated[Settings, Depends(get_settings)]
InventoryDep = Annotated[InventoryClient, Depends(get_inventory_client)]
ArqRedisDep = Annotated[object, Depends(get_arq_redis)]
