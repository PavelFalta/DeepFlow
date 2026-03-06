from fastapi import APIRouter, File, UploadFile, HTTPException, Query
from typing import List, Dict, Any
import shutil
import os
from pathlib import Path
from analysis.hdf5_loader import HDF5SignalExtractor
from analysis.manager import AnalysisManager
from core.logger import get_logger

router = APIRouter()
logger = get_logger("file_analysis")

TEMP_UPLOAD_DIR = Path("/tmp/deepflow_uploads")
TEMP_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

@router.post("/analyze-file", tags=["Analysis"])
async def analyze_hdf5_file(
    file: UploadFile = File(...),
    method: str | None = Query(None, description="Specific analyzer to use (e.g., z_score_anomaly, masker_model)")
):
    """
    Upload an .hdf5 file, analyze its signals, and return detection results.
    """
    if not file.filename.endswith(".hdf5"):
        raise HTTPException(status_code=400, detail="Only .hdf5 files are supported.")

    file_path = TEMP_UPLOAD_DIR / file.filename
    try:
        # Save the uploaded file
        with file_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        # Extract signals
        extractor = HDF5SignalExtractor(str(file_path))
        icp_data = extractor.get_signal_data("icp")
        
        if icp_data is None:
            # Try 'waves' or other common names if 'icp' is not direct
            available = extractor.get_available_signals()
            raise HTTPException(
                status_code=404, 
                detail=f"No 'icp' signal found in HDF5. Available signals: {available}"
            )

        # Process the signal in chunks
        # We use a window size that matches the model's expectations (e.g. 1000 for masker)
        manager = AnalysisManager()
        
        # Decide chunk size based on method or default
        chunk_size = 1000 if method == "masker_model" else 100
        
        results = []
        num_samples = len(icp_data)
        
        for i in range(0, num_samples, chunk_size):
            chunk = icp_data[i : i + chunk_size].tolist()
            # If the last chunk is too small, skip or pad (here we skip to avoid model errors)
            if len(chunk) < chunk_size:
                continue
                
            chunk_analysis = manager.process_chunk(chunk, method=method)
            
            # Check if any analyzer found an anomaly in this chunk
            is_anomaly = any(res.get("anomaly", False) for res in chunk_analysis.values())
            
            if is_anomaly:
                results.append({
                    "start_index": i,
                    "end_index": i + chunk_size,
                    "details": chunk_analysis
                })

        return {
            "filename": file.filename,
            "total_samples": num_samples,
            "anomalies_found": len(results),
            "findings": results,
            "available_signals": extractor.get_available_signals()
        }

    except Exception as e:
        logger.error(f"Error analyzing file: {e}")
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        # Cleanup
        if file_path.exists():
            os.remove(file_path)
