from fastapi import FastAPI
import uvicorn

from endpoints.health import router as health_router
from sockets.echo import router as websocket_router

app = FastAPI(title="Basic Backend", description="Basic FastAPI backend with health checks")

app.include_router(health_router)
app.include_router(websocket_router)

if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
