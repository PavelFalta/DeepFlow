from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Tuple

import numpy as np

from core.logger import get_logger
from analysis.preprocess import WINDOW_LEN


logger = get_logger("analysis.registry")


def _repo_path(*parts: str) -> Path:
    # backend/receiver/analysis/registry.py -> backend/receiver
    return Path(__file__).resolve().parents[1].joinpath(*parts)


@dataclass(frozen=True)
class LoadedMasker:
    model: Any
    ckpt: Dict[str, Any]


@dataclass(frozen=True)
class LoadedImputer:
    model: Any
    ckpt: Dict[str, Any]


class ModelRegistry:
    """
    Loads and holds inference-time models.

    Signal types:
    - art uses the ABP masker checkpoint (training naming)
    - icp uses the ICP masker checkpoint
    """

    def __init__(self, *, device: str | None = None) -> None:
        self.device = device
        self._maskers: dict[str, LoadedMasker] = {}
        self._imputers: dict[str, LoadedImputer] = {}

    @property
    def masker_paths(self) -> dict[str, Path]:
        return {
            "art": _repo_path("masker_model", "abp_temporal_mil_model.pt"),
            "icp": _repo_path("masker_model", "icp_temporal_mil_model.pt"),
        }

    @property
    def imputer_paths(self) -> dict[str, Path]:
        return {
            "art": _repo_path("impute_model", "ae_art.pt"),
            "icp": _repo_path("impute_model", "ae_icp.pt"),
        }

    def load_all(self) -> None:
        """
        Load all model checkpoints once (startup).
        """
        import torch  # local import to keep module import light

        from masker_model.model import load_trained_model as load_masker_model
        from impute_model.model import load_trained_model as load_imputer_model

        torch_device = torch.device(self.device) if self.device else None

        # Maskers
        for sig, path in self.masker_paths.items():
            model, ckpt = load_masker_model(str(path), device=torch_device)
            sample_len = int(ckpt.get("sample_len", WINDOW_LEN))
            if sample_len != WINDOW_LEN:
                raise ValueError(f"Masker checkpoint {path} expects sample_len={sample_len}, runtime={WINDOW_LEN}")
            self._maskers[sig] = LoadedMasker(model=model, ckpt=ckpt)
            logger.info(f"Loaded masker for {sig} from {path}")

        # Imputers
        for sig, path in self.imputer_paths.items():
            model, ckpt = load_imputer_model(str(path), device=torch_device)
            sample_len = int(ckpt.get("sample_len", WINDOW_LEN))
            if sample_len != WINDOW_LEN:
                raise ValueError(f"Imputer checkpoint {path} expects sample_len={sample_len}, runtime={WINDOW_LEN}")
            self._imputers[sig] = LoadedImputer(model=model, ckpt=ckpt)
            logger.info(f"Loaded imputer for {sig} from {path}")

    def get_masker(self, signal_type: str) -> LoadedMasker:
        if signal_type not in self._maskers:
            raise KeyError(f"Masker not loaded for signal_type={signal_type}")
        return self._maskers[signal_type]

    def get_imputer(self, signal_type: str) -> LoadedImputer:
        if signal_type not in self._imputers:
            raise KeyError(f"Imputer not loaded for signal_type={signal_type}")
        return self._imputers[signal_type]

    def masker_infer(self, signal_type: str, z: np.ndarray) -> Tuple[float, np.ndarray]:
        """
        Returns (segment_score, mask_probs[L]).
        """
        import torch

        loaded = self.get_masker(signal_type)
        model = loaded.model
        ckpt = loaded.ckpt

        x = torch.from_numpy(np.asarray(z, dtype=np.float32)).unsqueeze(0).unsqueeze(0)
        x = x.to(next(model.parameters()).device)

        sigmoid_temp = float(ckpt.get("sigmoid_temp", 2.0))
        pool_beta = float(ckpt.get("pool_beta", 3.0))

        with torch.inference_mode():
            segment_pred, mask_probs = model(x, sigmoid_temp=sigmoid_temp, pool_beta=pool_beta)

        score = float(segment_pred.item())
        m = mask_probs.squeeze(0).detach().cpu().numpy().astype(np.float32, copy=False)
        return score, m

    def imputer_infer(self, signal_type: str, corrupted_z: np.ndarray, hard_mask: np.ndarray) -> np.ndarray:
        """
        Returns recon_z[L] (normalized space).

        Imputer input is 2-channel: [corrupted_signal, mask].
        """
        import torch

        loaded = self.get_imputer(signal_type)
        model = loaded.model

        corrupted_z = np.asarray(corrupted_z, dtype=np.float32)
        m = np.asarray(hard_mask, dtype=np.float32)
        if corrupted_z.shape[0] != WINDOW_LEN or m.shape[0] != WINDOW_LEN:
            raise ValueError("Unexpected window length for imputer inference")

        x0 = torch.from_numpy(corrupted_z).unsqueeze(0)  # (1, L)
        x1 = torch.from_numpy(m).unsqueeze(0)            # (1, L)
        x_in = torch.stack([x0, x1], dim=1)              # (1, 2, L)
        x_in = x_in.to(next(model.parameters()).device)

        with torch.inference_mode():
            recon = model(x_in)  # (1, 1, L)

        recon_z = recon.squeeze(0).squeeze(0).detach().cpu().numpy().astype(np.float32, copy=False)
        return recon_z

