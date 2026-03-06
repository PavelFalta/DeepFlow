from __future__ import annotations

import csv
from pathlib import Path
from typing import Tuple

import numpy as np
import torch

from loaderv2 import FolderExtractor
from model import SAMPLE_LEN, build_samples, load_trained_model


CHECKPOINT_PATH = "temporal_mil_model.pt"
DATA_DIR = "/home/pavel/data/"
MODE = "art"
OUTPUT_CSV_PATH = Path(__file__).resolve().parent / "masks.csv"
INFER_BATCH_SIZE = 64


@torch.no_grad()
def run_inference(
    checkpoint_path: str,
    signal: np.ndarray,
    device: str | None = None,
) -> Tuple[float, np.ndarray]:
    torch_device = torch.device(device) if device else None
    model, ckpt = load_trained_model(checkpoint_path, device=torch_device)

    expected_len = int(ckpt.get("sample_len", signal.shape[0]))
    if signal.shape[0] != expected_len:
        raise ValueError(f"Expected signal length {expected_len}, got {signal.shape[0]}")

    # `build_samples(...)` in model.py already applies the same normalization used for training.
    x = torch.from_numpy(signal).unsqueeze(0).unsqueeze(0).to(next(model.parameters()).device)

    sigmoid_temp = float(ckpt.get("sigmoid_temp", 2.0))
    pool_beta = float(ckpt.get("pool_beta", 3.0))

    segment_pred, mask_probs = model(x, sigmoid_temp=sigmoid_temp, pool_beta=pool_beta)
    return float(segment_pred.item()), mask_probs.squeeze(0).detach().cpu().numpy()


def main() -> None:
    # 1) Load the dataset the same way as training does.
    extractor = FolderExtractor(DATA_DIR)
    extractor.auto_annotate()
    good, anomalous = extractor.extract(MODE)
    extractor.load_data(good, anomalous)

    samples = build_samples(good + anomalous)
    if not samples:
        raise RuntimeError("No samples available after loading data.")

    # 2) Load the trained model checkpoint.
    model, ckpt = load_trained_model(CHECKPOINT_PATH, device=None)
    device = next(model.parameters()).device
    sigmoid_temp = float(ckpt.get("sigmoid_temp", 2.0))
    pool_beta = float(ckpt.get("pool_beta", 3.0))
    expected_len = int(ckpt.get("sample_len", SAMPLE_LEN))

    # 3) Run inference on every sample and save all masks into one CSV.
    header = [f"x{i}" for i in range(expected_len)]
    with open(OUTPUT_CSV_PATH, "w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)

        total = len(samples)
        for start in range(0, total, INFER_BATCH_SIZE):
            batch = samples[start : start + INFER_BATCH_SIZE]
            signals = np.stack([s.signal for s in batch], axis=0)  # (B, L), already normalized

            if signals.shape[1] != expected_len:
                raise ValueError(f"Expected signal length {expected_len}, got {signals.shape[1]}")

            x = torch.from_numpy(signals).unsqueeze(1).to(device)  # (B, 1, L)
            _, mask_probs = model(x, sigmoid_temp=sigmoid_temp, pool_beta=pool_beta)
            masks = mask_probs.detach().cpu().numpy()  # (B, L)

            for row in masks:
                writer.writerow([float(v) for v in row])

            end = min(start + INFER_BATCH_SIZE, total)
            if end % 512 == 0 or end == total:
                print(f"Wrote masks for {end}/{total} samples -> {OUTPUT_CSV_PATH}")


if __name__ == "__main__":
    main()

