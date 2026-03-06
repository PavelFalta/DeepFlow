from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass
from typing import Any, Dict, Optional

import numpy as np
import websockets

from core.logger import get_logger
from analysis.preprocess import WINDOW_LEN
from analysis.pipeline import run_window
from analysis.registry import ModelRegistry


logger = get_logger("analysis.sessions")


@dataclass(frozen=True)
class RawWindow:
    seq: int
    art: np.ndarray  # (L,) float32
    icp: np.ndarray  # (L,) float32


@dataclass(frozen=True)
class CompletedWindow:
    seq: int
    raw_art: np.ndarray        # (L,)
    raw_icp: np.ndarray        # (L,)
    completed_art: np.ndarray  # (L,)
    completed_icp: np.ndarray  # (L,)


class BedSession:
    """
    One simon ingest + one inference worker per bed_id.
    Fanout to multiple frontend subscribers via per-subscriber queues.
    """

    def __init__(
        self,
        *,
        bed_id: str,
        simon_ws_url: str,
        registry: ModelRegistry,
        sample_rate_hz: float = 100.0,
        in_queue_max: int = 2,
    ) -> None:
        self.bed_id = str(bed_id)
        self.simon_ws_url = str(simon_ws_url)
        self.registry = registry
        self.sample_rate_hz = float(sample_rate_hz)

        self._stop = asyncio.Event()
        self._ingest_task: asyncio.Task | None = None
        self._proc_task: asyncio.Task | None = None

        self._in_q: asyncio.Queue[RawWindow] = asyncio.Queue(maxsize=int(in_queue_max))
        self._subscribers: dict[int, asyncio.Queue[CompletedWindow]] = {}
        self._sub_id = 0

        self._seq = 0

    def start(self) -> None:
        if self._ingest_task or self._proc_task:
            return
        self._ingest_task = asyncio.create_task(self._ingest_loop(), name=f"bed_ingest:{self.bed_id}")
        self._proc_task = asyncio.create_task(self._process_loop(), name=f"bed_process:{self.bed_id}")

    async def stop(self) -> None:
        self._stop.set()
        tasks = [t for t in [self._ingest_task, self._proc_task] if t is not None]
        for t in tasks:
            t.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        self._ingest_task = None
        self._proc_task = None

        # Drain subscribers
        self._subscribers.clear()

    def subscriber_count(self) -> int:
        return len(self._subscribers)

    def subscribe(self) -> tuple[int, asyncio.Queue[CompletedWindow]]:
        self._sub_id += 1
        sid = self._sub_id
        q: asyncio.Queue[CompletedWindow] = asyncio.Queue(maxsize=1)  # last-window wins
        self._subscribers[sid] = q
        return sid, q

    def unsubscribe(self, sid: int) -> None:
        self._subscribers.pop(int(sid), None)

    def _broadcast_window(self, w: CompletedWindow) -> None:
        # Fanout with drop-oldest semantics per subscriber.
        for sid, q in list(self._subscribers.items()):
            try:
                if q.full():
                    _ = q.get_nowait()
                q.put_nowait(w)
            except Exception:
                # If subscriber queue is broken, drop it.
                self._subscribers.pop(sid, None)

    async def _put_in_q_drop_oldest(self, w: RawWindow) -> None:
        if not self._in_q.full():
            await self._in_q.put(w)
            return
        try:
            _ = self._in_q.get_nowait()
        except Exception:
            pass
        await self._in_q.put(w)

    async def _ingest_loop(self) -> None:
        """
        Connect to simon and build 10s aligned windows of art+icp.
        """
        backoff = 0.2
        max_backoff = 5.0

        # Preallocated buffers
        art_buf = np.zeros(WINDOW_LEN, dtype=np.float32)
        icp_buf = np.zeros(WINDOW_LEN, dtype=np.float32)
        idx = 0

        while not self._stop.is_set():
            try:
                logger.info(f"[{self.bed_id}] Connecting to simon {self.simon_ws_url}")
                async with websockets.connect(self.simon_ws_url, ping_interval=20, ping_timeout=20) as ws:
                    backoff = 0.2
                    while not self._stop.is_set():
                        msg = await ws.recv()
                        if isinstance(msg, (bytes, bytearray)):
                            # Not expected; ignore
                            continue
                        obj = json.loads(msg)
                        art = float(obj.get("art"))
                        icp = float(obj.get("icp"))

                        art_buf[idx] = art
                        icp_buf[idx] = icp
                        idx += 1

                        if idx >= WINDOW_LEN:
                            self._seq += 1
                            w = RawWindow(
                                seq=self._seq,
                                art=art_buf.copy(),
                                icp=icp_buf.copy(),
                            )
                            idx = 0
                            await self._put_in_q_drop_oldest(w)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"[{self.bed_id}] simon ingest error: {e}")
                await asyncio.sleep(backoff)
                backoff = min(max_backoff, backoff * 2.0)

    async def _process_loop(self) -> None:
        """
        Run inference per window and broadcast results.
        """
        while not self._stop.is_set():
            try:
                w = await self._in_q.get()
                t0 = time.perf_counter()
                art_res, icp_res = run_window(
                    raw_art=w.art,
                    raw_icp=w.icp,
                    registry=self.registry,
                    mask_threshold=0.5,
                )
                out = CompletedWindow(
                    seq=w.seq,
                    raw_art=art_res.raw,
                    raw_icp=icp_res.raw,
                    completed_art=art_res.completed,
                    completed_icp=icp_res.completed,
                )
                self._broadcast_window(out)
                dt_ms = (time.perf_counter() - t0) * 1000.0
                if dt_ms > 250.0:
                    logger.warning(f"[{self.bed_id}] slow window inference: {dt_ms:.1f}ms")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"[{self.bed_id}] processing error: {e}")
                await asyncio.sleep(0.05)


class BedSessionManager:
    def __init__(self, *, registry: ModelRegistry, simon_base_ws_url: str) -> None:
        self.registry = registry
        self.simon_base_ws_url = simon_base_ws_url.rstrip("/")
        self._sessions: dict[str, BedSession] = {}
        self._lock = asyncio.Lock()

    def _simon_ws_url(self, bed_id: str) -> str:
        return f"{self.simon_base_ws_url}/pick-bed/{bed_id}"

    async def get_or_create(self, bed_id: str) -> BedSession:
        bed_id = str(bed_id)
        async with self._lock:
            sess = self._sessions.get(bed_id)
            if sess is not None:
                return sess
            sess = BedSession(
                bed_id=bed_id,
                simon_ws_url=self._simon_ws_url(bed_id),
                registry=self.registry,
            )
            sess.start()
            self._sessions[bed_id] = sess
            return sess

    async def release_if_unused(self, bed_id: str) -> None:
        bed_id = str(bed_id)
        async with self._lock:
            sess = self._sessions.get(bed_id)
            if sess is None:
                return
            if sess.subscriber_count() > 0:
                return
            self._sessions.pop(bed_id, None)
        # Stop outside lock.
        try:
            await sess.stop()
        except Exception:
            pass

    async def shutdown(self) -> None:
        async with self._lock:
            sessions = list(self._sessions.values())
            self._sessions.clear()
        await asyncio.gather(*(s.stop() for s in sessions), return_exceptions=True)

