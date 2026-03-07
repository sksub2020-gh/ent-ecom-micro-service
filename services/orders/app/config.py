from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # App
    DEBUG: bool = False
    SECRET_KEY: str = "change-me"
    SERVICE_NAME: str = "orders-service"

    # Database
    DATABASE_URL: str = "postgresql+asyncpg://ecom:ecom_dev@localhost/ecom"
    DB_POOL_SIZE: int = 20
    DB_MAX_OVERFLOW: int = 10

    # Redis
    REDIS_URL: str = "redis://localhost:6379"

    # Downstream services
    INVENTORY_SERVICE_URL: str = "http://localhost:8002"
    NOTIFICATIONS_SERVICE_URL: str = "http://localhost:8003"


@lru_cache
def get_settings() -> Settings:
    return Settings()
