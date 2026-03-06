import argparse
import asyncio
import json
import statistics
import time

import websockets


def _pct(values: list[float], p: float) -> float:
    if not values:
        return float("nan")
    s = sorted(values)
    if len(s) == 1:
        return s[0]
    k = (len(s) - 1) * p
    f = int(k)
    c = min(f + 1, len(s) - 1)
    if f == c:
        return s[f]
    return s[f] + (s[c] - s[f]) * (k - f)


async def measure(url: str, seconds: float, warmup: float) -> int:
    t0 = time.perf_counter()
    last_t = None
    last_seq = None
    gaps = 0
    intervals_ms: list[float] = []
    count = 0
    first_record_t = None
    last_record_t = None

    async with websockets.connect(url, ping_interval=None) as ws:
        while True:
            now = time.perf_counter()
            if now - t0 >= seconds + warmup:
                break

            raw = await ws.recv()
            recv_t = time.perf_counter()

            try:
                msg = json.loads(raw)
            except Exception:
                continue

            seq = msg.get("seq")
            if isinstance(seq, int) and last_seq is not None and seq != last_seq + 1:
                gaps += max(0, seq - last_seq - 1)
            if isinstance(seq, int):
                last_seq = seq

            if last_t is not None:
                dt_ms = (recv_t - last_t) * 1000.0
                if recv_t - t0 >= warmup:
                    if first_record_t is None:
                        first_record_t = recv_t
                    intervals_ms.append(dt_ms)
                    count += 1
                    last_record_t = recv_t
            last_t = recv_t

    if not intervals_ms:
        print("No intervals recorded (no messages after warmup).")
        return 2

    elapsed_s = seconds
    if first_record_t is not None and last_record_t is not None and last_record_t > first_record_t:
        elapsed_s = last_record_t - first_record_t
    hz = count / max(1e-9, elapsed_s)
    mean_ms = statistics.mean(intervals_ms)
    p50 = _pct(intervals_ms, 0.50)
    p90 = _pct(intervals_ms, 0.90)
    p99 = _pct(intervals_ms, 0.99)
    mn = min(intervals_ms)
    mx = max(intervals_ms)

    print(f"url: {url}")
    print(f"window_s: {seconds:.2f} (warmup_s={warmup:.2f})")
    print(f"measured_elapsed_s: {elapsed_s:.2f}")
    print(f"samples: {count}")
    print(f"rate_hz: {hz:.2f}")
    print(f"interval_ms: mean={mean_ms:.2f} p50={p50:.2f} p90={p90:.2f} p99={p99:.2f} min={mn:.2f} max={mx:.2f}")
    if gaps:
        print(f"seq_gaps: {gaps} (missing messages detected by seq jumps)")

    # Non-zero exit when far from 100Hz to make it obvious in CI/scripts.
    if hz < 90.0:
        return 3
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Measure DeepFlow receiver websocket message rate.")
    ap.add_argument("--url", required=True, help="WebSocket URL, e.g. ws://localhost:8000/ws/bed-analysis/<bed_id>")
    ap.add_argument("--seconds", type=float, default=10.0, help="Measurement window (excluding warmup).")
    ap.add_argument("--warmup", type=float, default=2.0, help="Warmup time before recording intervals.")
    args = ap.parse_args()

    return asyncio.run(measure(args.url, args.seconds, args.warmup))


if __name__ == "__main__":
    raise SystemExit(main())

