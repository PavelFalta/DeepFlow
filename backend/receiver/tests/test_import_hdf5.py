import io
import json
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient


torch = pytest.importorskip("torch")


class DummyRegistry:
    def masker_infer(self, signal_type: str, z: np.ndarray):
        _ = signal_type
        probs = np.zeros_like(z, dtype=np.float32)
        return 0.0, probs

    def imputer_infer(self, signal_type: str, corrupted_z: np.ndarray, hard_mask: np.ndarray) -> np.ndarray:
        _ = signal_type
        _ = hard_mask
        return corrupted_z.astype(np.float32, copy=False)


def _make_hdf5_bytes(*, n_samples: int = 3000) -> bytes:
    import h5py

    art = (80.0 + np.sin(np.linspace(0, 30, n_samples)) * 5.0).astype(np.float32)
    icp = (10.0 + np.cos(np.linspace(0, 30, n_samples)) * 1.5).astype(np.float32)

    # Create an in-memory HDF5 image.
    with h5py.File("mem.h5", "w", driver="core", backing_store=False) as hdf:
        waves = hdf.create_group("waves")
        waves.create_dataset("art", data=art, dtype=np.float32)
        waves.create_dataset("icp", data=icp, dtype=np.float32)
        return hdf.id.get_file_image()


def _read_sse_events(resp, *, timeout_s: float = 10.0):
    started = time.time()
    pending = []
    events = []

    for raw_line in resp.iter_lines(decode_unicode=True):
        if time.time() - started > timeout_s:
            break
        line = raw_line or ""
        if line.startswith(":"):
            continue
        if line == "":
            if pending:
                evt = None
                data = None
                for pl in pending:
                    if pl.startswith("event:"):
                        evt = pl.split(":", 1)[1].strip()
                    elif pl.startswith("data:"):
                        data = pl.split(":", 1)[1].strip()
                if evt:
                    payload = json.loads(data) if data else None
                    events.append((evt, payload))
                    if evt == "eof":
                        break
            pending = []
            continue
        pending.append(line)

    return events


def test_import_hdf5_sse_stream_and_result(monkeypatch):
    # Avoid loading real model checkpoints in tests.
    from analysis.registry import ModelRegistry

    monkeypatch.setattr(ModelRegistry, "load_all", lambda self: None)

    from main import app

    client = TestClient(app)

    # Replace registry with torch-free dummy so pipeline runs quickly.
    app.state.model_registry = DummyRegistry()

    payload = _make_hdf5_bytes(n_samples=3000)  # 3 windows @ 1000
    files = {"file": ("demo.hdf5", io.BytesIO(payload), "application/x-hdf5")}

    res = client.post("/import-hdf5", files=files)
    assert res.status_code == 200
    job = res.json()
    assert "job_id" in job
    job_id = job["job_id"]

    with client.stream("GET", f"/import-hdf5/{job_id}/events") as stream_resp:
        assert stream_resp.status_code == 200
        events = _read_sse_events(stream_resp, timeout_s=10.0)

    names = [e[0] for e in events]
    assert "meta" in names
    assert "progress" in names
    assert "partial" in names
    assert "final" in names
    assert "eof" in names

    final = next((p for (n, p) in events if n == "final"), None)
    assert final is not None
    assert final["job_id"] == job_id
    assert final["metrics"]["map_10s"]
    assert len(final["metrics"]["map_10s"]) == 3
    assert "cppopt" in final["metrics"]
    assert "poly2" in final["metrics"]["cppopt"]

    # Result endpoint should return the stored payload after completion.
    out = client.get(f"/import-hdf5/{job_id}/result")
    assert out.status_code == 200
    out_json = out.json()
    assert out_json["job_id"] == job_id
