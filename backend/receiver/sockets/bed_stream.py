import asyncio
import random
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from analysis.manager import AnalysisManager
import httpx
from core.config import settings
from core.logger import get_logger

router = APIRouter()
logger = get_logger("bed_stream_sockets")

@router.websocket("/ws/bed-analysis/{bed_id}")
async def bed_analysis_endpoint(websocket: WebSocket, bed_id: str, method: str | None = None):
    """
    WebSocket endpoint that streams processed signal anomaly data to the frontend.
    Simulates getting 10-point chunks at 100Hz from the /pick-bed endpoint.
    Optionally pass ?method=z_score_anomaly to only run a specific analyzer.
    """
    logger.info(f"Incoming Full WebSocket connection request for bed_id: {bed_id}")
    await websocket.accept()
    logger.debug(f"WebSocket connection accepted for bed_id: {bed_id}")
    
    # Initialize our modular analyzers for this specific WebSocket connection stream
    manager = AnalysisManager()

    # Validate that the requested method actually exists
    if method is not None and method not in manager.analyzers:
        logger.warning(f"Client requested invalid method '{method}' for bed {bed_id}.")
        await websocket.send_json({"error": f"Method '{method}' not found. Available methods: {list(manager.analyzers.keys())}"})
        await websocket.close()
        return
        
    try:
        # NOTE: For the hackathon, we'll demonstrate using simulated chunks of data.
        # If you were reading the raw stream directly from the other API in production,
        # you'd use httpx.AsyncClient().stream() inside this loop, gather 10 floats
        # from the HDF5 bytes, and then pass them to `manager.process_chunk()`.
        
        while True:
            # 1. Gather a chunk of 10 points (Representing 0.1s of data at 100Hz)
            # Simulating some normal sensor data noise:
            simulated_chunk = [random.gauss(0, 1) for _ in range(10)]
            
            # Occasionally inject a huge spike to demonstrate anomaly detection 
            # (only 3% chance per 0.1s frame)
            if random.random() < 0.03:
                simulated_chunk[-1] += 20.0
                
            # 2. Run the chunk through our modular analysis pipeline
            analysis_results = manager.process_chunk(simulated_chunk, method=method)
            
            # 3. Stream data and analysis back to client as JSON
            payload = {
                "bed_id": bed_id,
                "data_chunk": simulated_chunk,
                "analysis": analysis_results
            }
            await websocket.send_json(payload)
            
            # 4. Sleep roughly 0.1s to simulate 10 chunks/sec (100Hz)
            await asyncio.sleep(0.1)
            
    except WebSocketDisconnect:
        logger.info(f"Client disconnected from FULL analysis stream for bed {bed_id}")
    except Exception as e:
        logger.error(f"Error in FULL websocket stream for bed {bed_id}: {e}")

@router.websocket("/ws/bed-analysis-only/{bed_id}")
async def bed_analysis_only_endpoint(websocket: WebSocket, bed_id: str, method: str | None = None):
    """
    WebSocket endpoint that streams JUST the anomaly analysis results (no raw data).
    Useful for lightweight clients that only need to trigger alarms.
    """
    logger.info(f"Incoming Lightweight WebSocket connection request for bed_id: {bed_id}")
    await websocket.accept()
    logger.debug(f"Lightweight WebSocket connection accepted for bed_id: {bed_id}")
    
    manager = AnalysisManager()

    if method is not None and method not in manager.analyzers:
        logger.warning(f"Client requested invalid method '{method}' for lightweight bed {bed_id}.")
        await websocket.send_json({"error": f"Method '{method}' not found."})
        await websocket.close()
        return
        
    try:
        while True:
            # Simulate data gathering
            simulated_chunk = [random.gauss(0, 1) for _ in range(10)]
            if random.random() < 0.03:
                simulated_chunk[-1] += 20.0
                
            # Process analysis
            analysis_results = manager.process_chunk(simulated_chunk, method=method)
            
            # ONLY send the analysis results, keep payload tiny
            payload = {
                "bed_id": bed_id,
                "analysis": analysis_results
            }
            await websocket.send_json(payload)
            
            await asyncio.sleep(0.1)
            
    except WebSocketDisconnect:
        logger.info(f"Client disconnected from LIGHTWEIGHT analysis stream for bed {bed_id}")
    except Exception as e:
        logger.error(f"Error in LIGHTWEIGHT websocket stream for bed {bed_id}: {e}")
