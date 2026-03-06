from typing import Dict, Any
import numpy as np
import torch
import os
from .base import BaseAnalyzer
from masker_model.model import load_trained_model

class MaskerAnalyzer(BaseAnalyzer):
    def __init__(self, window_size: int = 1000, checkpoint_name: str = "temporal_mil_model.pt", signal_type: str = "icp"):
        super().__init__(window_size, signal_type=signal_type)
        
        # Determine the path to the model checkpoint
        current_dir = os.path.dirname(os.path.abspath(__file__))
        checkpoint_path = os.path.join(current_dir, "..", "masker_model", checkpoint_name)
        self.checkpoint_name = checkpoint_name
        
        # Load the model
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        try:
            self.model, self.ckpt = load_trained_model(checkpoint_path, device=self.device)
            self.sigmoid_temp = float(self.ckpt.get("sigmoid_temp", 2.0))
            self.pool_beta = float(self.ckpt.get("pool_beta", 3.0))
            self.model_loaded = True
        except Exception as e:
            print(f"Error loading masker model {checkpoint_name}: {e}")
            self.model_loaded = False

    def analyze(self) -> Dict[str, Any]:
        if not self.model_loaded:
            return {"anomaly": False, "reason": "Model not loaded", "status": "error"}

        if len(self.buffer) < self.window_size:
            return {"anomaly": False, "reason": "Not enough data yet", "status": "buffering"}

        # Prepare signal
        signal = np.asarray(self.buffer, dtype=np.float32)
        signal = np.nan_to_num(signal, nan=0.0, posinf=0.0, neginf=0.0)
        
        # We already have mean/std from process() but we can use them for normalization
        mean = self.mean
        std = self.std
        
        # Normalize for model
        signal_norm = (signal - mean) / (std + 1e-6)
            
        # Run inference
        with torch.no_grad():
            x = torch.from_numpy(signal_norm).unsqueeze(0).unsqueeze(0).to(self.device)
            segment_pred, mask_probs = self.model(x, sigmoid_temp=self.sigmoid_temp, pool_beta=self.pool_beta)
            
            score = float(segment_pred.item())
            # Get the confidence for the MOST RECENT point in the window
            # mask_probs has shape (batch, seq_len) after squeeze(1) in model.py
            latest_mask_val = float(mask_probs[0, -1].item())
            
        # "Reverse normalization" for the mask to put it back in signal units (mean + std*val)
        # This allows the frontend to plot the mask on the same scale as the ICP
        mask_in_signal_units = (latest_mask_val * std) + mean

        return {
            "anomaly": score > 0.5,
            "anomaly_score": score,
            "mask_value": latest_mask_val,
            "mask_probs": mask_probs.squeeze(0).squeeze(0).cpu().numpy(),
            "mask_denorm": mask_in_signal_units,
            "mean": mean,
            "std": std,
            "status": "processing"
        }
