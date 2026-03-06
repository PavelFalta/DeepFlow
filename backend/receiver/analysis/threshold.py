import numpy as np
from typing import Dict, Any
from .base import BaseAnalyzer

class ThresholdAnalyzer(BaseAnalyzer):
    def __init__(self, window_size: int = 100, threshold: float = 3.0, signal_type: str = "icp"):
        super().__init__(window_size, signal_type=signal_type)
        self.threshold = threshold

    def analyze(self) -> Dict[str, Any]:
        """
        Calculates a simple Z-score rolling window anomaly.
        """
        if len(self.buffer) < self.window_size:
            return {"anomaly": False, "score": 0.0, "reason": "filling window"}
            
        data = np.array(self.buffer)
        mean = np.mean(data)
        std = np.std(data)
        
        # Calculate z-score on the most recent point
        latest = data[-1]
        z_score = abs(latest - mean) / (std if std > 0 else 1)
        
        is_anomaly = float(z_score) > self.threshold
        return {
            "anomaly": is_anomaly,
            "score": float(z_score),
            "latest_value": float(latest)
        }
