from __future__ import annotations

import os
from typing import List

import matplotlib.pyplot as plt
import numpy as np

from loaderv2 import FolderExtractor, Segment

DATA_DIR = "/home/pavel/data/"
MODE = "art"
SAMPLE_LEN = 1000
NUM_EXAMPLES = 5
OUTPUT_DIR = "lowpass_plots"

# Moving-average window sizes (samples). Larger = lower cutoff.
LOWPASS_WINDOWS = [5, 11, 21, 51, 101]


def pad_or_truncate(signal: np.ndarray, target_len: int) -> np.ndarray:
    if signal.shape[0] >= target_len:
        return signal[:target_len]
    pad_len = target_len - signal.shape[0]
    return np.pad(signal, (0, pad_len), mode="edge")


def moving_average(signal: np.ndarray, window: int) -> np.ndarray:
    if window <= 1:
        return signal
    kernel = np.ones(window, dtype=np.float32) / float(window)
    return np.convolve(signal, kernel, mode="same")


def extract_segments() -> List[Segment]:
    extractor = FolderExtractor(DATA_DIR)
    extractor.auto_annotate()
    good, anomalous = extractor.extract(MODE)
    extractor.load_data(good, anomalous)
    return good + anomalous


def main() -> None:
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    segments = extract_segments()
    segments = [s for s in segments if s.data is not None and len(s.data) > 0]

    if not segments:
        raise RuntimeError("No segments available to visualize.")

    for idx, segment in enumerate(segments[:NUM_EXAMPLES]):
        signal = np.asarray(segment.data, dtype=np.float32)
        signal = np.nan_to_num(signal, nan=0.0, posinf=0.0, neginf=0.0)
        signal = pad_or_truncate(signal, SAMPLE_LEN)

        plt.figure(figsize=(12, 6))
        plt.plot(signal, label="Raw", linewidth=1.5)
        for window in LOWPASS_WINDOWS:
            filtered = moving_average(signal, window)
            plt.plot(filtered, label=f"MA {window}")

        plt.title(
            f"Lowpass settings | label={int(segment.anomalous)} | "
            f"segment={idx}"
        )
        plt.legend(loc="upper right")
        plt.tight_layout()
        plot_path = os.path.join(OUTPUT_DIR, f"lowpass_{idx:03d}.png")
        plt.savefig(plot_path)
        plt.close()


if __name__ == "__main__":
    main()
