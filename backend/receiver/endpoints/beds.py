from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
import httpx
from core.config import settings
from core.logger import get_logger

router = APIRouter()
logger = get_logger("beds_router")


def _normalize_beds(payload):
    """
    Normalize external /list-beds payload into:
      [{ "id": str, "name_en": str, "name_cs": str }, ...]
    """
    if not isinstance(payload, list):
        return []

    out = []
    for i, item in enumerate(payload):
        bed_id = None
        name_en = None
        name_cs = None

        if isinstance(item, str):
            bed_id = item
        elif isinstance(item, dict):
            bed_id = item.get("id") or item.get("bed_id") or item.get("bed") or item.get("name")
            name_en = item.get("name_en") or item.get("en") or item.get("nameEN")
            name_cs = item.get("name_cs") or item.get("cs") or item.get("nameCS")

        if not bed_id:
            continue

        bed_id = str(bed_id)

        # For Simon server beds, use a friendly, translated display name.
        # (Receiver is currently a Simon proxy.)
        if not name_en:
            name_en = f"Virtual Patient n.{i+1}"
        if not name_cs:
            name_cs = f"Virtuální Lůžko n.{i+1}"

        out.append({"id": bed_id, "name_en": str(name_en), "name_cs": str(name_cs)})
    return out


@router.get("/list-beds", tags=["Beds"])
async def list_beds():
    """
    Proxy endpoint to list all available beds from the external API (simon).
    """
    logger.info("Attempting to fetch list of monitors from simon API...")
    async with httpx.AsyncClient() as client:
        try:
            # Simon API now uses /list-beds consistently
            response = await client.get(f"{settings.EXTERNAL_API_URL}/list-beds")
            response.raise_for_status()
            logger.info("Successfully fetched monitor list.")
            return _normalize_beds(response.json())
        except httpx.RequestError as e:
            logger.error(f"Network error connecting to simon API at /list-beds: {e}")
            raise HTTPException(status_code=502, detail=f"Error connecting to external API: {e}")
        except httpx.HTTPStatusError as e:
            logger.error(f"Simon API returned HTTP Status {e.response.status_code} at /list-beds")
            raise HTTPException(status_code=e.response.status_code, detail="External API returned an error")

@router.get("/pick-bed", tags=["Beds"])
async def pick_bed(bed_id: str):
    """
    Proxy endpoint to stream .hdf5 data from the external API for a specific bed at 100Hz.
    Expects `bed_id` as a query parameter.
    """
    logger.info(f"Incoming streaming request for bed_id: {bed_id}")
    
    async def stream_hdf5_data():
        logger.debug(f"Opening async httpx stream to {settings.EXTERNAL_API_URL}/pick-bed")
        async with httpx.AsyncClient() as client:
            try:
                # We use a stream request to stream the HDF5 bytes chunk by chunk 
                # as the external API produces them, without loading the whole file into RAM.
                async with client.stream(
                    "GET", 
                    f"{settings.EXTERNAL_API_URL}/pick-bed", 
                    params={"bed_id": bed_id}
                ) as response:
                    response.raise_for_status()
                    logger.info(f"Successfully connected to stream for bed {bed_id}. Pumping chunks...")
                    async for chunk in response.aiter_bytes():
                        yield chunk
                    logger.info(f"Finished streaming chunks for bed {bed_id}")
            except httpx.RequestError as e:
                # Can't comfortably raise HTTP exceptions once streaming has begun depending on connection state, 
                # but we will log or just end stream.
                logger.error(f"Stream interrupted or could not connect for bed {bed_id}: {e}")

    # Return as standard octet-stream/hdf5 depending on your consumer script
    return StreamingResponse(stream_hdf5_data(), media_type="application/x-hdf5")
