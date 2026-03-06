from fastapi import APIRouter
from models.health import HealthResponse

router = APIRouter()

@router.get("/health", response_model=HealthResponse, tags=["Health"])
async def health_check():
    return {"status": "ok", "message": "Service is healthy"}
