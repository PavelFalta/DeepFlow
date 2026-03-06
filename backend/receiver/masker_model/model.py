from __future__ import annotations

from dataclasses import dataclass
import os
import copy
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
    train_test_split = None
from torch.utils.data import DataLoader, Dataset

from .loaderv2 import FolderExtractor, Segment

DATA_DIR = "/home/pavel/Downloads/data/"
MODE = "art"
SAMPLE_LEN = 1000
BATCH_SIZE = 32
EPOCHS = 100
LR = 1e-3
TOP_K = 400
LAMBDA_SPARSE = 0.001
LAMBDA_SMOOTH = 0.01
SIGMOID_TEMP = 2.0
POOL_BETA = 3.0
SMOOTH_KERNEL = 11
LOWPASS_WINDOW = 5
PATIENCE = 10
CHECKPOINT_PATH = "temporal_mil_model.pt"

@dataclass
class Sample:
    signal: np.ndarray
    label: int


def build_samples(segments: Iterable[Segment]) -> List[Sample]:
    samples: List[Sample] = []
    filtered_out_mean = 0
    filtered_out_length = 0
    for segment in segments:
        if segment.data is None or len(segment.data) == 0:
            continue
        signal = np.asarray(segment.data, dtype=np.float32)
        signal = np.nan_to_num(signal, nan=0.0, posinf=0.0, neginf=0.0)
        if float(signal.mean()) < 10.0:
            filtered_out_mean += 1
            continue
        if signal.shape[0] != SAMPLE_LEN:
            filtered_out_length += 1
            continue
        mean = float(signal.mean())
        std = float(signal.std())
        if std > 0:
            signal = (signal - mean) / (std + 1e-6)
        samples.append(Sample(signal=signal, label=int(segment.anomalous)))
    print(f"Filtered out segments (mean < 10): {filtered_out_mean}")
    print(f"Filtered out segments (length != {SAMPLE_LEN}): {filtered_out_length}")
    return samples


class SegmentsDataset(Dataset):
    def __init__(self, samples: Sequence[Sample]):
        self.samples = samples

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> Tuple[torch.Tensor, torch.Tensor]:
        sample = self.samples[idx]
        signal = torch.from_numpy(sample.signal).unsqueeze(0)
        label = torch.tensor(sample.label, dtype=torch.float32)
        return signal, label


class TemporalMILModel(nn.Module):
    def __init__(self, in_channels: int = 1) -> None:
        super().__init__()
        self.multi_scale = nn.ModuleList(
            [
                nn.Conv1d(in_channels, 32, kernel_size=7, padding=3),
                nn.Conv1d(in_channels, 32, kernel_size=15, padding=7),
                nn.Conv1d(in_channels, 32, kernel_size=31, padding=15),
            ]
        )
        self.encoder = nn.Sequential(
            nn.BatchNorm1d(96),
            nn.ReLU(),
            nn.Conv1d(96, 128, kernel_size=7, padding=3),
            nn.BatchNorm1d(128),
            nn.ReLU(),
            nn.Conv1d(128, 128, kernel_size=7, padding=3),
            nn.BatchNorm1d(128),
            nn.ReLU(),
        )
        self.classifier = nn.Conv1d(128, 1, kernel_size=1)

    def forward(
        self,
        x: torch.Tensor,
        sigmoid_temp: float = SIGMOID_TEMP,
        pool_beta: float = POOL_BETA,
    ) -> Tuple[torch.Tensor, torch.Tensor]:
        multi_scale = [conv(x) for conv in self.multi_scale]
        features = torch.cat(multi_scale, dim=1)
        features = self.encoder(features)
        logits = self.classifier(features).squeeze(1)
        probs = torch.sigmoid(logits / sigmoid_temp)
        alpha = torch.softmax(probs * pool_beta, dim=1)
        segment_pred = torch.sum(alpha * probs, dim=1)
        return segment_pred, probs


def save_trained_model(model: nn.Module, path: str) -> None:
    """
    Saves a pickled checkpoint via torch.save (pickle under the hood).

    We store state_dict (recommended for PyTorch) plus the minimal metadata
    needed to reproduce inference-time preprocessing and model init.
    """
    payload = {
        "format": "deepflow.masker_model.checkpoint",
        "version": 1,
        "model_class": "TemporalMILModel",
        "model_kwargs": {"in_channels": 1},
        "sample_len": SAMPLE_LEN,
        "sigmoid_temp": SIGMOID_TEMP,
        "pool_beta": POOL_BETA,
        "state_dict": model.state_dict(),
    }
    torch.save(payload, path)
    print(f"Saved trained model checkpoint to {path}")


def load_trained_model(
    path: str,
    device: torch.device | None = None,
) -> Tuple[TemporalMILModel, dict]:
    device = device or torch.device("cuda" if torch.cuda.is_available() else "cpu")
    ckpt = torch.load(path, map_location=device)
    model_kwargs = ckpt.get("model_kwargs") or {"in_channels": 1}
    model = TemporalMILModel(**model_kwargs)
    model.load_state_dict(ckpt["state_dict"])
    model.to(device)
    model.eval()
    return model, ckpt


def smoothness_penalty(mask: torch.Tensor) -> torch.Tensor:
    return torch.mean((mask[:, 2:] - 2 * mask[:, 1:-1] + mask[:, :-2]) ** 2)


def smooth_mask(mask: np.ndarray, kernel_size: int = SMOOTH_KERNEL) -> np.ndarray:
    kernel = np.ones(kernel_size, dtype=np.float32) / float(kernel_size)
    return np.convolve(mask, kernel, mode="same")


def mil_loss(
    segment_pred: torch.Tensor,
    segment_label: torch.Tensor,
    mask_probs: torch.Tensor,
    lambda_sparse: float = LAMBDA_SPARSE,
    lambda_smooth: float = LAMBDA_SMOOTH,
) -> torch.Tensor:
    bce = F.binary_cross_entropy(segment_pred, segment_label.float())
    sparsity = mask_probs.mean()
    loss = bce + lambda_sparse * sparsity
    if lambda_smooth > 0:
        loss = loss + lambda_smooth * smoothness_penalty(mask_probs)
    return loss


def train_model(
    model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    device: torch.device,
    patience: int = PATIENCE,
) -> None:
    optimizer = torch.optim.Adam(model.parameters(), lr=LR)
    best_val = float("inf")
    best_state = None
    epochs_no_improve = 0
    for epoch in range(EPOCHS):
        model.train()
        total_loss = 0.0
        for signals, labels in train_loader:
            signals = signals.to(device)
            labels = labels.to(device)
            optimizer.zero_grad()
            segment_pred, mask_probs = model(signals)
            loss = mil_loss(segment_pred, labels, mask_probs)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())

        model.eval()
        val_loss = 0.0
        with torch.no_grad():
            for signals, labels in val_loader:
                signals = signals.to(device)
                labels = labels.to(device)
                segment_pred, mask_probs = model(signals)
                loss = mil_loss(segment_pred, labels, mask_probs)
                val_loss += float(loss.item())

        print(f"Epoch {epoch}: train={total_loss:.4f} val={val_loss:.4f}")

        if val_loss < best_val:
            best_val = val_loss
            best_state = copy.deepcopy(model.state_dict())
            epochs_no_improve = 0
        else:
            epochs_no_improve += 1
            if epochs_no_improve >= patience:
                print(f"Early stopping at epoch {epoch}")
                break

    if best_state is not None:
        model.load_state_dict(best_state)


def plot_localization(
    model: nn.Module,
    dataset: Dataset,
    device: torch.device,
    num_examples: int = 5,
    output_dir: str = "plots",
) -> None:
    model.eval()
    os.makedirs(output_dir, exist_ok=True)

    anomalous_indices = [i for i, sample in enumerate(dataset.samples) if sample.label == 1]
    normal_indices = [i for i, sample in enumerate(dataset.samples) if sample.label == 0]

    if not anomalous_indices and not normal_indices:
        return

    if not anomalous_indices:
        anomalous_indices = normal_indices[:num_examples]
    else:
        anomalous_indices = anomalous_indices[:num_examples]

    if not normal_indices:
        normal_indices = anomalous_indices[:num_examples]
    else:
        normal_indices = normal_indices[: len(anomalous_indices)]

    indices = []
    for anomalous_idx, normal_idx in zip(anomalous_indices, normal_indices):
        indices.extend([anomalous_idx, normal_idx])

    with torch.no_grad():
        for plot_idx, idx in enumerate(indices):
            signal, label = dataset[idx]
            signal_tensor = signal.unsqueeze(0).to(device)
            segment_pred, mask_probs = model(signal_tensor)

            mask = mask_probs.squeeze().cpu().numpy()
            signal_np = signal.squeeze().cpu().numpy()
            mask = smooth_mask(mask, kernel_size=SMOOTH_KERNEL)
            predicted_anomalous = segment_pred.item() >= 0.5
            mask_color = "red" if predicted_anomalous else "green"
            mask_max = float(mask.max())

            plt.figure(figsize=(12, 4))
            plt.plot(signal_np, label="Signal")
            mask_norm = (mask - mask.min()) / (mask.max() - mask.min() + 1e-8)
            mask_scaled = mask_norm * (signal_np.max() - signal_np.min()) + signal_np.min()
            plt.plot(
                mask_scaled,
                alpha=0.7,
                color=mask_color,
                label=f"Mask max={mask_max:.3f}",
            )
            plt.title(f"True label: {int(label.item())} | Pred: {segment_pred.item():.3f}")
            plt.legend(loc="upper right")
            plot_path = os.path.join(output_dir, f"sample_{plot_idx:03d}_label_{int(label.item())}.png")
            plt.tight_layout()
            plt.savefig(plot_path)
            plt.close()


def main() -> None:
    extractor = FolderExtractor(DATA_DIR)
    extractor.auto_annotate()
    good, anomalous = extractor.extract(MODE)
    extractor.load_data(good, anomalous)

    samples = build_samples(good + anomalous)
    if not samples:
        raise RuntimeError("No samples available after loading data.")

    labels = [sample.label for sample in samples]
    train_samples, val_samples = train_test_split(
        samples,
        test_size=0.2,
        random_state=42,
        stratify=labels,
    )

    train_dataset = SegmentsDataset(train_samples)
    val_dataset = SegmentsDataset(val_samples)
    train_loader = DataLoader(train_dataset, batch_size=BATCH_SIZE, shuffle=True)
    val_loader = DataLoader(val_dataset, batch_size=BATCH_SIZE, shuffle=False)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model = TemporalMILModel().to(device)

    train_model(model, train_loader, val_loader, device)
    save_trained_model(model, CHECKPOINT_PATH)
    plot_localization(model, val_dataset, device, num_examples=500, output_dir="plots")


if __name__ == "__main__":
    main()