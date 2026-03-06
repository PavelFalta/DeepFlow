from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pathlib import Path
import os
import asyncio
import json
from loader import FolderExtractor # Assuming loader.py is in the same directory

app = FastAPI()

DATA_DIR = Path("data/")
# Initialize the FolderExtractor once when the application starts
try:
    folder_extractor = FolderExtractor(str(DATA_DIR))
except ValueError as e:
    print(f"Error initializing FolderExtractor: {e}")
    folder_extractor = None

@app.get("/health")
def health_check():
    return {}

@app.get("/monitors")
def get_monitors():
    if folder_extractor:
        return folder_extractor.get_files()
    return []

@app.websocket("/monitors/{id}")
async def websocket_monitor(websocket: WebSocket, id: str):
    await websocket.accept()

    try:
        if not folder_extractor:
            await websocket.send_json({"error": "Data extractor not initialized."})
            # Raise WebSocketDisconnect to signal the connection should close
            raise WebSocketDisconnect(
                code=1011, reason="Server error: Data extractor not initialized."
            )

        selected_extractor = None
        for extractor in folder_extractor._extractors:
            if extractor.hdf5_file_stem == id:
                selected_extractor = extractor
                break

        if not selected_extractor:
            await websocket.send_json({"error": f"Monitor with ID {id} not found."})
            # Raise WebSocketDisconnect to signal the connection should close
            raise WebSocketDisconnect(code=1008, reason=f"Monitor {id} not found.")

        art_data = selected_extractor.get_raw_data("art")
        icp_data = selected_extractor.get_raw_data("icp")

        if art_data is None or icp_data is None:
            await websocket.send_json(
                {"error": f"ABP or ICP data not available for monitor {id}."}
            )
            # Raise WebSocketDisconnect to signal the connection should close
            raise WebSocketDisconnect(
                code=1011, reason=f"Data not available for monitor {id}."
            )

        min_len = min(len(art_data), len(icp_data))
        for i in range(min_len):
            data_point = {"art": art_data[i].item(), "icp": icp_data[i].item()}
            await websocket.send_json(data_point)
            await asyncio.sleep(0.01)  # 100 Hz

    except WebSocketDisconnect:
        # This exception is raised by FastAPI when the client disconnects,
        # or explicitly by the server in error conditions above.
        # Starlette/FastAPI handles the actual closing of the websocket connection
        # when this exception occurs, so no explicit websocket.close() is needed here.
        print(f"Client {id} disconnected or server closed connection due to an error.")
    except Exception as e:
        print(f"Error in websocket for {id}: {e}")
        # For any other unexpected errors, try to send an error message and then close.
        # Wrap these in try-except to prevent new RuntimeErrors if the connection
        # is already in a bad state (e.g., half-closed).
        try:
            await websocket.send_json({"error": str(e)})
            await websocket.close()
        except RuntimeError as send_close_error:
            print(
                f"Failed to send error or close websocket for {id} after unexpected exception: {send_close_error}"
            )
