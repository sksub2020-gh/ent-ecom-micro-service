import structlog
from sqlalchemy.ext.asyncio import AsyncSession
from ..models.schemas import OrderCreate, OrderResponse
from ..models.order import OrderStatus
from ..repositories.order_repository import order_repo
from .inventory_client import InventoryClient
from fastapi import HTTPException

log = structlog.get_logger()


class OrderService:
    """
    Business logic layer.
    Knows about rules, orchestration, and external calls.
    Does NOT know about HTTP requests or SQL syntax.
    """

    async def create_order(
        self,
        db: AsyncSession,
        payload: OrderCreate,
        inventory: InventoryClient,
        arq_redis,
    ) -> OrderResponse:

        log.info("order_create_started", customer_id=payload.customer_id)

        # 1. Reserve inventory (sync call — we need confirmation)
        items_to_reserve = [
            {"sku": item.sku, "quantity": item.quantity}
            for item in payload.items
        ]
        try:
            reserved = await inventory.reserve_items(items_to_reserve)
        except Exception as e:
            log.error("inventory_reservation_failed", error=str(e))
            raise HTTPException(
                status_code=503,
                detail="Inventory service unavailable. Please try again."
            )

        if not reserved:
            raise HTTPException(
                status_code=409,
                detail="One or more items are out of stock"
            )

        # 2. Create order in DB
        order = await order_repo.create(db, payload)
        log.info("order_created", order_id=order.id, total=order.total_amount)

        # 3. Enqueue notification — async, non-blocking
        # If this fails, order is still created (eventual consistency)
        try:
            await arq_redis.enqueue_job(
                "send_order_confirmation",
                order_id=order.id,
                customer_id=order.customer_id,
                total=order.total_amount,
            )
        except Exception as e:
            # Don't fail the order if notification queue is down
            log.warning("notification_enqueue_failed",
                        order_id=order.id, error=str(e))

        return OrderResponse.model_validate(order)

    async def get_order(
        self, db: AsyncSession, order_id: str
    ) -> OrderResponse:
        order = await order_repo.get_by_id(db, order_id)
        if not order:
            raise HTTPException(status_code=404, detail="Order not found")
        return OrderResponse.model_validate(order)

    async def get_customer_orders(
        self, db: AsyncSession, customer_id: str
    ) -> list[OrderResponse]:
        orders = await order_repo.get_by_customer(db, customer_id)
        return [OrderResponse.model_validate(o) for o in orders]


order_service = OrderService()
