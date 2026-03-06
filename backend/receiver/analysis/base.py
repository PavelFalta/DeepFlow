from abc import ABC, abstractmethod
import numpy as np
from typing import List, Dict, Any

class BaseAnalyzer(ABC):
    def __init__(self, window_size: int = 100):
        self.window_size = window_size
        self.buffer: List[float] = []

    def process(self, chunk: List[float]) -> Dict[str, Any]:
        """
        Process a new chunk of data (e.g. 10 points).
        Returns anomaly info if detected.
        """
        self.buffer.extend(chunk)
        # Keep buffer within the specified window size
        if len(self.buffer) > self.window_size:
            self.buffer = self.buffer[-self.window_size:]
            
        return self.analyze()
        
    @abstractmethod
    def analyze(self) -> Dict[str, Any]:
        """
        To be implemented by specific analyzers. 
        Uses self.buffer.
        """
        pass
