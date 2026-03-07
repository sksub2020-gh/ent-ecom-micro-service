"""add notes column to orders

Revision ID: 002
Revises: 001
Create Date: 2026-01-02 00:00:00.000000

This migration demonstrates the core value of Alembic —
adding a column to a live table without touching existing data.
Notice down_revision points to '001', forming the chain:
  None ← 001 ← 002
"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '002'
down_revision: Union[str, None] = '001'  # ← chain link
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add nullable column — safe on live table, no table lock on Postgres
    op.add_column(
        'orders',
        sa.Column('notes', sa.String(), nullable=True),
        schema='orders'
    )


def downgrade() -> None:
    op.drop_column('orders', 'notes', schema='orders')
