"""
Analysis runtime pipeline.

This package contains the real-time streaming inference pipeline used by the
receiver websocket endpoints. It is designed to match the training-time
preprocessing and model semantics for consistency and performance.
"""

from .preprocess import WINDOW_LEN
from .registry import ModelRegistry
from .pipeline import run_window, WindowResult

