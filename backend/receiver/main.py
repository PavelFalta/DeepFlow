from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
import uvicorn
from contextlib import asynccontextmanager
from pathlib import Path
from starlette.staticfiles import StaticFiles

from core.logger import get_logger
from core.config import external_api_ws_base_url, settings
from endpoints.health import router as health_router
from endpoints.beds import router as beds_router
from endpoints.analysis import router as analysis_router
from sockets.echo import router as websocket_router
from sockets.bed_stream import router as bed_stream_router
from analysis.registry import ModelRegistry
from analysis.sessions import BedSessionManager
from analysis.import_jobs import ImportJobManager

logger = get_logger("main")

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("DeepFlow Receiver Backend is starting up...")
    # Load models once and create the session manager.
    registry = ModelRegistry(device=None)  # CPU-first
    registry.load_all()
    simon_ws = external_api_ws_base_url(settings.EXTERNAL_API_URL)
    app.state.model_registry = registry
    app.state.bed_session_manager = BedSessionManager(registry=registry, simon_base_ws_url=simon_ws)
    app.state.import_job_manager = ImportJobManager()
    logger.info(f"Receiver connected external simon WS base: {simon_ws}")
    yield
    logger.info("DeepFlow Receiver Backend is shutting down...")
    try:
        mgr: BedSessionManager | None = getattr(app.state, "bed_session_manager", None)
        if mgr is not None:
            await mgr.shutdown()
    except Exception as e:
        logger.error(f"Error while shutting down sessions: {e}")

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

# Serve the built frontend (Vite) from backend/dist when present.
DIST_DIR = Path(__file__).resolve().parents[1] / "dist"
ASSETS_DIR = DIST_DIR / "assets"

if DIST_DIR.is_dir():
    if ASSETS_DIR.is_dir():
        app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")

    @app.get("/", include_in_schema=False)
    async def _frontend_index() -> FileResponse | JSONResponse:
        index = DIST_DIR / "index.html"
        if index.is_file():
            return FileResponse(index)
        return JSONResponse({"detail": "Frontend not built (missing dist/index.html)."}, status_code=404)

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _frontend_spa_fallback(full_path: str, request: Request) -> FileResponse | JSONResponse:
        candidate = DIST_DIR / full_path if full_path else None
        if candidate is not None and candidate.is_file():
            return FileResponse(candidate)

        # If the request looks like it's for a file (has an extension), keep 404.
        if full_path and "." in Path(full_path).name:
            return JSONResponse({"detail": "Not found."}, status_code=404)

        # Only fall back to index.html for browser navigations.
        accept = request.headers.get("accept", "")
        if "text/html" not in accept:
            return JSONResponse({"detail": "Not found."}, status_code=404)

        index = DIST_DIR / "index.html"
        if index.is_file():
            return FileResponse(index)
        return JSONResponse({"detail": "Frontend not built (missing dist/index.html)."}, status_code=404)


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
