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

async def get_simon_data_stream(bed_id: str, manager: AnalysisManager, method: str | None, websocket: WebSocket, send_raw: bool = True):
    """
    Helper to connect to simon and stream data to the frontend at 100Hz.
    Splits the raw stream into separate ICP and ABP channels.
    """
    # Derived WS URL from EXTERNAL_API_URL (e.g. http://simon:8000 -> ws://simon:8000/pick-bed/{id})
    simon_ws_url = settings.EXTERNAL_API_URL.replace("http://", "ws://") + f"/pick-bed/{bed_id}"
    
    try:
        logger.info(f"Attempting to connect to upstream simulator at {simon_ws_url}")
        async with websockets.connect(simon_ws_url) as simon_ws:
            logger.info(f"Successfully connected to simulator for bed {bed_id}")
            
            icp_buffer = []
            abp_buffer = []

            async for message in simon_ws:
                data_point = json.loads(message)
                
                # Split signals
                icp_val = float(data_point.get("icp", 0.0))
                abp_val = float(data_point.get("art", 0.0)) # 'art' is used in simon for ABP
                
                icp_buffer.append(icp_val)
                abp_buffer.append(abp_val)

                # Process and send in 10-point chunks (every 0.1s at 100Hz)
                if len(icp_buffer) >= 10:
                    # Run analysis primarily on ICP
                    analysis_results = manager.process_chunk(icp_buffer, method=method)
                    
                    if send_raw:
                        payload = {
                            "bed_id": bed_id,
                            "icp_chunk": icp_buffer,
                            "abp_chunk": abp_buffer,
                            "analysis": analysis_results,
                            "frequency_hz": 100
                        }
                    else:
                        payload = {
                            "bed_id": bed_id,
                            "analysis": analysis_results
                        }
                    
                    await websocket.send_json(payload)
                    
                    # Clear buffers for the next chunk
                    icp_buffer = []
                    abp_buffer = []

    except (websockets.exceptions.ConnectionClosed, WebSocketDisconnect):
        logger.info(f"Connection closed for bed {bed_id}")
    except Exception as e:
        logger.error(f"Error in stream for bed {bed_id}: {e}")
        try:
            await websocket.send_json({"error": str(e)})
        except:
            pass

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
async def bed_analysis_endpoint(websocket: WebSocket, bed_id: str, method: str | None = None):
    """
    WebSocket endpoint that streams processed signal anomaly data + raw data to the frontend.
    """
    logger.info(f"Incoming Full WebSocket connection request for bed_id: {bed_id}")
    await websocket.accept()
    
    manager = AnalysisManager()
    if method is not None and method not in manager.analyzers:
        await websocket.send_json({"error": f"Method '{method}' not found."})
        await websocket.close()
        return
        
    await get_simon_data_stream(bed_id, manager, method, websocket, send_raw=True)

@router.websocket("/ws/bed-analysis-only/{bed_id}")
async def bed_analysis_only_endpoint(websocket: WebSocket, bed_id: str, method: str | None = None):
    """
    WebSocket endpoint that streams JUST the anomaly analysis results (no raw data).
    """
    logger.info(f"Incoming Lightweight WebSocket connection request for bed_id: {bed_id}")
    await websocket.accept()
    
    manager = AnalysisManager()
    if method is not None and method not in manager.analyzers:
        await websocket.send_json({"error": f"Method '{method}' not found."})
        await websocket.close()
        return
        
    await get_simon_data_stream(bed_id, manager, method, websocket, send_raw=False)
