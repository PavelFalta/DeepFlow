"""
ImputeAnalyzer (INTENTIONALLY CLEARED).

The previous ML-backed imputer lived here. This stub remains so imports keep
working while the analysis subsystem is rebuilt.
"""

from __future__ import annotations

from typing import Any, Dict

from .base import BaseAnalyzer


class ImputeAnalyzer(BaseAnalyzer):
    def __init__(self, *args: Any, **kwargs: Any):
        super().__init__(window_size=int(kwargs.get("window_size", 1000)), signal_type=str(kwargs.get("signal_type", "icp")))
        self.model_loaded = False

    def analyze(self) -> Dict[str, Any]:
        return {"status": "disabled", "reason": "ImputeAnalyzer cleared/disabled"}

    def impute(self, mask_probs: Any) -> Dict[str, Any]:
        _ = mask_probs
        return {"status": "disabled", "reason": "ImputeAnalyzer cleared/disabled"}
