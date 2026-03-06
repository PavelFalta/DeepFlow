"""
Analysis base classes (INTENTIONALLY CLEARED).

This package used to define analyzers and model-driven processing for streaming
bed signals. It has been stubbed out while a new implementation is developed.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Dict, List


class BaseAnalyzer(ABC):
    """
    Placeholder interface kept so imports do not break.
    """

    def __init__(self, window_size: int = 100, signal_type: str = "icp"):
        self.window_size = int(window_size)
        self.signal_type = str(signal_type)
        self.buffer: List[float] = []

    def process(self, chunk: List[float]) -> Dict[str, Any]:
        raise NotImplementedError("Analysis subsystem is disabled (module cleared).")

    @abstractmethod
    def analyze(self) -> Dict[str, Any]:
        raise NotImplementedError("Analysis subsystem is disabled (module cleared).")
