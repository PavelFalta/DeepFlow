import asyncio
import json
import time

import websockets
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from analysis.imputer import ImputeAnalyzer
from analysis.masker import MaskerAnalyzer
from core.config import settings
from core.logger import get_logger

router = APIRouter()
logger = get_logger("bed_stream_sockets")

FREQUENCY_HZ = 100
WINDOW_SECONDS = 10
WINDOW_SAMPLES = FREQUENCY_HZ * WINDOW_SECONDS
HEARTBEAT_EVERY_S = 1.0


async def stream_10s_windows(
    bed_id: str,
    websocket: WebSocket,
    *,
    send_raw: bool,
) -> None:
    """
    Simple baseline workflow:
    - buffer 10 seconds (1000 samples)
    - run BOTH pipelines (masker + imputer) on that full window
    - send the entire window to frontend (one message per 10s window)
    """
    simon_ws_url = settings.EXTERNAL_API_URL.replace("http://", "ws://") + f"/pick-bed/{bed_id}"

    # Hardcode models for determinism + simplicity.
    icp_masker = MaskerAnalyzer(window_size=WINDOW_SAMPLES, checkpoint_name="icp_temporal_mil_model.pt", signal_type="icp")
    abp_masker = MaskerAnalyzer(window_size=WINDOW_SAMPLES, checkpoint_name="abp_temporal_mil_model.pt", signal_type="abp")
    icp_imputer = ImputeAnalyzer(window_size=WINDOW_SAMPLES, checkpoint_name="ae_icp.pt", signal_type="icp")
    abp_imputer = ImputeAnalyzer(window_size=WINDOW_SAMPLES, checkpoint_name="ae_art.pt", signal_type="abp")

    if not (icp_masker.model_loaded and abp_masker.model_loaded and icp_imputer.model_loaded and abp_imputer.model_loaded):
        await websocket.send_json({"status": "error", "reason": "One or more models failed to load"})
        return

    try:
        logger.info(f"Connecting to simulator for baseline window mode: {simon_ws_url}")
        async with websockets.connect(
            simon_ws_url,
            ping_interval=20,
            ping_timeout=60,
            close_timeout=5,
            max_queue=256,
        ) as simon_ws:
            icp_buf: list[float] = []
            abp_buf: list[float] = []
            seq = 0
            window_idx = 0
            window_start_seq = 0

            last_hb = time.monotonic()

            async for message in simon_ws:
                data_point = json.loads(message)
                icp_buf.append(float(data_point.get("icp", 0.0)))
                abp_buf.append(float(data_point.get("art", 0.0)))
                seq += 1

                now = time.monotonic()
                if now - last_hb >= HEARTBEAT_EVERY_S:
                    last_hb = now
                    try:
                        await websocket.send_json(
                            {
                                "status": "buffering",
                                "bed_id": bed_id,
                                "frequency_hz": FREQUENCY_HZ,
                                "window_seconds": WINDOW_SECONDS,
                                "window_samples": WINDOW_SAMPLES,
                                "have": len(icp_buf),
                                "needed": WINDOW_SAMPLES,
                                "window_idx": window_idx,
                            }
                        )
                    except WebSocketDisconnect:
                        return

                if len(icp_buf) < WINDOW_SAMPLES:
                    continue

                # Run models on the full 10s window.
                icp_mask_res = icp_masker.process(icp_buf)
                abp_mask_res = abp_masker.process(abp_buf)
                icp_mask_probs = icp_mask_res.get("mask_probs")
                abp_mask_probs = abp_mask_res.get("mask_probs")

                icp_imputer.process(icp_buf)
                abp_imputer.process(abp_buf)
                icp_imp_res = icp_imputer.impute(icp_mask_probs) if icp_mask_probs is not None else {"status": "error", "reason": "no mask"}
                abp_imp_res = abp_imputer.impute(abp_mask_probs) if abp_mask_probs is not None else {"status": "error", "reason": "no mask"}

                payload: dict = {
                    "status": "window",
                    "bed_id": bed_id,
                    "frequency_hz": FREQUENCY_HZ,
                    "window_seconds": WINDOW_SECONDS,
                    "window_samples": WINDOW_SAMPLES,
                    "window_idx": window_idx,
                    "seq_start": window_start_seq,
                    "seq_end": seq - 1,
                    "server_time_s": time.time(),
                    "server_mono_s": time.perf_counter(),
                    "icp_mask_probs": icp_mask_probs.tolist() if hasattr(icp_mask_probs, "tolist") else icp_mask_probs,
                    "abp_mask_probs": abp_mask_probs.tolist() if hasattr(abp_mask_probs, "tolist") else abp_mask_probs,
                    "icp_completed_segment": icp_imp_res.get("completed_signal"),
                    "abp_completed_segment": abp_imp_res.get("completed_signal"),
                    "icp_imputer_status": icp_imp_res.get("status"),
                    "abp_imputer_status": abp_imp_res.get("status"),
                    # Keep legacy scalar fields so the current frontend can still show *something*
                    # without any changes, while also providing the full 10s arrays.
                    "icp": icp_buf[-1],
                    "abp": abp_buf[-1],
                    "icp_completed": (icp_imp_res.get("completed_signal") or [None])[-1],
                    "abp_completed": (abp_imp_res.get("completed_signal") or [None])[-1],
                }
                if send_raw:
                    payload.update({"icp_segment": icp_buf, "abp_segment": abp_buf})

                try:
                    await websocket.send_json(payload)
                except WebSocketDisconnect:
                    return

                # Reset for next 10s window.
                icp_buf = []
                abp_buf = []
                window_idx += 1
                window_start_seq = seq

    except (websockets.exceptions.ConnectionClosed, WebSocketDisconnect):
        logger.info(f"Window stream finished for bed {bed_id}")
    except Exception as e:
        logger.error(f"Window streaming error: {e}")

async def proxy_simon_data(bed_id: str, websocket: WebSocket):
    """
    Directly pipes data from Simon to the client without buffering or analysis.
    """
    simon_ws_url = settings.EXTERNAL_API_URL.replace("http://", "ws://") + f"/pick-bed/{bed_id}"
    try:
        logger.info(f"Proxy connecting to {simon_ws_url}")
        async with websockets.connect(
            simon_ws_url,
            ping_interval=20,
            ping_timeout=60,
            close_timeout=5,
            max_queue=256,
        ) as simon_ws:
            async for message in simon_ws:
                # Directly forward the raw message string (JSON from Simon)
                await websocket.send_text(message)
    except (websockets.exceptions.ConnectionClosed, WebSocketDisconnect):
        logger.info(f"Proxy connection closed for {bed_id}")
    except Exception as e:
        logger.error(f"Proxy error for {bed_id}: {e}")

@router.websocket("/ws/bed/{bed_id}")
async def bed_proxy_endpoint(websocket: WebSocket, bed_id: str):
    """
    Proxy endpoint for raw simulator data.
    URL: ws://localhost:8000/ws/bed/{bed_id}
    """
    await websocket.accept()
    await proxy_simon_data(bed_id, websocket)

@router.websocket("/ws/bed-analysis/{bed_id}")
async def bed_analysis_endpoint(
    websocket: WebSocket, 
    bed_id: str, 
    method: str | None = None,
    smooth: bool = False
):
    """
    Baseline WebSocket endpoint:
    - waits for 10 seconds of data
    - runs masker + imputer for ICP and ABP
    - sends the full window to frontend
    """
    logger.info(f"Incoming Full WebSocket connection request for bed_id: {bed_id} (baseline window mode)")
    await websocket.accept()
    _ = method
    _ = smooth
    await stream_10s_windows(bed_id, websocket, send_raw=True)

@router.websocket("/ws/bed-analysis-only/{bed_id}")
async def bed_analysis_only_endpoint(
    websocket: WebSocket, 
    bed_id: str, 
    method: str | None = None,
    smooth: bool = False
):
    """
    Same as `/ws/bed-analysis/{bed_id}` but without raw arrays.
    """
    logger.info(f"Incoming Lightweight WebSocket connection request for bed_id: {bed_id} (baseline window mode)")
    await websocket.accept()
    _ = method
    _ = smooth
    await stream_10s_windows(bed_id, websocket, send_raw=False)
