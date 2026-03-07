from fastapi import FastAPI

app = FastAPI(title="Notifications Service")

@app.get("/health/live")
async def liveness():
    return {"status": "alive"}

@app.get("/health/ready")
async def readiness():
    # Could check SMTP connectivity here
    return {"status": "ready"}
