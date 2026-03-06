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
    mask: np.ndarray | None = None,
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

    if mask is None:
        mask = (x == 0.0).astype(np.float32)
    else:
        mask = np.asarray(mask, dtype=np.float32)
        if mask.shape[0] != expected_len:
            raise ValueError(f"Expected mask length {expected_len}, got {mask.shape[0]}")

    x0 = torch.from_numpy(x).unsqueeze(0).unsqueeze(0)  # (1,1,L)
    x1 = torch.from_numpy(mask).unsqueeze(0).unsqueeze(0)  # (1,1,L)
    xt = torch.cat([x0, x1], dim=1).to(next(model.parameters()).device)  # (1,2,L)

    recon = model(xt)
    return recon.squeeze(0).squeeze(0).detach().cpu().numpy()


@torch.no_grad()
def reconstruct_batch(
    checkpoint_path: str | Path,
    corrupted_signals: np.ndarray,
    masks: np.ndarray | None = None,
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

    if masks is None:
        masks = (x == 0.0).astype(np.float32)
    else:
        masks = np.asarray(masks, dtype=np.float32)
        if masks.shape != x.shape:
            raise ValueError(f"Expected masks shape {x.shape}, got {masks.shape}")

    x0 = torch.from_numpy(x).unsqueeze(1)  # (B,1,L)
    x1 = torch.from_numpy(masks).unsqueeze(1)  # (B,1,L)
    xt = torch.cat([x0, x1], dim=1).to(next(model.parameters()).device)  # (B,2,L)

    recon = model(xt)
    return recon.squeeze(1).detach().cpu().numpy()

