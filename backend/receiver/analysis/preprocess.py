from __future__ import annotations

from dataclasses import dataclass
from typing import Tuple

import numpy as np


WINDOW_LEN = 1000  # 10s @ 100Hz; matches training SAMPLE_LEN
ZNORM_EPS = 1e-6   # matches training (std + 1e-6)


@dataclass(frozen=True)
class ZNormStats:
    mean: float
    std: float

    @property
    def denom(self) -> float:
        s = float(self.std)
        return (s + ZNORM_EPS) if s > 0 else 1.0


def sanitize_signal(x: np.ndarray, *, clip_min: float = 0.0, clip_max: float = 250.0) -> np.ndarray:
    """
    Runtime safety to match training data characteristics:
    - float32
    - NaN/Inf -> 0
    - clip to physiological-ish range used in the loader
    """
    x = np.asarray(x, dtype=np.float32)
    x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
    return np.clip(x, clip_min, clip_max)


def z_norm_window(x: np.ndarray) -> Tuple[np.ndarray, ZNormStats]:
    """
    Per-window z-normalization consistent with training:
    z = (x - mean) / (std + 1e-6) when std > 0 else 0.
    """
    x = np.asarray(x, dtype=np.float32)
    mean = float(x.mean())
    std = float(x.std())
    stats = ZNormStats(mean=mean, std=std)
    if std > 0:
        z = (x - mean) / (std + ZNORM_EPS)
    else:
        z = np.zeros_like(x, dtype=np.float32)
    return z.astype(np.float32, copy=False), stats


def inv_z_norm_window(z: np.ndarray, stats: ZNormStats) -> np.ndarray:
    z = np.asarray(z, dtype=np.float32)
    if float(stats.std) > 0:
        return (z * (float(stats.std) + ZNORM_EPS) + float(stats.mean)).astype(np.float32, copy=False)
    return np.full_like(z, float(stats.mean), dtype=np.float32)


def hard_mask_from_probs(mask_probs: np.ndarray, *, threshold: float = 0.5) -> np.ndarray:
    """
    Hard mask: True where mask prob > threshold.
    """
    m = np.asarray(mask_probs, dtype=np.float32)
    return (m > float(threshold))

