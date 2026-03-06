from __future__ import annotations

from pathlib import Path
from typing import Tuple

import numpy as np
import torch

from model import SAMPLE_LEN, load_trained_model


@torch.no_grad()
def reconstruct_segment(
    checkpoint_path: str | Path,
    corrupted_signal: np.ndarray,
    device: str | None = None,
) -> np.ndarray:
    """
    Reconstructs a single 1000-sample segment.

    `corrupted_signal` must already have the nullified parts set to literal zeros.
    """
    torch_device = torch.device(device) if device else None
    model, ckpt = load_trained_model(checkpoint_path, device=torch_device)

    expected_len = int(ckpt.get("sample_len", SAMPLE_LEN))
    x = np.asarray(corrupted_signal, dtype=np.float32)
    if x.shape[0] != expected_len:
        raise ValueError(f"Expected signal length {expected_len}, got {x.shape[0]}")

    xt = torch.from_numpy(x).unsqueeze(0).unsqueeze(0).to(next(model.parameters()).device)  # (1,1,L)

    recon = model(xt)
    return recon.squeeze(0).squeeze(0).detach().cpu().numpy()


@torch.no_grad()
def reconstruct_batch(
    checkpoint_path: str | Path,
    corrupted_signals: np.ndarray,
    device: str | None = None,
) -> np.ndarray:
    """
    Reconstructs a batch of segments.
    `corrupted_signals`: (B, L)
    Returns: (B, L)
    """
    torch_device = torch.device(device) if device else None
    model, ckpt = load_trained_model(checkpoint_path, device=torch_device)

    expected_len = int(ckpt.get("sample_len", SAMPLE_LEN))
    x = np.asarray(corrupted_signals, dtype=np.float32)
    if x.ndim != 2:
        raise ValueError(f"Expected shape (B, L), got {x.shape}")
    if x.shape[1] != expected_len:
        raise ValueError(f"Expected signal length {expected_len}, got {x.shape[1]}")

    xt = torch.from_numpy(x).unsqueeze(1).to(next(model.parameters()).device)  # (B,1,L)

    recon = model(xt)
    return recon.squeeze(1).detach().cpu().numpy()

