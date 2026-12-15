"""Long-running speech-to-text worker for the Clerk fetch node.

Loads the model once, then reads one JSON job per line on stdin and writes one JSON result per line
on stdout. Jobs run one at a time: a load test on a GTX 1650 showed that one job already uses the
whole GPU (docs/gpu-loadtest-trinity.md).

    in:  {"id": "...", "path": "/tmp/x/audio.mp3", "lang": "en" | null}
    out: {"id": "...", "language": "en", "segments": [{"start", "end", "text"}], "seconds": 6.7}
         {"id": "...", "error": "..."}
    first line out: {"ready": true, "model": ..., "device": ..., "compute": ...}

Env: WHISPER_MODEL (large-v3-turbo), WHISPER_DEVICE (auto), WHISPER_COMPUTE_TYPE (auto = int8_float16 on GPU).
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from local_whisper import preload_cuda_libs  # noqa: E402


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    preload_cuda_libs()
    import ctranslate2
    from faster_whisper import WhisperModel

    model_name = os.environ.get("WHISPER_MODEL", "large-v3-turbo")
    device = os.environ.get("WHISPER_DEVICE", "auto")
    compute = os.environ.get("WHISPER_COMPUTE_TYPE", "auto")
    has_gpu = ctranslate2.get_cuda_device_count() > 0
    if compute == "auto" and device in ("auto", "cuda") and has_gpu:
        compute = "int8_float16"
    model = WhisperModel(model_name, device=device, compute_type=compute)
    emit({"ready": True, "model": model_name, "device": model.model.device, "compute": compute})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        job_id = None
        try:
            job = json.loads(line)
            job_id = job.get("id")
            t0 = time.time()
            segments, info = model.transcribe(
                job["path"], language=job.get("lang") or None, vad_filter=True, condition_on_previous_text=False
            )
            segs = [
                {"start": round(s.start, 2), "end": round(s.end, 2), "text": s.text.strip()}
                for s in segments
                if s.text.strip()
            ]
            emit({"id": job_id, "language": info.language, "segments": segs, "seconds": round(time.time() - t0, 2)})
        except Exception as e:  # noqa: BLE001 - report every failure to the node
            emit({"id": job_id, "error": f"{type(e).__name__}: {str(e)[:500]}"})


if __name__ == "__main__":
    main()
