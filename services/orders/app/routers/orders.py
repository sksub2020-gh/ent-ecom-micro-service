from fastapi import APIRouter
from ..models.schemas import OrderCreate, OrderResponse
from ..services.order_service import order_service
from ..dependencies import DBSession, InventoryDep, ArqRedisDep

router = APIRouter(tags=["orders"])


@router.post("", response_model=OrderResponse, status_code=201)
async def create_order(
    payload: OrderCreate,
    db: DBSession,
    inventory: InventoryDep,
    arq_redis: ArqRedisDep,
):
    """Create a new order. Reserves inventory and queues confirmation email."""
    return await order_service.create_order(db, payload, inventory, arq_redis)


@router.get("/{order_id}", response_model=OrderResponse)
async def get_order(order_id: str, db: DBSession):
    """Get a single order by ID."""
    return await order_service.get_order(db, order_id)


@router.get("/customer/{customer_id}", response_model=list[OrderResponse])
async def get_customer_orders(customer_id: str, db: DBSession):
    """Get all orders for a customer."""
    return await order_service.get_customer_orders(db, customer_id)
