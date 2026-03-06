"""
HTTP analysis endpoints (INTENTIONALLY CLEARED).

This module previously implemented file upload + offline analysis.
It has been replaced with stubs and explanatory comments while a new
implementation is developed elsewhere.
"""

from fastapi import APIRouter, HTTPException

router = APIRouter()


@router.post("/analyze-file", tags=["Analysis"])
async def analyze_hdf5_file():
    raise HTTPException(status_code=501, detail="File analysis endpoint disabled (module cleared).")
