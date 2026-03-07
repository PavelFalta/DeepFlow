from __future__ import annotations

import asyncio
import json
import os
import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, Optional

import h5py
import numpy as np
from scipy.signal import find_peaks

from analysis.pipeline import run_window
from analysis.preprocess import WINDOW_LEN, sanitize_signal
from core.logger import get_logger
from functions.cppopt import calculate_cppopt_with_curve


logger = get_logger("analysis.import_jobs")


class ImportJobState(str, Enum):
    queued = "queued"
    running = "running"
    done = "done"
    error = "error"


def _sse(event: str, data: Dict[str, Any]) -> str:
    # SSE format: event + data + blank line
    safe = _json_sanitize(data)
    return f"event: {event}\ndata: {json.dumps(safe, ensure_ascii=False, allow_nan=False)}\n\n"


def _json_sanitize(x: Any) -> Any:
    """
    Convert NaN/Inf to None and make objects JSON-safe.

    Starlette's JSON rendering rejects NaN/Inf; this keeps SSE + /result compliant.
    """
    if x is None:
        return None
    if isinstance(x, (str, bool, int)):
        return x
    if isinstance(x, float):
        return x if np.isfinite(x) else None
    if isinstance(x, (np.floating,)):
        v = float(x)
        return v if np.isfinite(v) else None
    if isinstance(x, (list, tuple)):
        return [_json_sanitize(v) for v in x]
    if isinstance(x, dict):
        return {str(k): _json_sanitize(v) for k, v in x.items()}
    if isinstance(x, np.ndarray):
        return _json_sanitize(x.tolist())
    # Fallback: best-effort string
    return str(x)


def _corrcoef_1d(x: np.ndarray, y: np.ndarray) -> float:
    """
    Pearson correlation for 1D vectors; returns NaN when undefined.
    """
    x = np.asarray(x, dtype=np.float64)
    y = np.asarray(y, dtype=np.float64)
    if x.size != y.size or x.size < 2:
        return float("nan")
    x0 = x - x.mean()
    y0 = y - y.mean()
    sx = float(np.sqrt(np.mean(x0 * x0)))
    sy = float(np.sqrt(np.mean(y0 * y0)))
    if sx <= 0 or sy <= 0:
        return float("nan")
    return float(np.mean(x0 * y0) / (sx * sy))


def _pick_wave(hdf: h5py.File, name: str) -> h5py.Dataset:
    """
    Find waves/{name} dataset case-insensitively.
    """
    waves = hdf.get("waves")
    if waves is None:
        raise KeyError("Missing HDF5 group 'waves'")
    # Exact first
    ds = waves.get(name)
    if ds is not None:
        return ds
    # Case-insensitive
    lname = name.lower()
    for k in waves.keys():
        if str(k).lower() == lname:
            ds2 = waves.get(k)
            if ds2 is not None:
                return ds2
    raise KeyError(f"Missing dataset waves/{name}")


@dataclass
class ImportJob:
    id: str
    tmp_path: str
    filename: str
    created_at: float = field(default_factory=lambda: time.time())
    state: ImportJobState = ImportJobState.queued
    processed_windows: int = 0
    total_windows: int = 0
    error: str = ""
    result: Optional[Dict[str, Any]] = None
    event_q: asyncio.Queue[str] = field(default_factory=lambda: asyncio.Queue(maxsize=256))
    _loop: Optional[asyncio.AbstractEventLoop] = None

    def attach_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def emit(self, event: str, data: Dict[str, Any]) -> None:
        payload = _sse(event, data)
        loop = self._loop
        if loop is None:
            return
        try:
            def _enqueue() -> None:
                try:
                    # If the queue is backed up, drop older progress/partial events first.
                    # For terminal events, flush the queue so the frontend reliably sees them.
                    is_terminal = event in {"final", "error", "eof"}
                    if is_terminal:
                        while not self.event_q.empty():
                            _ = self.event_q.get_nowait()
                    elif self.event_q.full():
                        _ = self.event_q.get_nowait()
                    self.event_q.put_nowait(payload)
                except Exception:
                    pass

            loop.call_soon_threadsafe(_enqueue)
        except Exception:
            pass

    def emit_done(self) -> None:
        self.emit("done", {"job_id": self.id})

    def emit_error(self, msg: str) -> None:
        self.emit("error", {"job_id": self.id, "message": msg})


class ImportJobManager:
    """
    In-memory job manager.
    - Jobs are processed in background threads to avoid blocking the event loop.
    - SSE endpoint reads job.event_q.
    """

    def __init__(self) -> None:
        self._jobs: Dict[str, ImportJob] = {}
        self._lock = asyncio.Lock()

    async def create_job(self, *, tmp_path: str, filename: str) -> ImportJob:
        jid = uuid.uuid4().hex
        job = ImportJob(id=jid, tmp_path=str(tmp_path), filename=str(filename))
        async with self._lock:
            self._jobs[jid] = job
        return job

    async def get(self, job_id: str) -> Optional[ImportJob]:
        async with self._lock:
            return self._jobs.get(str(job_id))

    async def cleanup(self, job_id: str) -> None:
        job: Optional[ImportJob]
        async with self._lock:
            job = self._jobs.pop(str(job_id), None)
        if job is None:
            return
        try:
            os.remove(job.tmp_path)
        except Exception:
            pass

    def start_processing(
        self,
        *,
        job: ImportJob,
        loop: asyncio.AbstractEventLoop,
        model_registry: Any,
        sample_rate_hz: float = 100.0,
    ) -> None:
        job.attach_loop(loop)
        # Background thread so we don't block the server loop.
        asyncio.create_task(asyncio.to_thread(self._run_job_sync, job, model_registry, float(sample_rate_hz)))

    def _run_job_sync(self, job: ImportJob, model_registry: Any, sample_rate_hz: float) -> None:
        job.state = ImportJobState.running
        t0 = time.time()
        try:
            file_size = 0
            try:
                file_size = int(os.path.getsize(job.tmp_path))
            except Exception:
                file_size = 0

            with h5py.File(job.tmp_path, "r") as hdf:
                art_ds = _pick_wave(hdf, "art")
                icp_ds = _pick_wave(hdf, "icp")

                n = int(min(len(art_ds), len(icp_ds)))
                total = n // WINDOW_LEN
                job.total_windows = int(total)

                meta = {
                    "job_id": job.id,
                    "filename": job.filename,
                    "file_size_bytes": file_size,
                    "sample_rate_hz": sample_rate_hz,
                    "window_len": WINDOW_LEN,
                    "total_windows": job.total_windows,
                }
                job.emit("meta", meta)

                map_10s: list[float] = []
                mean_icp_10s: list[float] = []
                cpp_10s: list[float] = []
                prx_10s: list[float] = []
                cpp_for_prx: list[float] = []
                hr_10s: list[float] = []
                sys_10s: list[float] = []
                dia_10s: list[float] = []

                last_emit = time.perf_counter()
                emit_every_s = 0.25  # cap SSE update rate to avoid queue overflow

                for wi in range(job.total_windows):
                    start = wi * WINDOW_LEN
                    end = start + WINDOW_LEN

                    art = np.asarray(art_ds[start:end], dtype=np.float32)
                    icp = np.asarray(icp_ds[start:end], dtype=np.float32)
                    # normalize missing markers and clip for runtime safety
                    art = np.where(art == -99999, np.nan, art)
                    icp = np.where(icp == -99999, np.nan, icp)
                    art = sanitize_signal(art)
                    icp = sanitize_signal(icp)

                    art_res, icp_res = run_window(raw_art=art, raw_icp=icp, registry=model_registry, mask_threshold=0.5)
                    art_c = art_res.completed
                    icp_c = icp_res.completed

                    map_v = float(np.mean(art_c))
                    icp_v = float(np.mean(icp_c))
                    cpp_v = float(map_v - icp_v)

                    map_10s.append(map_v)
                    mean_icp_10s.append(icp_v)
                    cpp_10s.append(cpp_v)

                    # Systolic / diastolic (robust percentiles per 10s window).
                    # Use percentiles rather than min/max to reduce sensitivity to spikes.
                    sys_v = float(np.percentile(art_c, 95))
                    dia_v = float(np.percentile(art_c, 5))
                    sys_10s.append(sys_v)
                    dia_10s.append(dia_v)

                    # Heart rate estimate (bpm) from ABP peaks within the 10s window.
                    # This is a simple offline estimate; returns NaN when not reliable.
                    try:
                        x = np.asarray(art_c, dtype=np.float64)
                        x = np.nan_to_num(x, nan=0.0, posinf=0.0, neginf=0.0)
                        fs = float(sample_rate_hz) if float(sample_rate_hz) > 0 else 100.0
                        min_dist = int(max(1, round(0.30 * fs)))  # >= 200 bpm rejection
                        std = float(np.std(x))
                        prom = max(1.0, 0.5 * std)
                        height = dia_v + 0.30 * max(0.0, sys_v - dia_v)
                        peaks, _ = find_peaks(x, distance=min_dist, prominence=prom, height=height)
                        if peaks is None or len(peaks) < 2:
                            hr_v = float("nan")
                        else:
                            hr_v = float(len(peaks) * (60.0 / 10.0))
                    except Exception:
                        hr_v = float("nan")
                    hr_10s.append(hr_v)

                    # PRx: correlation over a 5-minute window (30 * 10s points)
                    if len(map_10s) >= 30:
                        x = np.asarray(map_10s[-30:], dtype=np.float64)
                        y = np.asarray(mean_icp_10s[-30:], dtype=np.float64)
                        prx_v = _corrcoef_1d(x, y)
                        cpp_v_for_prx = float(np.mean(np.asarray(cpp_10s[-30:], dtype=np.float64)))
                    else:
                        prx_v = float("nan")
                        cpp_v_for_prx = float("nan")
                    prx_10s.append(float(prx_v))
                    cpp_for_prx.append(float(cpp_v_for_prx))

                    job.processed_windows = wi + 1
                    percent = 100.0 * job.processed_windows / max(1, job.total_windows)
                    now = time.perf_counter()
                    should_emit = (now - last_emit) >= emit_every_s or wi == 0 or wi == job.total_windows - 1
                    if should_emit:
                        last_emit = now
                        job.emit(
                            "progress",
                            {
                                "job_id": job.id,
                                "processed_windows": job.processed_windows,
                                "total_windows": job.total_windows,
                                "percent": percent,
                            },
                        )
                        job.emit(
                            "partial",
                            {
                                "job_id": job.id,
                                "window_index": wi,
                                "map_10s": map_v,
                                "mean_icp_10s": icp_v,
                                "cpp_10s": cpp_v,
                                "prx_10s": prx_v if np.isfinite(prx_v) else None,
                            },
                        )

                cppopt = calculate_cppopt_with_curve(
                    cpp_for_prx,
                    prx_10s,
                    min_bin_value=40.0,
                    max_bin_value=120.0,
                    bin_size=5.0,
                    min_bin_count_pct=0.02,
                    min_included_data_pct=0.5,
                    min_y_span=0.2,
                    enforce_y_min=-0.3,
                    enforce_y_max=0.6,
                    use_error_weighting=True,
                    use_fullfit_error=True,
                    strict=False,
                    points=160,
                )
                prx_json = [v if np.isfinite(v) else None for v in prx_10s]
                cpp_for_prx_json = [v if np.isfinite(v) else None for v in cpp_for_prx]
                hr_json = [v if np.isfinite(v) else None for v in hr_10s]
                sys_json = [v if np.isfinite(v) else None for v in sys_10s]
                dia_json = [v if np.isfinite(v) else None for v in dia_10s]

                job.result = _json_sanitize(
                    {
                    "job_id": job.id,
                    "filename": job.filename,
                    "sample_rate_hz": sample_rate_hz,
                    "window_len": WINDOW_LEN,
                    "total_windows": job.total_windows,
                    "metrics": {
                        "map_10s": map_10s,
                        "mean_icp_10s": mean_icp_10s,
                        "cpp_10s": cpp_10s,
                        "cpp_for_prx": cpp_for_prx_json,
                        "prx_10s": prx_json,
                        "hr_10s": hr_json,
                        "sys_10s": sys_json,
                        "dia_10s": dia_json,
                        "cppopt": cppopt,
                    },
                    "timing": {
                        "elapsed_s": time.time() - t0,
                    },
                }
                )

            job.state = ImportJobState.done
            job.emit("final", job.result or {})
            job.emit_done()
        except Exception as e:
            job.state = ImportJobState.error
            job.error = str(e)
            logger.error(f"import job failed id={job.id}: {e}")
            job.emit_error(job.error)
        finally:
            # Always signal end of stream for listeners.
            job.emit("eof", {"job_id": job.id})
            try:
                os.remove(job.tmp_path)
            except Exception:
                pass

