"""
Alembic environment file for the Orders service.

Two modes:
  - offline: generates SQL without connecting to DB (useful for review)
  - online:  connects to DB and runs migrations directly

We use async SQLAlchemy, so we need AsyncEngine + run_sync.
"""
import asyncio
import os
import sys
from logging.config import fileConfig

from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from alembic import context

# ── Make app importable from alembic CLI ────────────────────
# alembic runs from services/orders/ so we add it to sys.path
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

# ── Import your models so Alembic can see them ───────────────
# This is critical — if you don't import the models,
# autogenerate won't know they exist and will generate empty migrations
from app.models.order import Base  # noqa: F401 — import triggers model registration

# ── Alembic config ───────────────────────────────────────────
config = context.config

# Set up logging from alembic.ini
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# This is what alembic compares against your DB to generate migrations
target_metadata = Base.metadata

# Override DB URL from environment variable
# Never hardcode credentials — alembic.ini has no URL, we set it here
database_url = os.environ.get(
    "DATABASE_URL",
    "postgresql+asyncpg://ecom:ecom_dev@localhost:5432/ecom"
)
config.set_main_option("sqlalchemy.url", database_url)


# ── Offline mode ─────────────────────────────────────────────
def run_migrations_offline() -> None:
    """
    Run migrations without a DB connection.
    Outputs raw SQL — useful for reviewing what will run
    or for DBAs who apply migrations manually.
    
    Usage: alembic upgrade head --sql
    """
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        # Include schema name in migrations
        include_schemas=True,
        # Version table per service — prevents conflicts in shared DB
        version_table="alembic_version",
        version_table_schema="orders",
    )
    with context.begin_transaction():
        context.run_migrations()


# ── Online mode ──────────────────────────────────────────────
def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        include_schemas=True,
        # Each service stores its version in its own schema
        # so orders and inventory don't conflict
        version_table="alembic_version",
        version_table_schema="orders",
        # Tell autogenerate to only look at the 'orders' schema
        # Without this it would try to manage ALL tables in the DB
        include_name=lambda name, type_, parent_names: (
            True if type_ == "schema" and name == "orders"
            else True if type_ != "schema"
            else False
        ),
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Async engine required for asyncpg driver"""
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,  # No pooling for migrations — run and exit
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    asyncio.run(run_async_migrations())


# ── Entry point ──────────────────────────────────────────────
if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
