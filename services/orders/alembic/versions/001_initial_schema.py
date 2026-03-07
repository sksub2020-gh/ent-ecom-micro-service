"""initial schema

Revision ID: 001
Revises: 
Create Date: 2026-01-01 00:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic
revision: str = '001'
down_revision: Union[str, None] = None  # None = this is the first migration
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Create schema first — must exist before tables
    op.execute("CREATE SCHEMA IF NOT EXISTS orders")

    # Create enum type
    op.execute("""
        DO $$ BEGIN
            CREATE TYPE orders.orderstatus AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED');
        EXCEPTION
            WHEN duplicate_object THEN null;  -- ignore if already exists
        END $$
    """)

    # Create orders table
    op.create_table(
        'orders',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('customer_id', sa.String(), nullable=False),
        sa.Column('status',
                  sa.Enum('PENDING', 'CONFIRMED', 'CANCELLED',
                          name='orderstatus', schema='orders'),
                  nullable=False),
        sa.Column('total_amount', sa.Float(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        schema='orders'
    )
    op.create_index(
        'ix_orders_orders_customer_id',
        'orders', ['customer_id'],
        schema='orders'
    )

    # Create order_items table
    op.create_table(
        'order_items',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('order_id', sa.String(), nullable=False),
        sa.Column('sku', sa.String(), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price', sa.Float(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.ForeignKeyConstraint(
            ['order_id'], ['orders.orders.id'],
        ),
        schema='orders'
    )
    op.create_index(
        'ix_orders_order_items_order_id',
        'order_items', ['order_id'],
        schema='orders'
    )


def downgrade() -> None:
    # Reverse order — drop dependent tables first
    op.drop_index('ix_orders_order_items_order_id',
                  table_name='order_items', schema='orders')
    op.drop_table('order_items', schema='orders')

    op.drop_index('ix_orders_orders_customer_id',
                  table_name='orders', schema='orders')
    op.drop_table('orders', schema='orders')

    op.execute("DROP TYPE IF EXISTS orders.orderstatus")
    op.execute("DROP SCHEMA IF EXISTS orders")
