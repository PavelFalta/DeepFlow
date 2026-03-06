import torch
import numpy as np
import os
from typing import Dict, Any, List
from .base import BaseAnalyzer
from impute_model.model import load_trained_model

class ImputeAnalyzer(BaseAnalyzer):
    def __init__(self, window_size: int = 1000, checkpoint_name: str = "ae_icp.pt", signal_type: str = "icp"):
        super().__init__(window_size, signal_type=signal_type)
        
        current_dir = os.path.dirname(os.path.abspath(__file__))
        checkpoint_path = os.path.join(current_dir, "..", "impute_model", checkpoint_name)
        
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        try:
            self.model, self.ckpt = load_trained_model(checkpoint_path, device=self.device)
            self.model_loaded = True
        except Exception as e:
            print(f"Error loading impute model {checkpoint_name}: {e}")
            self.model_loaded = False

    def analyze(self) -> Dict[str, Any]:
        # This imputer is triggered manually by the manager passing a mask
        return {"status": "waiting_for_mask"}

    def impute(self, mask_probs: np.ndarray) -> Dict[str, Any]:
        if not self.model_loaded:
            return {"status": "error", "reason": "Model not loaded"}

        if len(self.buffer) < self.window_size:
            return {"status": "buffering"}

        # Prepare signal
        signal = np.asarray(self.buffer, dtype=np.float32)
        signal = np.nan_to_num(signal, nan=0.0, posinf=0.0, neginf=0.0)
        
        # Normalize
        mean = self.mean
        std = self.std
        signal_norm = (signal - mean) / (std + 1e-6)
        
        # Apply mask: mask_probs > 0.5 are set to 0 (corrupted)
        binary_mask = (mask_probs > 0.5).astype(np.float32)
        corrupted_signal = signal_norm.copy()
        corrupted_signal[binary_mask.astype(bool)] = 0.0
        
        # Prepare input [corrupted_signal, mask]
        x_in = torch.stack([
            torch.from_numpy(corrupted_signal),
            torch.from_numpy(binary_mask)
        ], dim=0).unsqueeze(0).to(self.device) # (1, 2, L)
        
        # Run inference
        with torch.no_grad():
            recon = self.model(x_in)
            recon_np = recon.squeeze(0).squeeze(0).cpu().numpy()
            
        # Denormalize
        completed_signal = (recon_np * std) + mean
        
        # The completed signal for ONLY the current point (most recent)
        latest_completed = float(completed_signal[-1])
        
        return {
            "completed_value": latest_completed,
            "status": "success"
        }
