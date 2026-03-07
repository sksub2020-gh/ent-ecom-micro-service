from datetime import datetime
from pydantic import BaseModel, field_validator
from typing import Annotated
from pydantic import StringConstraints
from ..models.order import OrderStatus


# ── Request schemas ──────────────────────────────────────────

class OrderItemCreate(BaseModel):
    sku: Annotated[str, StringConstraints(min_length=1, max_length=50)]
    quantity: int
    unit_price: float

    @field_validator("quantity")
    @classmethod
    def quantity_positive(cls, v):
        if v <= 0:
            raise ValueError("Quantity must be positive")
        return v

    @field_validator("unit_price")
    @classmethod
    def price_positive(cls, v):
        if v <= 0:
            raise ValueError("Price must be positive")
        return v


class OrderCreate(BaseModel):
    customer_id: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    items: list[OrderItemCreate]

    @field_validator("items")
    @classmethod
    def items_not_empty(cls, v):
        if not v:
            raise ValueError("Order must have at least one item")
        return v


# ── Response schemas ─────────────────────────────────────────

class OrderItemResponse(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    sku: str
    quantity: int
    unit_price: float


class OrderResponse(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    customer_id: str
    status: OrderStatus
    total_amount: float
    created_at: datetime
    items: list[OrderItemResponse]
