from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from ..models.order import Order, OrderItem
from ..models.schemas import OrderCreate


class OrderRepository:
    """Pure DB access — no business logic here"""

    async def get_by_id(self, db: AsyncSession, order_id: str) -> Order | None:
        stmt = (
            select(Order)
            .options(selectinload(Order.items))   # avoids N+1
            .where(Order.id == order_id)
        )
        result = await db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_customer(
        self, db: AsyncSession, customer_id: str, limit: int = 20
    ) -> list[Order]:
        stmt = (
            select(Order)
            .options(selectinload(Order.items))
            .where(Order.customer_id == customer_id)
            .order_by(Order.created_at.desc())
            .limit(limit)
        )
        result = await db.execute(stmt)
        return list(result.scalars().all())

    async def create(self, db: AsyncSession, payload: OrderCreate) -> Order:
        total = sum(i.quantity * i.unit_price for i in payload.items)
        order = Order(
            customer_id=payload.customer_id,
            total_amount=total,
        )
        order.items = [
            OrderItem(
                sku=item.sku,
                quantity=item.quantity,
                unit_price=item.unit_price,
            )
            for item in payload.items
        ]
        db.add(order)
        await db.flush()  # get the ID without committing yet
        await db.refresh(order, ["items"])
        return order

    async def update_status(
        self, db: AsyncSession, order: Order, status: str
    ) -> Order:
        order.status = status
        await db.flush()
        return order


order_repo = OrderRepository()
