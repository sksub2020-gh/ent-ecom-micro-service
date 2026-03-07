"""initial schema

Revision ID: 001
Revises: 
Create Date: 2026-01-01 00:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '001'
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS inventory")

    op.create_table(
        'items',
        sa.Column('id', sa.String(), nullable=False),
        sa.Column('sku', sa.String(), nullable=False),
        sa.Column('name', sa.String(), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('reserved', sa.Integer(), nullable=False, server_default='0'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('sku', name='uq_inventory_items_sku'),
        schema='inventory'
    )
    op.create_index(
        'ix_inventory_items_sku',
        'items', ['sku'],
        unique=True,
        schema='inventory'
    )


def downgrade() -> None:
    op.drop_index('ix_inventory_items_sku',
                  table_name='items', schema='inventory')
    op.drop_table('items', schema='inventory')
    op.execute("DROP SCHEMA IF EXISTS inventory")
