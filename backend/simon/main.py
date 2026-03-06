from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.responses import StreamingResponse
from pathlib import Path
import os
import asyncio
import json
import numpy as np
from loader import FolderExtractor

app = FastAPI()

DATA_DIR = Path("data/")
# Initialize the FolderExtractor once when the application starts
try:
    if not DATA_DIR.exists():
         DATA_DIR.mkdir(parents=True, exist_ok=True)
    folder_extractor = FolderExtractor(str(DATA_DIR))
except Exception as e:
    print(f"Error initializing FolderExtractor: {e}")
    folder_extractor = None

@app.get("/health")
def health_check():
    return {"status": "ok"}

@app.get("/list-beds")
def get_monitors():
    if folder_extractor:
        return folder_extractor.get_files()
    return []

@app.get("/pick-bed")
async def pick_bed_http(bed_id: str):
    """
    HTTP GET endpoint for binary streaming of HDF5 data.
    Used by the receiver's binary proxy.
    """
    if not folder_extractor:
        raise HTTPException(status_code=500, detail="Data extractor not initialized.")
    
    selected_extractor = None
    for extractor in folder_extractor._extractors:
        if extractor.hdf5_file_stem == bed_id:
            selected_extractor = extractor
            break
    
    if not selected_extractor:
        raise HTTPException(status_code=404, detail=f"Bed {bed_id} not found.")

    async def stream_generator():
        art_data = selected_extractor.get_raw_data("art")
        icp_data = selected_extractor.get_raw_data("icp")
        
        if art_data is None or icp_data is None:
            return

        min_len = min(len(art_data), len(icp_data))
        for i in range(min_len):
            # Send a small binary chunk (e.g. 2 floats = 8 bytes)
            # This matches the 'aiter_bytes' expectation in the receiver
            data = np.array([icp_data[i], art_data[i]], dtype=np.float32).tobytes()
            yield data
            await asyncio.sleep(0.01) # 100 Hz simulation

    return StreamingResponse(stream_generator(), media_type="application/octet-stream")

@app.websocket("/pick-bed/{id}")
async def websocket_monitor(websocket: WebSocket, id: str):
    await websocket.accept()

    try:
        if not folder_extractor:
            await websocket.send_json({"error": "Data extractor not initialized."})
            raise WebSocketDisconnect(code=1011)

        selected_extractor = None
        for extractor in folder_extractor._extractors:
            if extractor.hdf5_file_stem == id:
                selected_extractor = extractor
                break

        if not selected_extractor:
            await websocket.send_json({"error": f"Monitor with ID {id} not found."})
            raise WebSocketDisconnect(code=1008)

        art_data = selected_extractor.get_raw_data("art")
        icp_data = selected_extractor.get_raw_data("icp")

        if art_data is None or icp_data is None:
            await websocket.send_json({"error": "Data not available."})
            raise WebSocketDisconnect(code=1011)

        min_len = min(len(art_data), len(icp_data))
        for i in range(min_len):
            data_point = {"art": float(art_data[i]), "icp": float(icp_data[i])}
            await websocket.send_json(data_point)
            await asyncio.sleep(0.01)  # 100 Hz

    except WebSocketDisconnect:
        print(f"Client {id} disconnected.")
    except Exception as e:
        print(f"Error in websocket for {id}: {e}")
        try:
            await websocket.close()
        except:
            pass
