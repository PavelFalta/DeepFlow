import json
import struct

import pytest
from fastapi.testclient import TestClient


torch = pytest.importorskip("torch")


def test_ws_bed_metadata_frame():
    from main import app

    client = TestClient(app)
    with client.websocket_connect("/ws/bed/fakebed?chunk_size=10") as ws:
        # First frame is metadata JSON
        meta = json.loads(ws.receive_text())
        assert meta["status"] == "ok"
        assert meta["bed_id"] == "fakebed"
        assert meta["dtype"] == "f32le"
        assert meta["order"] == ["raw_art", "raw_icp", "completed_art", "completed_icp"]


def test_binary_frame_layout_pack():
    # Unit-level verification of packing: 4 float32 per sample.
    from analysis.sessions import CompletedWindow
    from sockets.bed_stream import _pack_chunk

    import numpy as np

    L = 1000
    raw_art = np.zeros(L, dtype=np.float32)
    raw_icp = np.zeros(L, dtype=np.float32)
    completed_art = np.zeros(L, dtype=np.float32)
    completed_icp = np.zeros(L, dtype=np.float32)

    # Put distinct values in first 3 samples so ordering is testable.
    raw_art[:3] = [1.0, 2.0, 3.0]
    raw_icp[:3] = [10.0, 20.0, 30.0]
    completed_art[:3] = [100.0, 200.0, 300.0]
    completed_icp[:3] = [1000.0, 2000.0, 3000.0]

    w = CompletedWindow(
        seq=1,
        raw_art=raw_art,
        raw_icp=raw_icp,
        completed_art=completed_art,
        completed_icp=completed_icp,
    )

    payload = _pack_chunk(w=w, start=0, n=3)
    assert isinstance(payload, (bytes, bytearray))
    assert len(payload) == 3 * 4 * 4  # n * 4 floats * 4 bytes

    floats = struct.unpack("<" + "f" * 12, payload)
    # Sample 0
    assert floats[0:4] == (1.0, 10.0, 100.0, 1000.0)
    # Sample 1
    assert floats[4:8] == (2.0, 20.0, 200.0, 2000.0)
    # Sample 2
    assert floats[8:12] == (3.0, 30.0, 300.0, 3000.0)
