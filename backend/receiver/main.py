from fastapi import FastAPI
import uvicorn
from contextlib import asynccontextmanager

from core.logger import get_logger
from endpoints.health import router as health_router
from endpoints.beds import router as beds_router
from endpoints.analysis import router as analysis_router
from sockets.echo import router as websocket_router
from sockets.bed_stream import router as bed_stream_router

logger = get_logger("main")

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("DeepFlow Receiver Backend is starting up...")
    # Add any startup logic here (e.g. database connections)
    yield
    logger.info("DeepFlow Receiver Backend is shutting down...")
    # Add any shutdown logic here

from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(
    title="Receiver Backend",
    description="Receiver FastAPI backend with health checks",
    lifespan=lifespan
)

# Enable CORS for all origins, methods, and headers
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_router)
app.include_router(beds_router)
app.include_router(analysis_router)
app.include_router(websocket_router)
app.include_router(bed_stream_router)


if __name__ == "__main__":
    logger.info("Starting Uvicorn server...")
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        ws_ping_interval=30,
        ws_ping_timeout=90,
    )
