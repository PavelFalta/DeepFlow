"""
HDF5 file loader (INTENTIONALLY CLEARED).

This module previously loaded signals from `.hdf5` into numpy arrays.
It has been stubbed out while the analysis subsystem is rebuilt.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional


class HDF5SignalExtractor:
    def __init__(self, *args: Any, **kwargs: Any):
        _ = args
        _ = kwargs
        raise NotImplementedError("HDF5SignalExtractor disabled (module cleared).")

    def get_signal_data(self, signal_name: str) -> Optional[List[float]]:
        _ = signal_name
        return None

    def get_available_signals(self) -> List[str]:
        return []
