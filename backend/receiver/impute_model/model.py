from __future__ import annotations

import copy
from dataclasses import dataclass
from pathlib import Path
import sys
from typing import Iterable, List, Sequence, Tuple

try:
    import matplotlib.pyplot as plt
except ImportError:
    plt = None

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
try:
    from sklearn.model_selection import train_test_split
except ImportError:
    pass
from torch.utils.data import DataLoader, Dataset


# ---- Data loading (mirrors masker_model/model.py) ----
_ROOT = Path(__file__).resolve().parents[1]
_MASKER_DIR = _ROOT / "masker_model"
if str(_MASKER_DIR) not in sys.path:
    sys.path.insert(0, str(_MASKER_DIR))

from loaderv2 import FolderExtractor, Segment  # noqa: E402


DATA_DIR = "/home/pavel/Downloads/data/"
MODE = "icp"  # "art" or "icp"
SAMPLE_LEN = 1000
BATCH_SIZE = 64
EPOCHS = 150
LR = 2e-3
PATIENCE = 15
PLOT_EVERY_EPOCH = True
PLOT_NUM_EXAMPLES = 4

LATENT_DIM = 32
LAMBDA_OBS = 0.05  # weight for reconstruction on non-corrupted points

CHECKPOINT_DIR = Path(__file__).resolve().parent
PLOTS_DIR = CHECKPOINT_DIR / f"plots_{MODE}"

# Pre-generated mask bank (stabilizes training + enables "hard" masks)
USE_MASK_BANK = True
MASK_BANK_SIZE = 256
MASK_BANK_CANDIDATES = 2048  # sampled then filtered down to bank size


@dataclass(frozen=True)
class Sample:
    signal: np.ndarray  # normalized (L,)


def build_good_samples(segments: Iterable[Segment]) -> List[Sample]:
    """
    Mirrors `masker_model/model.py:build_samples`, but keeps only good segments.
    """
    samples: List[Sample] = []
    filtered_out_mean = 0
    filtered_out_length = 0
    skipped_anomalous = 0

    for segment in segments:
        if getattr(segment, "anomalous", False):
            skipped_anomalous += 1
            continue
        if segment.data is None or len(segment.data) == 0:
            continue

        signal = np.asarray(segment.data, dtype=np.float32)
        signal = np.nan_to_num(signal, nan=0.0, posinf=0.0, neginf=0.0)

        if float(signal.mean()) > 50.0:
            filtered_out_mean += 1
            continue
        if signal.shape[0] != SAMPLE_LEN:
            filtered_out_length += 1
            continue

        mean = float(signal.mean())
        std = float(signal.std())
        if std > 0:
            signal = (signal - mean) / (std + 1e-6)

        samples.append(Sample(signal=signal))

    print(f"Skipped anomalous segments: {skipped_anomalous}")
    print(f"Filtered out segments (mean < 10): {filtered_out_mean}")
    print(f"Filtered out segments (length != {SAMPLE_LEN}): {filtered_out_length}")
    return samples


# ---- Corruption (flatline to literal zeros) ----
@dataclass(frozen=True)
class FlatlineSchedule:
    """
    Flatline schedule for corruption masks.

    - Number of flatline occurrences per segment follows Poisson(alpha),
      then clipped to [min_occurrences, max_occurrences].
    - Each occurrence gets a random length in [min_len, max_len].
    """

    poisson_alpha: float = 2.0
    min_len: int = 3
    max_len: int = 200
    min_occurrences: int = 1
    max_occurrences: int = 16
    min_observed_points: int = 10

    def sample_mask(self, rng: np.random.Generator, length: int) -> np.ndarray:
        length = int(length)
        if length <= 0:
            return np.zeros(0, dtype=np.float32)

        min_len = max(1, int(self.min_len))
        max_len = max(min_len, int(self.max_len))
        min_occ = max(0, int(self.min_occurrences))
        max_occ = max(max(min_occ, 1), int(self.max_occurrences))

        # Try a few times to avoid degenerately masking (almost) everything.
        for _ in range(50):
            k = int(rng.poisson(float(self.poisson_alpha)))
            k = int(np.clip(k, min_occ, max_occ))
            if k < 1:
                k = 1

            mask = np.zeros(length, dtype=np.float32)

            # Place k intervals; allow overlap but avoid wasting too many attempts.
            placed = 0
            tries = 0
            while placed < k and tries < 5_000:
                tries += 1
                seg_len = int(rng.integers(min_len, max_len + 1))
                seg_len = min(seg_len, length)
                start = int(rng.integers(0, length - seg_len + 1))

                # Skip highly overlapping intervals so we get diverse missing regions.
                if mask[start : start + seg_len].mean() > 0.7:
                    continue

                mask[start : start + seg_len] = 1.0
                placed += 1

            # Ensure at least some observed context remains.
            if mask.sum() <= (length - int(self.min_observed_points)):
                if mask.sum() == 0:
                    mask[int(rng.integers(0, length))] = 1.0
                return mask

        # Fallback: unmask a few random points so the model has context.
        mask = np.ones(length, dtype=np.float32)
        keep = int(min(max(1, self.min_observed_points), length))
        idxs = rng.choice(length, size=keep, replace=False)
        mask[idxs] = 0.0
        return mask


class CorruptedSegmentsDataset(Dataset):
    def __init__(
        self,
        samples: Sequence[Sample],
        schedule: FlatlineSchedule,
        seed: int = 42,
        *,
        use_mask_bank: bool = USE_MASK_BANK,
        mask_bank_size: int = MASK_BANK_SIZE,
        mask_bank_candidates: int = MASK_BANK_CANDIDATES,
    ) -> None:
        self.samples = list(samples)
        self.schedule = schedule
        self.seed = int(seed)
        self.use_mask_bank = bool(use_mask_bank)
        self.mask_bank_size = int(mask_bank_size)
        self.mask_bank_candidates = int(mask_bank_candidates)

        self._epoch = 0
        self._mask_bank: list[np.ndarray] | None = None
        self._mask_assignment: np.ndarray | None = None  # [N] bank indices per sample for current epoch

    def __len__(self) -> int:
        return len(self.samples)

    def set_epoch(self, epoch: int, *, device: torch.device | None = None) -> None:
        """
        Call this at the start of every epoch to:
        - (optionally) generate a reusable bank of masks once
        - deterministically assign a mask from the bank to each sample for this epoch
        """
        self._epoch = int(epoch)
        if self.use_mask_bank and self._mask_bank is None:
            self._mask_bank = self._build_mask_bank(device=device)
        self._mask_assignment = self._build_epoch_assignment()

    def _build_epoch_assignment(self) -> np.ndarray:
        n = len(self.samples)
        if n == 0:
            return np.zeros(0, dtype=np.int64)
        if not self.use_mask_bank or not self._mask_bank:
            return np.full(n, -1, dtype=np.int64)
        rng = np.random.default_rng(self.seed + 10_000 * self._epoch)
        return rng.integers(0, len(self._mask_bank), size=n, dtype=np.int64)

    def _build_mask_bank(self, *, device: torch.device | None) -> list[np.ndarray]:
        """
        Build a list of masks to reuse across epochs.

        Note: We intentionally do NOT load or use any already-trained model here.
        The mask bank is purely schedule-driven + filtered to avoid degenerate masks.
        """
        _ = device  # reserved for future use
        length = SAMPLE_LEN
        rng = np.random.default_rng(self.seed + 999)
        candidates = max(self.mask_bank_size, self.mask_bank_candidates)
        masks = [self.schedule.sample_mask(rng, length=length) for _ in range(candidates)]

        # Basic validity filters
        def mask_ok(m: np.ndarray) -> bool:
            s = int(m.sum())
            return 1 <= s <= (length - int(self.schedule.min_observed_points))

        masks = [m for m in masks if mask_ok(m)]
        if len(masks) <= self.mask_bank_size:
            return masks[: self.mask_bank_size]

        # Fallback: keep diverse masks by masked size (prefer larger gaps but not extreme).
        sizes = np.array([m.sum() for m in masks], dtype=np.float32)
        target = float(np.median(sizes))
        order = np.argsort(np.abs(sizes - target))  # closer to median first
        keep = [masks[int(i)] for i in order[: self.mask_bank_size]]
        return keep

    def __getitem__(self, idx: int) -> Tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
        clean = self.samples[idx].signal.astype(np.float32, copy=False)

        if self._mask_assignment is not None and self._mask_assignment.shape[0] == len(self.samples):
            bank_idx = int(self._mask_assignment[idx])
        else:
            bank_idx = -1

        if self.use_mask_bank and self._mask_bank and bank_idx >= 0:
            mask = self._mask_bank[bank_idx]
        else:
            # Fallback: randomize corruption per access.
            nonce = int(torch.randint(0, 2**31 - 1, (1,)).item())
            rng = np.random.default_rng(self.seed ^ (idx * 7919) ^ (self._epoch * 104729) ^ nonce)
            mask = self.schedule.sample_mask(rng, length=clean.shape[0])  # 1=corrupted

        corrupted = clean.copy()
        corrupted[mask.astype(bool)] = 0.0  # literal zeros as requested

        # Model input is 2-channel: [corrupted_signal, mask]
        x0 = torch.from_numpy(corrupted).unsqueeze(0)  # (1, L)
        x1 = torch.from_numpy(mask.astype(np.float32, copy=False)).unsqueeze(0)  # (1, L)
        x_in = torch.cat([x0, x1], dim=0)  # (2, L)
        x_tgt = torch.from_numpy(clean).unsqueeze(0)  # (1, L)
        m = torch.from_numpy(mask)  # (L,)
        return x_in, x_tgt, m


# ---- Model ----
class ConvAE1D(nn.Module):
    """
    Autoencoder structure mimicking the user's VQ-VAE backbone (without quantization).

    Encoder: [B, 2, 1000] -> z_e: [B, 125, D]
    Decoder: z_e: [B, 125, D] -> [B, 1, 1000]
    """

    class Encoder1D(nn.Module):
        def __init__(self, latent_dim: int, in_channels: int = 2):
            super().__init__()

            class ResBlock1D(nn.Module):
                def __init__(self, channels: int, dilation: int = 1):
                    super().__init__()
                    d = int(dilation)
                    pad = 2 * d
                    self.net = nn.Sequential(
                        nn.Conv1d(
                            channels,
                            channels,
                            kernel_size=5,
                            padding=pad,
                            dilation=d,
                            padding_mode="reflect",
                        ),
                        nn.GroupNorm(8, channels),
                        nn.GELU(),
                        nn.Conv1d(
                            channels,
                            channels,
                            kernel_size=5,
                            padding=pad,
                            dilation=d,
                            padding_mode="reflect",
                        ),
                        nn.GroupNorm(8, channels),
                    )

                def forward(self, x: torch.Tensor) -> torch.Tensor:
                    return x + self.net(x)

            self.stem1 = nn.Conv1d(in_channels, 32, kernel_size=7, padding=3, padding_mode="reflect")
            self.stem2 = nn.Conv1d(32, 128, kernel_size=5, padding=2, padding_mode="reflect")

            # 1000 -> 250
            self.down1 = nn.Conv1d(128, 128, kernel_size=7, stride=4, padding=3, padding_mode="reflect")
            self.block1 = ResBlock1D(128, dilation=1)
            # 250 -> 125
            self.down2 = nn.Conv1d(128, latent_dim, kernel_size=3, stride=2, padding=1, padding_mode="reflect")
            self.block2 = ResBlock1D(latent_dim, dilation=2)

            self.pre_latent = nn.Conv1d(latent_dim, latent_dim, kernel_size=1)

        def forward(self, x: torch.Tensor) -> torch.Tensor:
            x = F.gelu(self.stem1(x))
            x = F.gelu(self.stem2(x))
            x = self.down1(x)
            x = self.block1(x)
            x = self.down2(x)
            x = self.block2(x)
            x = self.pre_latent(x)  # [B, D, 125]
            return x.transpose(1, 2)  # [B, 125, D]

    class Decoder1D(nn.Module):
        def __init__(self, latent_dim: int):
            super().__init__()

            class ResBlock1D(nn.Module):
                def __init__(
                    self,
                    channels: int,
                    *,
                    dilation: int = 1,
                    use_groupnorm: bool = True,
                    padding_mode: str = "reflect",
                ):
                    super().__init__()
                    d = int(dilation)
                    pad = 2 * d
                    layers: list[nn.Module] = []
                    layers.append(
                        nn.Conv1d(
                            channels,
                            channels,
                            kernel_size=5,
                            padding=pad,
                            dilation=d,
                            padding_mode=padding_mode,
                        )
                    )
                    if use_groupnorm:
                        layers.append(nn.GroupNorm(8, channels))
                    layers.append(nn.GELU())
                    layers.append(
                        nn.Conv1d(
                            channels,
                            channels,
                            kernel_size=5,
                            padding=pad,
                            dilation=d,
                            padding_mode=padding_mode,
                        )
                    )
                    if use_groupnorm:
                        layers.append(nn.GroupNorm(8, channels))
                    self.net = nn.Sequential(*layers)

                def forward(self, x: torch.Tensor) -> torch.Tensor:
                    return x + self.net(x)

            self.post_latent = nn.Sequential(
                nn.Conv1d(latent_dim, latent_dim, kernel_size=1),
                nn.GELU(),
                nn.Conv1d(latent_dim, 128, kernel_size=1),
            )

            self.up1 = nn.Upsample(scale_factor=2, mode="nearest")  # 125 -> 250
            self.block1 = ResBlock1D(128, dilation=2, use_groupnorm=True)

            self.up2 = nn.Upsample(scale_factor=4, mode="linear", align_corners=False)  # 250 -> 1000
            self.block2 = ResBlock1D(128, dilation=1, use_groupnorm=False)

            self.final_refine = ResBlock1D(128, dilation=4, use_groupnorm=False, padding_mode="reflect")
            self.out_conv = nn.Conv1d(128, 1, kernel_size=5, padding=2, padding_mode="reflect")
            self.smooth = nn.Conv1d(1, 1, kernel_size=7, padding=3, padding_mode="reflect")

        def forward(self, z: torch.Tensor) -> torch.Tensor:
            x = z.transpose(1, 2)  # [B, D, 125]
            x = self.post_latent(x)  # [B, 128, 125]
            x = self.up1(x)
            x = self.block1(x)
            x = self.up2(x)
            x = self.block2(x)
            x = self.final_refine(x)
            x = self.out_conv(x)
            x = x + self.smooth(x)
            return x

    def __init__(self, latent_dim: int = LATENT_DIM, in_channels: int = 2) -> None:
        super().__init__()
        if in_channels != 2:
            raise ValueError("ConvAE1D expects 2 input channels: [corrupted_signal, mask].")
        self.latent_dim = int(latent_dim)
        self.encoder = ConvAE1D.Encoder1D(self.latent_dim, in_channels=in_channels)
        self.decoder = ConvAE1D.Decoder1D(self.latent_dim)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        z = self.encoder(x)
        return self.decoder(z)


def reconstruction_loss(
    recon: torch.Tensor,
    target: torch.Tensor,
    mask: torch.Tensor,
    lambda_obs: float = LAMBDA_OBS,
) -> torch.Tensor:
    """
    Mask is 1 where the input was corrupted (flatlined to zero).
    The model does not receive the mask; we use it only to weight the loss.
    """
    # recon/target: (B, 1, L); mask: (B, L) or (L,)
    if mask.dim() == 1:
        mask = mask.unsqueeze(0).expand(recon.shape[0], -1)
    m = mask.to(recon.dtype).unsqueeze(1)  # (B, 1, L)
    sq = (recon - target).pow(2)

    masked_sum = (sq * m).sum()
    masked_den = m.sum().clamp_min(1.0)
    masked_mse = masked_sum / masked_den

    if lambda_obs <= 0:
        return masked_mse

    obs = 1.0 - m
    obs_sum = (sq * obs).sum()
    obs_den = obs.sum().clamp_min(1.0)
    obs_mse = obs_sum / obs_den
    return masked_mse + float(lambda_obs) * obs_mse


def save_trained_model(model: nn.Module, path: str | Path, *, mode: str) -> None:
    payload = {
        "format": "deepflow.impute_model.ae.checkpoint",
        "version": 1,
        "model_class": "ConvAE1D",
        "model_kwargs": {"latent_dim": LATENT_DIM, "in_channels": 2},
        "sample_len": SAMPLE_LEN,
        "signal_name": str(mode),
        "state_dict": model.state_dict(),
    }
    torch.save(payload, str(path))
    print(f"Saved AE checkpoint to {path}")


def load_trained_model(
    path: str | Path,
    device: torch.device | None = None,
) -> Tuple[ConvAE1D, dict]:
    device = device or torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(str(path), map_location=device)
    model_kwargs = ckpt.get("model_kwargs") or {"latent_dim": LATENT_DIM, "in_channels": 2}
    model = ConvAE1D(**model_kwargs)
    model.load_state_dict(ckpt["state_dict"])
    model.to(device)
    model.eval()
    return model, ckpt


def train_model(
    model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    device: torch.device,
    *,
    lambda_obs: float = LAMBDA_OBS,
    patience: int = PATIENCE,
    plot_each_epoch: bool = PLOT_EVERY_EPOCH,
    plot_num_examples: int = PLOT_NUM_EXAMPLES,
    plot_dir: Path = PLOTS_DIR,
    plot_dataset: Dataset | None = None,
    checkpoint_path: Path | None = None,
    checkpoint_mode: str = MODE,
) -> None:
    optimizer = torch.optim.AdamW(model.parameters(), lr=LR)
    best_val = float("inf")
    best_state = None
    epochs_no_improve = 0

    for epoch in range(EPOCHS):
        # Make corruption stable within epoch but change between epochs.
        if hasattr(train_loader.dataset, "set_epoch"):
            train_loader.dataset.set_epoch(epoch, device=device)  # type: ignore[attr-defined]
        if hasattr(val_loader.dataset, "set_epoch"):
            val_loader.dataset.set_epoch(epoch, device=device)  # type: ignore[attr-defined]

        model.train()
        train_loss = 0.0
        for x_in, x_tgt, m in train_loader:
            x_in = x_in.to(device)
            x_tgt = x_tgt.to(device)
            m = m.to(device)

            optimizer.zero_grad(set_to_none=True)
            recon = model(x_in)
            r = reconstruction_loss(recon, x_tgt, m, lambda_obs=lambda_obs)
            loss = r
            loss.backward()
            optimizer.step()
            train_loss += float(loss.item())

        model.eval()
        val_loss = 0.0
        with torch.no_grad():
            for x_in, x_tgt, m in val_loader:
                x_in = x_in.to(device)
                x_tgt = x_tgt.to(device)
                m = m.to(device)
                recon = model(x_in)
                r = reconstruction_loss(recon, x_tgt, m, lambda_obs=lambda_obs)
                loss = r
                val_loss += float(loss.item())

        print(f"Epoch {epoch}: train={train_loss:.4f} val={val_loss:.4f}")

        if plot_each_epoch and plot_dataset is not None:
            plot_reconstructions(
                model=model,
                dataset=plot_dataset,
                device=device,
                epoch=epoch,
                num_examples=plot_num_examples,
                output_dir=plot_dir,
            )

        if val_loss < best_val:
            best_val = val_loss
            best_state = copy.deepcopy(model.state_dict())
            epochs_no_improve = 0
            if checkpoint_path is not None:
                save_trained_model(model, checkpoint_path, mode=checkpoint_mode)
        else:
            epochs_no_improve += 1
            if epochs_no_improve >= patience:
                print(f"Early stopping at epoch {epoch}")
                break

    if best_state is not None:
        model.load_state_dict(best_state)


@torch.no_grad()
def plot_reconstructions(
    model: nn.Module,
    dataset: Dataset,
    device: torch.device,
    epoch: int,
    num_examples: int = 4,
    output_dir: Path = PLOTS_DIR,
    seed: int = 12345,
) -> None:
    """
    Saves a single PNG per epoch showing (clean, corrupted, recon) for a few
    randomly chosen segments. Picks different segments each epoch.
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    model.eval()

    n = len(dataset)
    if n <= 0:
        return

    rng = np.random.default_rng(seed + epoch * 10_000)
    k = int(min(max(1, num_examples), n))
    indices = rng.choice(n, size=k, replace=False).tolist()

    fig, axes = plt.subplots(k, 1, figsize=(12, 3 * k), sharex=True)
    if k == 1:
        axes = [axes]

    for ax, idx in zip(axes, indices):
        x_in, x_tgt, m = dataset[idx]
        x_in_t = x_in.unsqueeze(0).to(device)  # (1,2,L)
        recon = model(x_in_t)

        clean = x_tgt.squeeze(0).cpu().numpy()
        corrupted = x_in[0].cpu().numpy()
        recon_np = recon.squeeze(0).squeeze(0).detach().cpu().numpy()
        mask = m.cpu().numpy().astype(bool)

        ax.plot(clean, label="clean", linewidth=1.0)
        ax.plot(corrupted, label="corrupted", linewidth=1.0, alpha=0.8)
        ax.plot(recon_np, label="recon", linewidth=1.0, alpha=0.9)
        if mask.any():
            ax.fill_between(
                np.arange(clean.shape[0]),
                clean.min(),
                clean.max(),
                where=mask,
                color="red",
                alpha=0.08,
                linewidth=0,
                label="corrupted region",
            )
        ax.set_title(f"epoch={epoch} idx={idx} corrupted_points={int(mask.sum())}")
        ax.legend(loc="upper right")

    fig.tight_layout()
    out_path = output_dir / f"recon_epoch_{epoch:03d}.png"
    fig.savefig(out_path)
    plt.close(fig)


def main() -> None:
    ckpt_path = CHECKPOINT_DIR / f"ae_{MODE}.pt"

    extractor = FolderExtractor(DATA_DIR)
    extractor.auto_annotate()
    good, anomalous = extractor.extract(MODE)
    extractor.load_data(good, anomalous)

    samples = build_good_samples(good + anomalous)
    if not samples:
        raise RuntimeError("No good samples available after loading data.")

    train_samples, val_samples = train_test_split(
        samples,
        test_size=0.2,
        random_state=42,
    )

    schedule = FlatlineSchedule()
    train_ds = CorruptedSegmentsDataset(train_samples, schedule=schedule, seed=42)
    val_ds = CorruptedSegmentsDataset(val_samples, schedule=schedule, seed=52)

    train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, drop_last=True)
    val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = ConvAE1D(latent_dim=LATENT_DIM, in_channels=2).to(device)
    train_model(
        model,
        train_loader,
        val_loader,
        device,
        plot_each_epoch=PLOT_EVERY_EPOCH,
        plot_num_examples=PLOT_NUM_EXAMPLES,
        plot_dir=PLOTS_DIR,
        plot_dataset=val_ds,
        checkpoint_path=ckpt_path,
        checkpoint_mode=MODE,
    )
    # Best checkpoint is already saved during training when val improves.


if __name__ == "__main__":
    main()

