"""Local speech-to-text with faster-whisper. Prints JSON to stdout.

Run through uv so the dependencies install on first use:
    uv run --no-project --with faster-whisper --with "av<16" python scripts/local_whisper.py AUDIO MODEL [LANG]

Env:
    WHISPER_DEVICE        auto (default) | cuda | cpu
    WHISPER_COMPUTE_TYPE  auto (default: int8_float16 on a GPU) | float16 | int8_float16 | int8 ...
For GPU without system CUDA libs, also add:  --with nvidia-cublas-cu12 --with "nvidia-cudnn-cu12==9.*"
"""
import glob
import json
import os
import sys


def preload_cuda_libs() -> None:
    """Make pip-installed NVIDIA libs (cuBLAS, cuDNN) visible to CTranslate2, if they exist."""
    try:
        import nvidia  # namespace package from the nvidia-*-cu12 wheels
    except ImportError:
        return
    roots = [os.path.join(p, sub) for p in nvidia.__path__ for sub in ("cublas", "cudnn")]
    if os.name == "nt":
        for r in roots:
            d = os.path.join(r, "bin")
            if os.path.isdir(d):
                os.add_dll_directory(d)
                os.environ["PATH"] = d + os.pathsep + os.environ.get("PATH", "")
        return
    import ctypes

    for r in roots:
        for lib in sorted(glob.glob(os.path.join(r, "lib", "lib*.so*"))):
            try:
                ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
            except OSError:
                pass


# Singing over music often fails the voice-activity filter, which then drops everything.
# When the filtered pass finds no words, run again without the filter, and keep only the
# pieces Whisper itself thinks are speech (so pure instrumentals do not produce invented text).
NO_SPEECH_MAX = 0.6


FILLER = {
    "thank you", "thank you so much", "thanks for watching", "thank you for watching", "please subscribe",
    "subscribe", "like and subscribe", "you", "bye", "bye bye", "music", "applause", "laughter",
    "subtitles by the amara org community", "ご視聴ありがとうございました", "谢谢观看", "धन्यवाद",
}


def _norm(text: str) -> str:
    import re
    return re.sub(r"\s+", " ", re.sub(r"[^\w ]+", " ", text.lower())).strip()


def _clean(segments, keep_all: bool):
    """keep_all=False is the no-filter retry on music: also drop low-confidence pieces, Whisper's
    filler phrases ("Thank you." on a song, seen live) and one short phrase looped. A wrong
    transcript is worse than "no words found"."""
    out = []
    for s in segments:
        text = s.text.strip()
        if not text or set(text) <= set("♪♫♬ .-"):
            continue
        if not keep_all:
            if getattr(s, "no_speech_prob", 0) > 0.5 or getattr(s, "avg_logprob", 0) < -1 or getattr(s, "compression_ratio", 0) > 2.4:
                continue
            words = _norm(text).split()
            if _norm(text) in FILLER or (words and all(w in FILLER or w in ("thank", "you") for w in words)):
                continue
        out.append({"start": round(s.start, 2), "end": round(s.end, 2), "text": text})
    if not keep_all:
        words = [w for o in out for w in _norm(o["text"]).split()]
        if (len(words) >= 6 and len(set(words)) / len(words) <= 0.3) or (len(words) >= 4 and len(set(words)) <= 2):
            return []
    return out


def _retry_allowed(model) -> bool:
    """The no-filter retry costs seconds on a GPU but minutes on a CPU (measured: a 62 s song took
    689 s on 2 vCPUs), so by default it runs only on CUDA. WHISPER_NO_VAD_RETRY=1/0 overrides."""
    setting = os.environ.get("WHISPER_NO_VAD_RETRY", "auto").lower()
    if setting in ("1", "true", "yes"):
        return True
    if setting in ("0", "false", "no"):
        return False
    return str(getattr(getattr(model, "model", None), "device", "")) == "cuda"


def transcribe_robust(model, path, lang):
    """Returns (language, segments, retried_without_vad)."""
    segments, info = model.transcribe(path, language=lang, vad_filter=True, condition_on_previous_text=False)
    segs = _clean(segments, keep_all=True)
    if segs or not _retry_allowed(model):
        return info.language, segs, False
    segments, info = model.transcribe(path, language=lang, vad_filter=False, condition_on_previous_text=False)
    return info.language, _clean(segments, keep_all=False), True


def main() -> None:
    preload_cuda_libs()
    from faster_whisper import WhisperModel

    audio = sys.argv[1]
    model_name = sys.argv[2] if len(sys.argv) > 2 else "small"
    lang = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
    device = os.environ.get("WHISPER_DEVICE", "auto")
    compute_type = os.environ.get("WHISPER_COMPUTE_TYPE", "auto")
    if compute_type == "auto" and device in ("auto", "cuda"):
        import ctranslate2

        if ctranslate2.get_cuda_device_count() > 0:
            # Measured on a GTX 1650: int8_float16 is 4.3x faster than float16 with the same text.
            compute_type = "int8_float16"
    model = WhisperModel(model_name, device=device, compute_type=compute_type)
    print(f"faster-whisper: model={model_name} device={model.model.device} compute={compute_type}", file=sys.stderr)
    language, segs, retried = transcribe_robust(model, audio, lang)
    out = {"language": language, "segments": segs, "retried_without_vad": retried}
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
