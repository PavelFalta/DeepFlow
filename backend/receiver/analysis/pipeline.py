from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Tuple

import numpy as np

from analysis.preprocess import (
    WINDOW_LEN,
    hard_mask_from_probs,
    inv_z_norm_window,
    sanitize_signal,
    z_norm_window,
)
from analysis.registry import ModelRegistry


@dataclass(frozen=True)
class WindowResult:
    raw: np.ndarray          # float32 (L,)
    completed: np.ndarray    # float32 (L,)
    hard_mask: np.ndarray    # bool (L,)
    masker_score: float


def _process_one_signal(
    *,
    signal_type: str,
    raw: np.ndarray,
    registry: ModelRegistry,
    mask_threshold: float = 0.5,
) -> WindowResult:
    raw = sanitize_signal(raw)
    if raw.shape[0] != WINDOW_LEN:
        raise ValueError(f"Expected window length {WINDOW_LEN}, got {raw.shape[0]}")

    # Training filtered out very low-mean windows; in runtime, treat them as invalid
    # and bypass models for reliability.
    raw_mean = float(raw.mean())
    if raw_mean < 10.0:
        completed = raw.copy()
        return WindowResult(
            raw=raw.astype(np.float32, copy=False),
            completed=completed.astype(np.float32, copy=False),
            hard_mask=np.zeros(WINDOW_LEN, dtype=bool),
            masker_score=0.0,
        )

    z, stats = z_norm_window(raw)

    score, mask_probs = registry.masker_infer(signal_type, z)
    hard_mask = hard_mask_from_probs(mask_probs, threshold=mask_threshold)

    corrupted = z.copy()
    corrupted[hard_mask] = 0.0  # literal zeros, matches AE training corruption

    recon_z = registry.imputer_infer(signal_type, corrupted, hard_mask)

    completed_z = z.copy()
    if hard_mask.any():
        completed_z[hard_mask] = recon_z[hard_mask]

    completed = inv_z_norm_window(completed_z, stats)
    completed = sanitize_signal(completed)

    return WindowResult(
        raw=raw.astype(np.float32, copy=False),
        completed=completed.astype(np.float32, copy=False),
        hard_mask=hard_mask,
        masker_score=float(score),
    )


def run_window(
    *,
    raw_art: np.ndarray,
    raw_icp: np.ndarray,
    registry: ModelRegistry,
    mask_threshold: float = 0.5,
) -> Tuple[WindowResult, WindowResult]:
    """
    Runs the full pipeline for one aligned 10s window for both signals.
    Returns (art_result, icp_result).
    """
    art = _process_one_signal(
        signal_type="art",
        raw=raw_art,
        registry=registry,
        mask_threshold=mask_threshold,
    )
    icp = _process_one_signal(
        signal_type="icp",
        raw=raw_icp,
        registry=registry,
        mask_threshold=mask_threshold,
    )
    return art, icp

