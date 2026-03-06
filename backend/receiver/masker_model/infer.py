from __future__ import annotations

from typing import Tuple

import numpy as np
import torch

from .loaderv2 import FolderExtractor
from .model import build_samples, load_trained_model


CHECKPOINT_PATH = "temporal_mil_model.pt"
DATA_DIR = "/home/pavel/data/"
MODE = "art"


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
    # 1) Load one signal segment the same way as training does.
    extractor = FolderExtractor(DATA_DIR)
    extractor.auto_annotate()
    good, anomalous = extractor.extract(MODE)
    extractor.load_data(good, anomalous)

    samples = build_samples(good + anomalous)
    if not samples:
        raise RuntimeError("No samples available after loading data.")

    # Take the first usable sample.
    signal = samples[0].signal  # already float32 + normalized in build_samples(...)

    # 2) Load the trained model checkpoint and run inference.
    score, mask = run_inference(CHECKPOINT_PATH, signal, device=None)

    print(f"segment_anomaly_prob={score:.6f}")
    print(f"mask_shape={mask.shape} mask_max={float(mask.max()):.6f} mask_mean={float(mask.mean()):.6f}")


if __name__ == "__main__":
    main()

