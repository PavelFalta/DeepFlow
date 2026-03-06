from fastapi import FastAPI
import uvicorn

from endpoints.health import router as health_router
from endpoints.beds import router as beds_router
from sockets.echo import router as websocket_router

app = FastAPI(title="DeepFlow Backend", description="DeepFlow Backend")

app.include_router(health_router)
app.include_router(beds_router)
app.include_router(websocket_router)


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
