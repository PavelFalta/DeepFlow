import h5py
import numpy as np
import re
from pathlib import Path

class HDF5SignalExtractor:
    def __init__(self, file_path):
        self.file_path = file_path
        self.signals = {}
        self._load_signals()

    def _load_signals(self):
        try:
            with h5py.File(self.file_path, "r") as hdf:
                all_waves = hdf.get("waves")
                if not all_waves:
                    return

                for wave in all_waves:
                    # Skip metadata/index files themselves
                    if not re.search(r"\.", wave):
                        raw_data = np.array(hdf.get(f"waves/{wave}"))
                        # Standard cleanup as seen in simon/loader.py
                        raw_data[raw_data == -99999] = np.nan
                        raw_data = np.clip(raw_data, 0, 250)
                        
                        # Store signal name (lowercase)
                        self.signals[wave.lower()] = raw_data
        except Exception as e:
            logger.error(f"Error loading HDF5 signals: {e}")

    def get_signal_data(self, signal_name):
        return self.signals.get(signal_name.lower())

    def get_available_signals(self):
        return list(self.signals.keys())
