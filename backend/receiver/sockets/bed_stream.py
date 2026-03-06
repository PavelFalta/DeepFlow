from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import numpy as np
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from core.logger import get_logger
from analysis.preprocess import WINDOW_LEN
from analysis.sessions import BedSessionManager, CompletedWindow


router = APIRouter()
logger = get_logger("sockets.bed_stream")


def _get_manager(websocket: WebSocket) -> BedSessionManager:
    app = websocket.scope.get("app")
    if app is None or not hasattr(app, "state"):
        raise RuntimeError("App state not available on websocket scope")
    mgr = getattr(app.state, "bed_session_manager", None)
    if mgr is None:
        raise RuntimeError("BedSessionManager not initialized (startup failed?)")
    return mgr


def _pack_chunk(
    *,
    w: CompletedWindow,
    start: int,
    n: int,
) -> bytes:
    """
    Pack n samples starting at start, each sample:
    [raw_art, raw_icp, completed_art, completed_icp] as little-endian float32.
    """
    end = start + n
    mat = np.empty((n, 4), dtype="<f4")
    mat[:, 0] = w.raw_art[start:end]
    mat[:, 1] = w.raw_icp[start:end]
    mat[:, 2] = w.completed_art[start:end]
    mat[:, 3] = w.completed_icp[start:end]
    return mat.tobytes(order="C")


@router.websocket("/ws/bed/{bed_id}")
async def bed_stream_endpoint(websocket: WebSocket, bed_id: str):
    """
    Frontend-facing binary stream. Protocol:
    - First frame: JSON metadata (text)
    - Subsequent frames: binary float32le packed samples.
    """
    mgr = _get_manager(websocket)
    await websocket.accept()

    # Query param chunk_size controls packing & send cadence.
    qp = websocket.query_params
    try:
        chunk_size = int(qp.get("chunk_size", "10"))
    except Exception:
        chunk_size = 10
    chunk_size = int(max(1, min(100, chunk_size)))

    meta = {
        "status": "ok",
        "bed_id": str(bed_id),
        "sample_rate_hz": 100,
        "window_len": WINDOW_LEN,
        "chunk_size": chunk_size,
        "dtype": "f32le",
        "order": ["raw_art", "raw_icp", "completed_art", "completed_icp"],
        "protocol_version": 1,
    }
    await websocket.send_text(json.dumps(meta))

    sess = await mgr.get_or_create(bed_id)
    sid, q = sess.subscribe()

    try:
        # Replay each 10s window in real time (100Hz), chunked.
        sample_period = 1.0 / 100.0
        while True:
            w = await q.get()
            next_t = time.perf_counter()
            for start in range(0, WINDOW_LEN, chunk_size):
                n = min(chunk_size, WINDOW_LEN - start)
                payload = _pack_chunk(w=w, start=start, n=n)
                await websocket.send_bytes(payload)

                next_t += n * sample_period
                now = time.perf_counter()
                if next_t > now:
                    await asyncio.sleep(next_t - now)
    except WebSocketDisconnect:
        pass
    except asyncio.CancelledError:
        raise
    except Exception as e:
        logger.error(f"bed stream error bed_id={bed_id}: {e}")
    finally:
        sess.unsubscribe(sid)
        await mgr.release_if_unused(bed_id)
