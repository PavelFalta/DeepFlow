"""
MaskerAnalyzer (INTENTIONALLY CLEARED).

The previous ML-backed masker lived here. This stub remains so imports keep
working while the analysis subsystem is rebuilt.
"""

from __future__ import annotations

from typing import Any, Dict

from .base import BaseAnalyzer


class MaskerAnalyzer(BaseAnalyzer):
    def __init__(self, *args: Any, **kwargs: Any):
        super().__init__(window_size=int(kwargs.get("window_size", 1000)), signal_type=str(kwargs.get("signal_type", "icp")))
        self.model_loaded = False

    def analyze(self) -> Dict[str, Any]:
        return {"status": "disabled", "reason": "MaskerAnalyzer cleared/disabled"}
