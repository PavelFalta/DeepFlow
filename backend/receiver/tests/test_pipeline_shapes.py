import numpy as np


class DummyRegistry:
    """
    Torch-free registry to test pipeline logic deterministically.
    """

    def masker_infer(self, signal_type: str, z: np.ndarray):
        _ = signal_type
        # Mask exactly indices 100..199
        probs = np.zeros_like(z, dtype=np.float32)
        probs[100:200] = 0.9
        return 1.0, probs

    def imputer_infer(self, signal_type: str, corrupted_z: np.ndarray, hard_mask: np.ndarray) -> np.ndarray:
        _ = signal_type
        _ = hard_mask
        # "Reconstruct" by adding +1 in normalized space everywhere
        return (corrupted_z + 1.0).astype(np.float32, copy=False)


def test_only_masked_points_replaced():
    from analysis.pipeline import _process_one_signal

    raw = np.linspace(20.0, 40.0, 1000, dtype=np.float32)
    res = _process_one_signal(signal_type="art", raw=raw, registry=DummyRegistry(), mask_threshold=0.5)

    assert res.raw.shape == (1000,)
    assert res.completed.shape == (1000,)
    assert res.hard_mask.shape == (1000,)

    # Unmasked points should equal raw (within float tolerance)
    unmasked = ~res.hard_mask
    assert np.allclose(res.completed[unmasked], res.raw[unmasked], atol=1e-4)

    # Masked points should differ (our dummy recon adds +1 in z-space)
    masked = res.hard_mask
    assert masked.sum() == 100
    assert np.mean(np.abs(res.completed[masked] - res.raw[masked])) > 0.01

