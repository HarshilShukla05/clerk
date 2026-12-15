"""GPU load test for faster-whisper: how many requests one GPU serves before latency degrades.

Usage (through uv, on the GPU machine):
    uv run --no-project --with faster-whisper --with "av<16" --with nvidia-cublas-cu12 \
        --with "nvidia-cudnn-cu12==9.*" python scripts/gpu_loadtest.py SPEECH_AUDIO [OUT_DIR]

SPEECH_AUDIO: a long recording of real speech (10+ minutes). The test cuts it into clips.

Env:
    LT_MODEL         default large-v3-turbo
    LT_LEVELS        concurrent requests per step, default 1,2,4,8,16
    LT_WORKERS       model workers (parallel decodes) to try, default 1,2,3
    LT_CLIP_SECONDS  length of one request, default 60 (a typical reel)
    LT_SLO_FACTOR    a step "degrades" when p95 latency > factor x the 1-request latency, default 2.5

Writes OUT_DIR/loadtest.json and OUT_DIR/loadtest.md.
"""
import glob
import json
import os
import statistics
import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

MODEL = os.environ.get("LT_MODEL", "large-v3-turbo")
LEVELS = [int(x) for x in os.environ.get("LT_LEVELS", "1,2,4,8,16").split(",")]
WORKERS = [int(x) for x in os.environ.get("LT_WORKERS", "1,2,3").split(",")]
CLIP = int(os.environ.get("LT_CLIP_SECONDS", "60"))
SLO = float(os.environ.get("LT_SLO_FACTOR", "2.5"))
COMPUTE = os.environ.get("LT_COMPUTE", "int8_float16")
SINGLE = os.environ.get("LT_SINGLE", "1") == "1"
BATCHES = [int(x) for x in os.environ.get("LT_BATCHES", "1,4,8,16").split(",")]


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, file=sys.stderr, flush=True)


def preload_cuda_libs() -> None:
    try:
        import nvidia
    except ImportError:
        return
    import ctypes

    for p in nvidia.__path__:
        for sub in ("cublas", "cudnn"):
            for lib in sorted(glob.glob(os.path.join(p, sub, "lib", "lib*.so*"))):
                try:
                    ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
                except OSError:
                    pass


# ---------- GPU monitor ----------
THROTTLE_BITS = {
    0x2: "sw_power_cap",
    0x4: "hw_slowdown",
    0x8: "sync_boost",
    0x20: "sw_thermal",
    0x40: "hw_thermal",
    0x80: "hw_power_brake",
}


class GpuMonitor:
    """Samples nvidia-smi every 250 ms. mark() starts a new window for one test step."""

    def __init__(self):
        self.samples = []
        self.lock = threading.Lock()
        self.proc = subprocess.Popen(
            ["nvidia-smi",
             "--query-gpu=memory.used,memory.total,utilization.gpu,temperature.gpu,power.draw,clocks.sm,clocks_throttle_reasons.active",
             "--format=csv,noheader,nounits", "-lms", "250"],
            stdout=subprocess.PIPE, text=True, bufsize=1,
        )
        threading.Thread(target=self._read, daemon=True).start()

    def _read(self):
        for line in self.proc.stdout:
            f = [x.strip() for x in line.split(",")]
            if len(f) < 7:
                continue
            try:
                s = {
                    "t": time.time(),
                    "mem": float(f[0]), "mem_total": float(f[1]), "util": float(f[2]), "temp": float(f[3]),
                    "power": float(f[4]) if f[4] not in ("[N/A]", "N/A") else None,
                    "sm_clock": float(f[5]), "throttle": int(f[6], 16) if f[6].startswith("0x") else 0,
                }
            except ValueError:
                continue
            with self.lock:
                self.samples.append(s)

    def window(self, t0, t1):
        with self.lock:
            w = [s for s in self.samples if t0 <= s["t"] <= t1]
        if not w:
            return {}
        reasons = set()
        for s in w:
            for bit, name in THROTTLE_BITS.items():
                if s["throttle"] & bit:
                    reasons.add(name)
        return {
            "gpu_mem_peak_mb": max(s["mem"] for s in w),
            "gpu_mem_total_mb": w[0]["mem_total"],
            "gpu_util_avg": round(statistics.mean(s["util"] for s in w), 1),
            "gpu_temp_max_c": max(s["temp"] for s in w),
            "sm_clock_min_mhz": min(s["sm_clock"] for s in w),
            "sm_clock_max_mhz": max(s["sm_clock"] for s in w),
            "gpu_throttle": sorted(reasons),
        }

    def stop(self):
        self.proc.terminate()


# ---------- helpers ----------
def cut_clips(src, out_dir, seconds, count):
    """Cut `count` clips of `seconds` from different parts of the recording (16 kHz mono WAV)."""
    total = float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src], text=True).strip())
    usable = max(1.0, total - seconds - 1)
    clips = []
    for i in range(count):
        start = (i * 37.0) % usable
        path = os.path.join(out_dir, f"clip_{seconds}_{i}.wav")
        if not os.path.exists(path):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.1f}", "-t", str(seconds), "-i", src,
                            "-ac", "1", "-ar", "16000", path], check=True)
        clips.append(path)
    return clips, total


def pct(values, p):
    v = sorted(values)
    if not v:
        return None
    k = (len(v) - 1) * p / 100
    lo, hi = int(k), min(int(k) + 1, len(v) - 1)
    return round(v[lo] + (v[hi] - v[lo]) * (k - lo), 2)


def transcribe(model, path, **kw):
    t0 = time.time()
    segments, info = model.transcribe(path, vad_filter=True, condition_on_previous_text=False, **kw)
    text = " ".join(s.text.strip() for s in segments)
    return time.time() - t0, text, info.language


def run_level(model, clips, n, mon, **kw):
    """Send n requests at the same moment and wait for all of them."""
    lat, errors = [], []
    t0 = time.time()

    def one(i):
        try:
            dt, _, _ = transcribe(model, clips[i % len(clips)], **kw)
            lat.append(dt)
        except Exception as e:  # noqa: BLE001 - we want every failure in the report
            errors.append(f"{type(e).__name__}: {str(e)[:200]}")

    with ThreadPoolExecutor(max_workers=n) as pool:
        list(pool.map(one, range(n)))
    wall = time.time() - t0
    r = {
        "concurrent": n,
        "ok": len(lat),
        "errors": errors[:3],
        "error_count": len(errors),
        "wall_s": round(wall, 2),
        "latency_p50_s": pct(lat, 50),
        "latency_p95_s": pct(lat, 95),
        "latency_max_s": round(max(lat), 2) if lat else None,
        "throughput_x_realtime": round(len(lat) * CLIP / wall, 1),
        "reels_per_minute": round(len(lat) / wall * 60, 1),
    }
    r.update(mon.window(t0, time.time()))
    return r


def main():
    src = sys.argv[1]
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "loadtest-out"
    os.makedirs(out_dir, exist_ok=True)
    preload_cuda_libs()
    import ctranslate2
    from faster_whisper import BatchedInferencePipeline, WhisperModel

    gpu = subprocess.check_output(["nvidia-smi", "--query-gpu=name,memory.total,driver_version,power.limit",
                                   "--format=csv,noheader"], text=True).strip()
    log("GPU:", gpu, "| CUDA devices:", ctranslate2.get_cuda_device_count())
    clips, total = cut_clips(src, out_dir, CLIP, max(LEVELS))
    long_clips, _ = cut_clips(src, out_dir, min(600, int(total) - 2), 1)
    long_len = min(600, int(total) - 2)
    log(f"source {total:.0f} s, {len(clips)} clips of {CLIP} s, long clip {long_len} s")
    mon = GpuMonitor()
    time.sleep(1)
    report = {"gpu": gpu, "model": MODEL, "compute_type": COMPUTE, "clip_seconds": CLIP, "slo_factor": SLO, "single": [], "concurrency": [], "batched": []}

    # 1. One request at a time: compute type and beam size.
    for ct in (("float16", "int8_float16") if SINGLE else ()):
        try:
            t0 = time.time()
            m = WhisperModel(MODEL, device="cuda", compute_type=ct)
            load = time.time() - t0
            transcribe(m, clips[0])  # warm-up
            for beam in (5, 1):
                runs = []
                for i in range(3):
                    t0 = time.time()
                    dt, text, lang = transcribe(m, clips[i], beam_size=beam)
                    runs.append(dt)
                row = {"compute_type": ct, "beam_size": beam, "load_s": round(load, 1),
                       "latency_avg_s": round(statistics.mean(runs), 2), "x_realtime": round(CLIP / statistics.mean(runs), 1),
                       "sample_text": text[:160], "language": lang}
                row.update(mon.window(time.time() - sum(runs) - 1, time.time()))
                report["single"].append(row)
                log("single", json.dumps(row))
            del m
        except Exception as e:  # noqa: BLE001
            report["single"].append({"compute_type": ct, "error": f"{type(e).__name__}: {str(e)[:300]}"})
            log("single", ct, "FAILED", e)
        time.sleep(2)

    # 2. Many requests at once, with 1..3 parallel model workers (beam 5 = production setting).
    for w in WORKERS:
        try:
            m = WhisperModel(MODEL, device="cuda", compute_type=COMPUTE, num_workers=w)
            transcribe(m, clips[0])
        except Exception as e:  # noqa: BLE001
            report["concurrency"].append({"workers": w, "error": f"{type(e).__name__}: {str(e)[:300]}"})
            log("workers", w, "FAILED to load", e)
            continue
        base = None
        for n in LEVELS:
            r = run_level(m, clips, n, mon)
            r["workers"] = w
            if n == 1:
                base = r["latency_p95_s"]
            r["degraded"] = bool(r["error_count"]) or (base is not None and r["latency_p95_s"] is not None and r["latency_p95_s"] > SLO * base)
            report["concurrency"].append(r)
            log("level", json.dumps(r))
            if r["error_count"] == n:
                break
        del m
        time.sleep(2)

    # 3. One long video, batched pipeline (how fast a 10-minute video comes back).
    try:
        m = WhisperModel(MODEL, device="cuda", compute_type=COMPUTE)
        pipe = BatchedInferencePipeline(model=m)
        for bs in BATCHES:
            t0 = time.time()
            try:
                segs, _ = pipe.transcribe(long_clips[0], batch_size=bs, vad_filter=True)
                n = sum(1 for _ in segs)
                dt = time.time() - t0
                row = {"batch_size": bs, "audio_s": long_len, "wall_s": round(dt, 1), "x_realtime": round(long_len / dt, 1), "segments": n}
            except Exception as e:  # noqa: BLE001
                row = {"batch_size": bs, "error": f"{type(e).__name__}: {str(e)[:300]}"}
            row.update(mon.window(t0, time.time()))
            report["batched"].append(row)
            log("batched", json.dumps(row))
    except Exception as e:  # noqa: BLE001
        report["batched"].append({"error": f"{type(e).__name__}: {str(e)[:300]}"})
    mon.stop()

    # Summary: best setting that stays inside the latency target.
    good = [r for r in report["concurrency"] if "concurrent" in r and not r["degraded"]]
    best = max(good, key=lambda r: r["throughput_x_realtime"], default=None)
    peak = max((r for r in report["concurrency"] if "concurrent" in r), key=lambda r: r["throughput_x_realtime"], default=None)
    report["summary"] = {"best_within_slo": best, "peak_throughput": peak}

    with open(os.path.join(out_dir, "loadtest.json"), "w") as f:
        json.dump(report, f, indent=2)
    with open(os.path.join(out_dir, "loadtest.md"), "w") as f:
        f.write(render(report))
    print(render(report))


def render(r):
    L = [f"# GPU load test: {r['model']}", "", f"GPU: `{r['gpu']}`  ", f"One request = {r['clip_seconds']} s of speech.", ""]
    L += ["## One request at a time", "", "| compute | beam | latency | x realtime | GPU mem MB | throttle |", "|---|---|---|---|---|---|"]
    for s in r["single"]:
        if "error" in s:
            L.append(f"| {s['compute_type']} | - | error: {s['error'][:80]} | | | |")
        else:
            L.append(f"| {s['compute_type']} | {s['beam_size']} | {s['latency_avg_s']} s | {s['x_realtime']} | {s.get('gpu_mem_peak_mb')} | {', '.join(s.get('gpu_throttle') or []) or '-'} |")
    L += ["", f"## Many requests at once ({r.get('compute_type')}, beam 5). Degraded = errors or p95 > {r['slo_factor']} x the 1-request p95.", "",
          "| workers | at once | ok | p50 | p95 | max | reels/min | x realtime | GPU mem MB | util % | temp C | min SM MHz | throttle | degraded |",
          "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for c in r["concurrency"]:
        if "error" in c and "concurrent" not in c:
            L.append(f"| {c['workers']} | load error: {c['error'][:80]} |||||||||||||")
            continue
        L.append(f"| {c['workers']} | {c['concurrent']} | {c['ok']} | {c['latency_p50_s']} | {c['latency_p95_s']} | {c['latency_max_s']} | "
                 f"{c['reels_per_minute']} | {c['throughput_x_realtime']} | {c.get('gpu_mem_peak_mb')} | {c.get('gpu_util_avg')} | "
                 f"{c.get('gpu_temp_max_c')} | {c.get('sm_clock_min_mhz')} | {', '.join(c.get('gpu_throttle') or []) or '-'} | {'YES' if c['degraded'] else 'no'} |")
    L += ["", f"## One long video, batched pipeline ({r.get('compute_type')})", "", "| batch | audio s | wall s | x realtime | GPU mem MB | throttle |", "|---|---|---|---|---|---|"]
    for b in r["batched"]:
        if "error" in b:
            L.append(f"| {b.get('batch_size', '-')} | error: {b['error'][:100]} | | | | |")
        else:
            L.append(f"| {b['batch_size']} | {b['audio_s']} | {b['wall_s']} | {b['x_realtime']} | {b.get('gpu_mem_peak_mb')} | {', '.join(b.get('gpu_throttle') or []) or '-'} |")
    s = r["summary"]
    L += ["", "## Result", ""]
    if s["best_within_slo"]:
        b = s["best_within_slo"]
        L.append(f"- Best inside the latency target: {b['workers']} worker(s), {b['concurrent']} at once, "
                 f"{b['reels_per_minute']} reels/min, p95 {b['latency_p95_s']} s.")
    if s["peak_throughput"]:
        p = s["peak_throughput"]
        L.append(f"- Peak throughput: {p['reels_per_minute']} reels/min ({p['throughput_x_realtime']}x realtime) at "
                 f"{p['workers']} worker(s), {p['concurrent']} at once, p95 {p['latency_p95_s']} s.")
    return "\n".join(L) + "\n"


if __name__ == "__main__":
    main()
