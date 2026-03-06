import os
from typing import List, Dict, Any
from .base import BaseAnalyzer
from .threshold import ThresholdAnalyzer
from .masker import MaskerAnalyzer
from core.logger import get_logger

logger = get_logger("analysis_manager")

class AnalysisManager:
    def __init__(self):
        # Register basic analyzers
        self.analyzers: Dict[str, BaseAnalyzer] = {
            "z_score_anomaly": ThresholdAnalyzer(window_size=100, threshold=3.5, signal_type="icp")
        }
        
        # Automatically discover and register all .pt models in masker_model directory
        current_dir = os.path.dirname(os.path.abspath(__file__))
        models_dir = os.path.join(current_dir, "..", "masker_model")
        
        if os.path.exists(models_dir):
            for file in os.listdir(models_dir):
                if file.endswith(".pt"):
                    # Use filename (without .pt) as the analyzer name
                    name = file.replace(".pt", "")
                    
                    # Determine signal type from filename prefix (icp_ or abp_)
                    signal_type = "icp"
                    if name.startswith("abp"):
                        signal_type = "abp"
                    elif name.startswith("icp"):
                        signal_type = "icp"
                        
                    logger.info(f"Registering masker analyzer: {name} (Signal: {signal_type})")
                    self.analyzers[name] = MaskerAnalyzer(window_size=1000, checkpoint_name=file, signal_type=signal_type)
        
    def process_chunk(self, data_map: Dict[str, List[float]], method: str | None = None) -> Dict[str, Any]:
        """
        Runs the chunk of data through the configured analyzers.
        data_map: e.g. {"icp": [v1, v2, ...], "abp": [v1, v2, ...]}
        """
        results = {}
        for name, analyzer in self.analyzers.items():
            if method is None or method == name:
                # Extract the correct signal for this analyzer
                sig_type = analyzer.signal_type
                chunk = data_map.get(sig_type, [])
                
                if not chunk:
                    continue
                    
                logger.debug(f"Processing chunk with analyzer: {name}")
                results[name] = analyzer.process(chunk)
                if results[name].get("anomaly"):
                     logger.warning(f"Anomaly detected by {name}! Score: {results[name].get('anomaly_score')}")
        return results
