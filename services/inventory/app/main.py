from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from pydantic_settings import BaseSettings
from functools import lru_cache
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy import select
from .models.item import Base, InventoryItem


class Settings(BaseSettings):
    DATABASE_URL: str = "postgresql+asyncpg://ecom:ecom_dev@localhost/ecom"
    DEBUG: bool = False


@lru_cache
def get_settings():
    return Settings()


engine = create_async_engine(get_settings().DATABASE_URL, pool_pre_ping=True)
SessionFactory = async_sessionmaker(engine, expire_on_commit=False)


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    # Seed some test data
    async with SessionFactory() as db:
        existing = await db.execute(select(InventoryItem).limit(1))
        if not existing.scalar_one_or_none():
            db.add_all([
                InventoryItem(sku="PROD-1", name="Widget A", quantity=100),
                InventoryItem(sku="PROD-2", name="Widget B", quantity=50),
                InventoryItem(sku="PROD-3", name="Widget C", quantity=0),  # out of stock
            ])
            await db.commit()
    yield
    await engine.dispose()


app = FastAPI(title="Inventory Service", lifespan=lifespan,
              docs_url="/docs" if get_settings().DEBUG else None)


# ── Schemas ──────────────────────────────────────────────────
class ReserveItem(BaseModel):
    sku: str
    quantity: int

class ReserveRequest(BaseModel):
    items: list[ReserveItem]

class ItemResponse(BaseModel):
    model_config = {"from_attributes": True}
    sku: str
    name: str
    quantity: int
    available: int


# ── Routes ───────────────────────────────────────────────────
@app.post("/v1/inventory/reserve")
async def reserve_items(payload: ReserveRequest):
    """
    Reserve stock for an order.
    Uses a DB transaction to prevent overselling.
    """
    async with SessionFactory() as db:
        async with db.begin():
            for item_req in payload.items:
                result = await db.execute(
                    select(InventoryItem)
                    .where(InventoryItem.sku == item_req.sku)
                    .with_for_update()  # row-level lock prevents race conditions
                )
                item = result.scalar_one_or_none()

                if not item:
                    raise HTTPException(404, f"SKU {item_req.sku} not found")

                if item.available < item_req.quantity:
                    raise HTTPException(
                        409,
                        f"Insufficient stock for {item_req.sku}: "
                        f"need {item_req.quantity}, have {item.available}"
                    )

                item.reserved += item_req.quantity

    return {"reserved": True}


@app.get("/v1/inventory/{sku}", response_model=ItemResponse)
async def get_item(sku: str):
    async with SessionFactory() as db:
        result = await db.execute(
            select(InventoryItem).where(InventoryItem.sku == sku)
        )
        item = result.scalar_one_or_none()
        if not item:
            raise HTTPException(404, "Item not found")
        return item


@app.get("/health/live")
async def liveness():
    return {"status": "alive"}
