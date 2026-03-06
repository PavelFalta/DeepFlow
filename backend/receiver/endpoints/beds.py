from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
import httpx
from core.config import settings

router = APIRouter()

@router.get("/list-beds", tags=["Beds"])
async def list_beds():
    """
    Proxy endpoint to list all available beds from the external API.
    Does not require any parameters.
    """
    async with httpx.AsyncClient() as client:
        try:
            # Modify the path if the external API has a different endpoint name for list-beds
            response = await client.get(f"{settings.EXTERNAL_API_URL}/list-beds")
            response.raise_for_status()
            return response.json()
        except httpx.RequestError as e:
            raise HTTPException(status_code=502, detail=f"Error connecting to external API: {e}")
        except httpx.HTTPStatusError as e:
            raise HTTPException(status_code=e.response.status_code, detail="External API returned an error")

@router.get("/pick-bed", tags=["Beds"])
async def pick_bed(bed_id: str):
    """
    Proxy endpoint to stream .hdf5 data from the external API for a specific bed at 100Hz.
    Expects `bed_id` as a query parameter.
    """
    async def stream_hdf5_data():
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
                    async for chunk in response.aiter_bytes():
                        yield chunk
            except httpx.RequestError as e:
                # Can't comfortably raise HTTP exceptions once streaming has begun depending on connection state, 
                # but we will log or just end stream.
                print(f"Stream interrupted or could not connect: {e}")

    # Return as standard octet-stream/hdf5 depending on your consumer script
    return StreamingResponse(stream_hdf5_data(), media_type="application/x-hdf5")
