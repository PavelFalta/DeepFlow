import os
from typing import List, Dict, Any
from .base import BaseAnalyzer
from .threshold import ThresholdAnalyzer
from .masker import MaskerAnalyzer
from .imputer import ImputeAnalyzer
from core.logger import get_logger

logger = get_logger("analysis_manager")

class AnalysisManager:
    def __init__(self, load_heavy_models: bool = True):
        # Register basic analyzers
        self.analyzers: Dict[str, BaseAnalyzer] = {
            "z_score_anomaly": ThresholdAnalyzer(window_size=100, threshold=3.5, signal_type="icp")
        }
        
        current_dir = os.path.dirname(os.path.abspath(__file__))
        
        if not load_heavy_models:
            return

        # 1. Discover MASKER models
        masker_dir = os.path.join(current_dir, "..", "masker_model")
        if os.path.exists(masker_dir):
            for file in os.listdir(masker_dir):
                if file.endswith(".pt"):
                    name = file.replace(".pt", "")
                    signal_type = "icp"
                    if name.startswith("abp"): signal_type = "abp"
                    elif name.startswith("icp"): signal_type = "icp"
                    
                    logger.info(f"Registering masker: {name} ({signal_type})")
                    self.analyzers[name] = MaskerAnalyzer(window_size=1000, checkpoint_name=file, signal_type=signal_type)

        # 2. Discover IMPUTE models
        impute_dir = os.path.join(current_dir, "..", "impute_model")
        if os.path.exists(impute_dir):
            for file in os.listdir(impute_dir):
                if file.endswith(".pt"):
                    name = "impute_" + file.replace(".pt", "")
                    signal_type = "icp"
                    # Maps ae_art -> abp, ae_icp -> icp
                    if "art" in file: signal_type = "abp"
                    elif "icp" in file: signal_type = "icp"
                    
                    logger.info(f"Registering imputer: {name} ({signal_type})")
                    self.analyzers[name] = ImputeAnalyzer(window_size=1000, checkpoint_name=file, signal_type=signal_type)

    def process_chunk(self, data_map: Dict[str, List[float]], method: str | None = None) -> Dict[str, Any]:
        results = {}
        
        # Phase 1: Run all non-impute analyzers (Maskers, etc)
        for name, analyzer in self.analyzers.items():
            if name.startswith("impute_"):
                continue
            if method is None or method == name:
                sig_type = analyzer.signal_type
                chunk = data_map.get(sig_type, [])
                if chunk:
                    results[name] = analyzer.process(chunk)
        
        # Phase 2: Run Imputers if needed
        for name, analyzer in self.analyzers.items():
            if not name.startswith("impute_"):
                continue
            if method is None or method == name:
                sig_type = analyzer.signal_type
                chunk = data_map.get(sig_type, [])
                if not chunk:
                    continue
                
                # Update buffer and calculate stats
                analyzer.process(chunk)
                
                # Check if we have a mask for this signal type in results
                found_mask = None
                for res_name, res_val in results.items():
                    if isinstance(res_val, dict) and "mask_probs" in res_val:
                        # Find a masker that matches this signal type
                        masker = self.analyzers.get(res_name)
                        if masker and masker.signal_type == sig_type:
                            found_mask = res_val["mask_probs"]
                            break
                
                if found_mask is not None:
                    # Trigger imputation using the identified mask
                    impute_res = analyzer.impute(found_mask)
                    results[name] = impute_res
                    
        # Cleanup: remove large mask_probs from results before sending to frontend
        for key in results:
            if isinstance(results[key], dict) and "mask_probs" in results[key]:
                del results[key]["mask_probs"]
                
        return results
