from __future__ import annotations

import asyncio
import os
import tempfile
from typing import Any, Dict

from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse, StreamingResponse

from analysis.import_jobs import ImportJobManager
from core.logger import get_logger


router = APIRouter()
logger = get_logger("endpoints.analysis")


def _get_mgr(request: Request) -> ImportJobManager:
    mgr = getattr(request.app.state, "import_job_manager", None)
    if mgr is None:
        raise HTTPException(status_code=500, detail="ImportJobManager not initialized")
    return mgr


def _sse_headers() -> Dict[str, str]:
    return {
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
    }


async def _save_upload_to_tmp(upload: UploadFile) -> str:
    suffix = ".hdf5"
    try:
        name = (upload.filename or "").lower()
        if name.endswith(".h5"):
            suffix = ".h5"
        elif name.endswith(".hdf5"):
            suffix = ".hdf5"
    except Exception:
        suffix = ".hdf5"

    fd, path = tempfile.mkstemp(prefix="deepflow_upload_", suffix=suffix)
    os.close(fd)

    # Copy from spooled tempfile to disk without loading everything into RAM.
    def _copy() -> None:
        upload.file.seek(0)
        with open(path, "wb") as out:
            while True:
                chunk = upload.file.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)

    try:
        await asyncio.to_thread(_copy)
    except Exception:
        try:
            os.remove(path)
        except Exception:
            pass
        raise
    return path


@router.post("/import-hdf5", tags=["Analysis"])
async def import_hdf5(request: Request, file: UploadFile) -> Dict[str, Any]:
    """
    Upload an HDF5 file for offline analysis (long-running).
    Returns a job id and URLs for SSE progress and final result.
    """
    mgr = _get_mgr(request)
    model_registry = getattr(request.app.state, "model_registry", None)
    if model_registry is None:
        raise HTTPException(status_code=500, detail="Model registry not initialized")

    tmp_path = await _save_upload_to_tmp(file)
    job = await mgr.create_job(tmp_path=tmp_path, filename=file.filename or "upload.hdf5")
    loop = asyncio.get_running_loop()
    mgr.start_processing(job=job, loop=loop, model_registry=model_registry, sample_rate_hz=100.0)

    return {
        "job_id": job.id,
        "events_url": f"/import-hdf5/{job.id}/events",
        "result_url": f"/import-hdf5/{job.id}/result",
    }


# Backward-compatible alias (old name)
@router.post("/analyze-file", tags=["Analysis"])
async def analyze_file_alias(request: Request, file: UploadFile) -> Dict[str, Any]:
    return await import_hdf5(request, file)


@router.get("/import-hdf5/{job_id}/events", tags=["Analysis"])
async def import_hdf5_events(request: Request, job_id: str):
    mgr = _get_mgr(request)
    job = await mgr.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")

    async def gen():
        # initial comment so clients connect immediately
        yield ": connected\n\n"
        while True:
            try:
                payload = await asyncio.wait_for(job.event_q.get(), timeout=15.0)
                yield payload
                if payload.startswith("event: eof"):
                    break
            except asyncio.TimeoutError:
                yield ": keepalive\n\n"

    return StreamingResponse(gen(), media_type="text/event-stream", headers=_sse_headers())


@router.get("/import-hdf5/{job_id}/result", tags=["Analysis"])
async def import_hdf5_result(request: Request, job_id: str):
    mgr = _get_mgr(request)
    job = await mgr.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Unknown job_id")

    if job.state in ("queued", "running"):
        return JSONResponse(
            status_code=202,
            content={
                "job_id": job.id,
                "state": job.state,
                "processed_windows": job.processed_windows,
                "total_windows": job.total_windows,
            },
        )
    if job.state == "error":
        raise HTTPException(status_code=500, detail=job.error or "Import job failed")
    if job.result is None:
        raise HTTPException(status_code=500, detail="Missing result payload")
    return JSONResponse(content=job.result, status_code=200)
