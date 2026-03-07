import structlog
from arq.connections import RedisSettings

log = structlog.get_logger()


# ── Tasks ────────────────────────────────────────────────────

async def send_order_confirmation(ctx, *, order_id: str, customer_id: str, total: float):
    """
    ARQ task — runs in the worker process, retried automatically on failure.
    ctx['redis'] is available for caching if needed.
    """
    log.info("sending_order_confirmation",
             order_id=order_id, customer_id=customer_id)

    # In real life: use aiosmtplib or an email API (SendGrid, Postmark)
    # For dev: mailpit catches all emails at localhost:8025
    import aiosmtplib
    from email.message import EmailMessage
    import os

    msg = EmailMessage()
    msg["From"] = "orders@ecom.dev"
    msg["To"] = f"{customer_id}@example.com"
    msg["Subject"] = f"Order Confirmed #{order_id[:8]}"
    msg.set_content(
        f"Hi {customer_id},\n\n"
        f"Your order #{order_id[:8]} for ${total:.2f} has been confirmed!\n\n"
        f"Thanks for shopping with us."
    )

    await aiosmtplib.send(
        msg,
        hostname=os.getenv("SMTP_HOST", "mailpit"),
        port=int(os.getenv("SMTP_PORT", "1025")),
        start_tls=False,
    )

    log.info("order_confirmation_sent", order_id=order_id)
    return {"sent": True}


# ── Worker config ────────────────────────────────────────────

class WorkerSettings:
    functions = [send_order_confirmation]
    redis_settings = RedisSettings.from_dsn("redis://redis:6379")
    max_jobs = 20
    job_timeout = 60        # seconds before job is considered failed
    keep_result = 3600      # keep result in Redis for 1hr
    retry_jobs = True
    max_tries = 3           # retry up to 3 times
