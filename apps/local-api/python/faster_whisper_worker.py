from __future__ import annotations

import argparse
import base64
import ctypes
import json
import inspect
import os
import sys
import time
import traceback
from pathlib import Path
from typing import Any

import ctranslate2
import numpy as np
from faster_whisper import WhisperModel

def configure_utf8_stdio() -> None:
    """Force UTF-8 even on Windows consoles configured with a legacy code page."""
    streams = (
        (sys.stdin, "strict"),
        (sys.stdout, "strict"),
        (sys.stderr, "backslashreplace"),
    )
    for stream, errors in streams:
        reconfigure = getattr(stream, "reconfigure", None)
        if callable(reconfigure):
            reconfigure(encoding="utf-8", errors=errors, newline="\n")


configure_utf8_stdio()

_DLL_DIRECTORY_HANDLES: list[Any] = []


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


def register_windows_dll_directories() -> None:
    """Ajoute les emplacements CUDA usuels à la recherche de DLL sans modifier le système."""
    if sys.platform != "win32" or not hasattr(os, "add_dll_directory"):
        return

    candidates: list[Path] = []
    for variable in ("QAA_CUDA_PATH", "CUDA_PATH", "CUDA_HOME"):
        value = os.getenv(variable, "").strip()
        if value:
            candidates.extend([Path(value), Path(value) / "bin"])

    for raw_path in os.getenv("PATH", "").split(os.pathsep):
        if raw_path.strip():
            candidates.append(Path(raw_path.strip()))

    seen: set[str] = set()
    for candidate in candidates:
        try:
            resolved = candidate.expanduser().resolve()
        except Exception:
            continue
        key = str(resolved).lower()
        if key in seen or not resolved.is_dir():
            continue
        seen.add(key)
        try:
            _DLL_DIRECTORY_HANDLES.append(os.add_dll_directory(str(resolved)))
        except (FileNotFoundError, OSError):
            continue


def load_shared_library(name: str) -> tuple[bool, str]:
    try:
        if sys.platform == "win32":
            ctypes.WinDLL(name)
        else:
            ctypes.CDLL(name)
        return True, ""
    except OSError as exc:
        return False, str(exc)


def cuda_runtime_probe() -> tuple[bool, str]:
    """Vérifie le GPU ET les bibliothèques nécessaires à la reconnaissance vocale."""
    try:
        if ctranslate2.get_cuda_device_count() <= 0:
            return False, "aucun GPU CUDA détecté par CTranslate2"
    except Exception as exc:
        return False, f"détection CUDA impossible : {exc}"

    register_windows_dll_directories()
    if sys.platform == "win32":
        required = ("cublas64_12.dll", "cudnn_ops_infer64_8.dll")
    else:
        required = ("libcublas.so.12", "libcudnn_ops_infer.so.8")

    missing: list[str] = []
    details: list[str] = []
    for library in required:
        loaded, reason = load_shared_library(library)
        if not loaded:
            missing.append(library)
            details.append(f"{library}: {reason}")

    if missing:
        return False, f"bibliothèques CUDA absentes ou non chargeables ({', '.join(missing)}). " + "; ".join(details)
    return True, ""


def choose_runtime(device_preference: str, cuda_compute: str, cpu_compute: str) -> tuple[str, str, str | None]:
    preference = device_preference.lower().strip()
    if preference not in {"auto", "cpu", "cuda"}:
        preference = "cpu"

    if preference == "cpu":
        return "cpu", cpu_compute, None

    cuda_ready, cuda_reason = cuda_runtime_probe()
    if cuda_ready:
        return "cuda", cuda_compute, None

    if preference == "cuda":
        log(f"CUDA demandée mais inutilisable ({cuda_reason}) ; repli CPU INT8.")
    else:
        log(f"CUDA non prête ({cuda_reason}) ; utilisation CPU INT8.")
    return "cpu", cpu_compute, cuda_reason


def is_cuda_runtime_error(exc: BaseException) -> bool:
    message = str(exc).lower()
    indicators = (
        "cublas",
        "cudnn",
        "cudart",
        "cuda",
        "library",
        ".dll",
        ".so",
        "cannot be loaded",
        "not found",
    )
    return any(indicator in message for indicator in indicators)


def create_model(
    model_dir: Path,
    device: str,
    compute_type: str,
    cpu_threads: int,
) -> WhisperModel:
    return WhisperModel(
        str(model_dir),
        device=device,
        compute_type=compute_type,
        cpu_threads=cpu_threads,
        local_files_only=True,
    )


def word_payload(word: Any) -> dict[str, Any]:
    return {
        "word": str(getattr(word, "word", "")).strip(),
        "start": float(getattr(word, "start", 0.0) or 0.0),
        "end": float(getattr(word, "end", 0.0) or 0.0),
        "probability": float(getattr(word, "probability", 0.0) or 0.0),
    }


def transcribe_audio(model: WhisperModel, audio: np.ndarray[Any, Any], options: dict[str, Any]) -> tuple[list[Any], Any]:
    fast_mode = bool(options.get("fastMode", False))
    beam_size = 1 if fast_mode else max(1, min(10, int(options.get("beamSize", 5))))
    word_timestamps = False if fast_mode else bool(options.get("wordTimestamps", True))
    kwargs: dict[str, Any] = {
        "language": "ar",
        "task": "transcribe",
        "beam_size": beam_size,
        "best_of": 1 if fast_mode else max(1, beam_size),
        "patience": 1.0,
        "word_timestamps": word_timestamps,
        "vad_filter": bool(options.get("vadFilter", True)),
        "vad_parameters": {
            "min_speech_duration_ms": 100,
            "min_silence_duration_ms": max(100, int(options.get("vadMinimumSilenceMs", 500))),
            "speech_pad_ms": max(0, int(options.get("speechPaddingMs", 120))),
        },
        "condition_on_previous_text": False,
        "temperature": 0.0,
        "without_timestamps": False,
        "compression_ratio_threshold": 2.2,
        "log_prob_threshold": float(options.get("logProbabilityThreshold", -0.85)),
        "no_speech_threshold": float(options.get("noSpeechThreshold", 0.55)),
        "hallucination_silence_threshold": float(options.get("hallucinationSilenceThreshold", 0.65)),
    }
    # Reste compatible avec une version plus ancienne de faster-whisper.
    supported = inspect.signature(model.transcribe).parameters
    kwargs = {key: value for key, value in kwargs.items() if key in supported}
    segments_generator, info = model.transcribe(audio, **kwargs)
    # Les erreurs CUDA peuvent n'apparaître qu'au parcours du générateur.
    segments = list(segments_generator)
    no_speech_threshold = float(options.get("noSpeechThreshold", 0.55))
    log_probability_threshold = float(options.get("logProbabilityThreshold", -0.85))
    reliable: list[Any] = []
    for segment in segments:
        text = str(getattr(segment, "text", "") or "").strip()
        no_speech = float(getattr(segment, "no_speech_prob", 0.0) or 0.0)
        average_log_probability = float(getattr(segment, "avg_logprob", 0.0) or 0.0)
        if not text:
            continue
        if no_speech >= no_speech_threshold and average_log_probability < log_probability_threshold:
            continue
        reliable.append(segment)
    return reliable, info


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", required=True)
    parser.add_argument("--device", default=os.getenv("QAA_WHISPER_DEVICE", "cpu"))
    parser.add_argument("--cpu-compute", default=os.getenv("QAA_WHISPER_CPU_COMPUTE", "int8"))
    parser.add_argument("--cuda-compute", default=os.getenv("QAA_WHISPER_CUDA_COMPUTE", "float16"))
    parser.add_argument("--cpu-threads", type=int, default=int(os.getenv("QAA_CPU_THREADS", "0")))
    args = parser.parse_args()

    model_dir = Path(args.model).resolve()
    if not (model_dir / "model.bin").exists():
        raise FileNotFoundError(f"Modèle CTranslate2 absent : {model_dir}")

    requested_device = args.device.lower().strip()
    device, compute_type, fallback_reason = choose_runtime(requested_device, args.cuda_compute, args.cpu_compute)
    cpu_threads = max(0, args.cpu_threads)
    log(f"Chargement Faster-Whisper Quran : {device}/{compute_type}, {model_dir}")
    try:
        model = create_model(model_dir, device, compute_type, cpu_threads)
    except Exception as exc:
        if device != "cuda":
            raise
        fallback_reason = str(exc)
        log("Initialisation CUDA impossible ; repli automatique sur CPU INT8.")
        log(traceback.format_exc())
        device, compute_type = "cpu", args.cpu_compute
        model = create_model(model_dir, device, compute_type, cpu_threads)

    def make_runtime() -> dict[str, Any]:
        runtime: dict[str, Any] = {
            "device": device,
            "computeType": compute_type,
            "model": "tarteel-ai/whisper-base-ar-quran-ct2",
            "requestedDevice": requested_device,
        }
        if fallback_reason:
            runtime["fallbackReason"] = fallback_reason
        return runtime

    runtime = make_runtime()
    print(json.dumps({"type": "ready", "runtime": runtime}, ensure_ascii=False), flush=True)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        request: dict[str, Any] = {}
        try:
            request = json.loads(line)
            request_id = str(request.get("id", ""))
            action = request.get("action", "transcribe")
            if action == "ping":
                print(json.dumps({"id": request_id, "ok": True, "runtime": runtime}, ensure_ascii=False), flush=True)
                continue
            if action == "shutdown":
                print(json.dumps({"id": request_id, "ok": True}, ensure_ascii=False), flush=True)
                break

            pcm = base64.b64decode(request["pcm16Base64"])
            audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
            options = request.get("options") or {}
            started = time.perf_counter()

            try:
                raw_segments, info = transcribe_audio(model, audio, options)
            except Exception as exc:
                # CTranslate2 peut réussir à créer le modèle CUDA puis échouer lors de la première inférence.
                if device != "cuda" or not is_cuda_runtime_error(exc):
                    raise
                fallback_reason = str(exc)
                log(f"Inférence CUDA impossible ({exc}) ; rechargement CPU INT8 et nouvelle tentative.")
                device, compute_type = "cpu", args.cpu_compute
                model = create_model(model_dir, device, compute_type, cpu_threads)
                runtime = make_runtime()
                raw_segments, info = transcribe_audio(model, audio, options)

            segment_payloads: list[dict[str, Any]] = []
            all_words: list[dict[str, Any]] = []
            texts: list[str] = []
            for segment in raw_segments:
                text = str(segment.text or "").strip()
                if text:
                    texts.append(text)
                words = [word_payload(word) for word in (segment.words or [])]
                all_words.extend(words)
                segment_payloads.append({
                    "start": float(segment.start),
                    "end": float(segment.end),
                    "text": text,
                    "averageLogProbability": float(segment.avg_logprob),
                    "noSpeechProbability": float(segment.no_speech_prob),
                    "compressionRatio": float(segment.compression_ratio),
                    "words": words,
                })

            result = {
                "text": " ".join(texts).strip(),
                "language": str(info.language or "ar"),
                "languageProbability": float(info.language_probability or 0.0),
                "durationSeconds": float(len(audio) / 16000.0),
                "segments": segment_payloads,
                "words": all_words,
                "elapsedMs": int((time.perf_counter() - started) * 1000),
                "runtime": runtime,
            }
            print(json.dumps({"id": request_id, "ok": True, "result": result}, ensure_ascii=False), flush=True)
        except Exception as exc:
            request_id = str(request.get("id", "")) if isinstance(request, dict) else ""
            log(traceback.format_exc())
            print(json.dumps({
                "id": request_id,
                "ok": False,
                "error": {"message": str(exc), "type": exc.__class__.__name__},
            }, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
