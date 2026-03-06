import asyncio
import random
import json
import websockets
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from analysis.manager import AnalysisManager
from core.config import settings
from core.logger import get_logger

router = APIRouter()
logger = get_logger("bed_stream_sockets")

async def get_simon_data_stream(
    bed_id: str, 
    manager: AnalysisManager, 
    method: str | None, 
    websocket: WebSocket, 
    send_raw: bool = True,
    smooth: bool = True
):
    """
    Fast-Prime Streaming: 
    1. Slurp first 1000 points instantly from Simon.
    2. Start 100Hz broadcast immediately with results.
    """
    simon_ws_url = settings.EXTERNAL_API_URL.replace("http://", "ws://") + f"/pick-bed/{bed_id}"
    
    try:
        logger.info(f"Connecting to simulator for fast-prime: {simon_ws_url}")
        async with websockets.connect(simon_ws_url) as simon_ws:
            
            # 1. PRIMING PHASE: Get first 10s of data 'immediately'
            logger.info("Priming 10s analysis window...")
            prime_count = 0
            while prime_count < 1000:
                msg = await simon_ws.recv()
                data_point = json.loads(msg)
                
                icp_p = float(data_point.get("icp", 0.0))
                abp_p = float(data_point.get("art", 0.0))
                
                # Prime the manager with both signals
                manager.process_chunk({"icp": [icp_p], "abp": [abp_p]}, method=method)
                prime_count += 1
            
            logger.info(f"Priming complete for {bed_id}. Starting immediate broadast.")
            
            # 2. RUNNING PHASE: 100Hz smooth delivery
            async for message in simon_ws:
                data_point = json.loads(message)
                icp_val = float(data_point.get("icp", 0.0))
                abp_val = float(data_point.get("art", 0.0))
                
                # 2. DATA NORMALIZATION & MODEL ROUTING
                signals_map = {"icp": [icp_val], "abp": [abp_val]}
                analysis_results = manager.process_chunk(signals_map, method=method)
                
                # Extract completed values if they exist in the analysis results
                # Usually named 'impute_ae_icp' and 'impute_ae_art'
                icp_completed = icp_val
                abp_completed = abp_val
                
                for key, res in analysis_results.items():
                    if key.startswith("impute_") and res.get("status") == "success":
                        val = res.get("completed_value")
                        if "icp" in key:
                            icp_completed = val
                        elif "art" in key or "abp" in key:
                            abp_completed = val
                
                payload = {
                    "bed_id": bed_id,
                    "icp": icp_val,
                    "icp_completed": icp_completed,
                    "abp": abp_val,
                    "abp_completed": abp_completed,
                    "analysis": analysis_results,
                    "frequency_hz": 100
                }
                
                await websocket.send_json(payload)
                
                # Keep the 100Hz cadence
                await asyncio.sleep(0.01)

    except (websockets.exceptions.ConnectionClosed, WebSocketDisconnect):
        logger.info(f"Stream finished for bed {bed_id}")
    except Exception as e:
        logger.error(f"Streaming error: {e}")

async def proxy_simon_data(bed_id: str, websocket: WebSocket):
    """
    Directly pipes data from Simon to the client without buffering or analysis.
    """
    simon_ws_url = settings.EXTERNAL_API_URL.replace("http://", "ws://") + f"/pick-bed/{bed_id}"
    try:
        logger.info(f"Proxy connecting to {simon_ws_url}")
        async with websockets.connect(simon_ws_url) as simon_ws:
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
    WebSocket endpoint that streams processed signal anomaly data + raw data to the frontend.
    Query parameter 'smooth=true' enables point-by-point 100Hz streaming.
    """
    logger.info(f"Incoming Full WebSocket connection request for bed_id: {bed_id} (smooth={smooth})")
    await websocket.accept()
    
    manager = AnalysisManager()
    if method is not None and method not in manager.analyzers:
        await websocket.send_json({"error": f"Method '{method}' not found."})
        await websocket.close()
        return
        
    await get_simon_data_stream(bed_id, manager, method, websocket, send_raw=True, smooth=smooth)

@router.websocket("/ws/bed-analysis-only/{bed_id}")
async def bed_analysis_only_endpoint(
    websocket: WebSocket, 
    bed_id: str, 
    method: str | None = None,
    smooth: bool = False
):
    """
    WebSocket endpoint that streams JUST the anomaly analysis results (no raw data).
    Query parameter 'smooth=true' enables point-by-point 100Hz streaming.
    """
    logger.info(f"Incoming Lightweight WebSocket connection request for bed_id: {bed_id} (smooth={smooth})")
    await websocket.accept()
    
    manager = AnalysisManager()
    if method is not None and method not in manager.analyzers:
        await websocket.send_json({"error": f"Method '{method}' not found."})
        await websocket.close()
        return
        
    await get_simon_data_stream(bed_id, manager, method, websocket, send_raw=False, smooth=smooth)
