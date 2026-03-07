import httpx
import pybreaker
import structlog
from tenacity import retry, stop_after_attempt, wait_exponential

log = structlog.get_logger()

# Circuit breaker: opens after 5 failures, retries after 30s
_breaker = pybreaker.CircuitBreaker(fail_max=5, reset_timeout=30)


class InventoryClient:
    def __init__(self, base_url: str):
        self._client = httpx.AsyncClient(
            base_url=base_url,
            timeout=httpx.Timeout(connect=2.0, read=5.0, write=2.0, pool=2.0),
            headers={"X-Internal-Service": "orders"},
        )

    @_breaker
    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=0.5, max=4),
        reraise=True,
    )
    async def reserve_items(self, items: list[dict]) -> bool:
        """
        Ask inventory to reserve stock for an order.
        Returns True if reservation succeeded.
        Raises on failure — caller should handle.
        """
        try:
            response = await self._client.post(
                "/v1/inventory/reserve", json={"items": items}
            )
            response.raise_for_status()
            return response.json().get("reserved", False)
        except httpx.HTTPStatusError as e:
            log.warning("inventory_reserve_failed",
                        status=e.response.status_code,
                        detail=e.response.text)
            raise
        except httpx.RequestError as e:
            log.error("inventory_unreachable", error=str(e))
            raise

    async def close(self):
        await self._client.aclose()
