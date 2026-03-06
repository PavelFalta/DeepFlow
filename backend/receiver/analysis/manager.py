from typing import List, Dict, Any
from .base import BaseAnalyzer
from .threshold import ThresholdAnalyzer
from .masker import MaskerAnalyzer
from core.logger import get_logger

logger = get_logger("analysis_manager")

class AnalysisManager:
    def __init__(self):
        # Register new modular analyzers here
        self.analyzers: Dict[str, BaseAnalyzer] = {
            "z_score_anomaly": ThresholdAnalyzer(window_size=100, threshold=3.5),
            "masker_model": MaskerAnalyzer(window_size=1000)
        }
        
    def process_chunk(self, chunk: List[float], method: str | None = None) -> Dict[str, Any]:
        """
        Runs the chunk of data through the configured analyzers.
        If 'method' string is provided, only that specific analyzer will process it.
        Returns a dictionary containing the results.
        """
        results = {}
        for name, analyzer in self.analyzers.items():
            if method is None or method == name:
                logger.debug(f"Processing chunk with analyzer: {name}")
                results[name] = analyzer.process(chunk)
                if results[name].get("anomaly"):
                     logger.warning(f"Anomaly detected by {name}! Score: {results[name].get('score')}")
        return results
