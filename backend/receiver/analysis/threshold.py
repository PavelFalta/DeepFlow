"""
Threshold/z-score analyzer (INTENTIONALLY CLEARED).

The previous implementation lived here. Kept only as a stub so imports keep
working while the analysis subsystem is being rebuilt.
"""

from __future__ import annotations

from typing import Any, Dict

from .base import BaseAnalyzer


class ThresholdAnalyzer(BaseAnalyzer):
    def __init__(self, window_size: int = 100, threshold: float = 3.0, signal_type: str = "icp"):
        super().__init__(window_size, signal_type=signal_type)
        self.threshold = float(threshold)

    def analyze(self) -> Dict[str, Any]:
        raise NotImplementedError("ThresholdAnalyzer is disabled (module cleared).")
