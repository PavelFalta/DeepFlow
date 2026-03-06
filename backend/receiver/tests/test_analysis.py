import numpy as np

import pytest


torch = pytest.importorskip("torch")


def test_znorm_roundtrip():
    from analysis.preprocess import inv_z_norm_window, sanitize_signal, z_norm_window

    x = np.linspace(10.0, 50.0, 1000, dtype=np.float32)
    x = sanitize_signal(x)
    z, stats = z_norm_window(x)
    x2 = inv_z_norm_window(z, stats)

    assert x2.shape == x.shape
    assert np.allclose(x2, x, atol=1e-3)


def test_hard_mask_threshold():
    from analysis.preprocess import hard_mask_from_probs

    probs = np.array([0.0, 0.49, 0.5, 0.5001, 1.0], dtype=np.float32)
    m = hard_mask_from_probs(probs, threshold=0.5)
    assert m.dtype == np.bool_
    assert m.tolist() == [False, False, False, True, True]
