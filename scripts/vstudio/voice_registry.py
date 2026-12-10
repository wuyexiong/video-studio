"""Multi-voice registry resolution, reference prompt fallback, server weight hot-swap, and RMS balancing."""

from __future__ import annotations

from contextlib import contextmanager
import fcntl
import json
import os
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import numpy as np

from .config import (
    DEFAULT_VOICE_ID,
    LOCAL_CONFIG,
    NO_PROXY_OPENER,
    PROMPT_DIR,
    TTS_API_URL,
    TTS_SERVER_LOCK_PATH,
    TTS_SERVER_STATE_PATH,
    VOICE_CLONE_ROOT,
    VOICE_PRESETS,
    VOICE_REGISTRY_PATH,
)


_ACTIVE_SERVER_WEIGHTS: tuple[str, str] | None = None


@contextmanager
def tts_server_lock():
    """Cross-process file lock protecting singleton TTS server weight swaps and /tts synthesis."""
    TTS_SERVER_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(TTS_SERVER_LOCK_PATH, "a+", encoding="utf-8") as lock_f:
        fcntl.flock(lock_f.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock_f.fileno(), fcntl.LOCK_UN)


def _read_persisted_server_weights() -> tuple[str, str] | None:
    if TTS_SERVER_STATE_PATH.is_file():
        try:
            obj = json.loads(TTS_SERVER_STATE_PATH.read_text(encoding="utf-8"))
            if isinstance(obj, dict) and obj.get("gpt_weights") and obj.get("sovits_weights"):
                return (str(obj["gpt_weights"]), str(obj["sovits_weights"]))
        except Exception:
            pass
    return None


def _write_persisted_server_weights(pair: tuple[str, str]) -> None:
    try:
        tmp_p = TTS_SERVER_STATE_PATH.with_suffix(f".{os.getpid()}.tmp.json")
        tmp_p.write_text(
            json.dumps({"gpt_weights": pair[0], "sovits_weights": pair[1]}, ensure_ascii=False),
            encoding="utf-8",
        )
        tmp_p.replace(TTS_SERVER_STATE_PATH)
    except Exception:
        pass


def resolve_voice_aux_refs(vcfg: dict) -> list[str]:
    """Resolve auxiliary reference audio paths from voices/registry.json for multi-ref tone locking."""
    resolved = []
    for raw_p in vcfg.get("aux_ref_audio_paths", []) or []:
        if not raw_p:
            continue
        abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
        if abs_p.is_file():
            resolved.append(str(abs_p))
    return resolved


def load_voice_registry() -> dict:
    if VOICE_REGISTRY_PATH.is_file():
        return json.loads(VOICE_REGISTRY_PATH.read_text(encoding="utf-8"))
    local_fb = LOCAL_CONFIG.get("fallback_voice_registry")
    if isinstance(local_fb, dict) and isinstance(local_fb.get("voices"), dict):
        return local_fb
    vid = DEFAULT_VOICE_ID or "default"
    return {
        "default_voice": vid,
        "voices": {
            vid: {
                "name": "Default Narrator",
                "gender": "neutral",
                "status": "ready",
                "aliases": list(dict.fromkeys([vid, "default", "narrator", "male", "我", "我的声音", "男声", "默认"])),
                "gpt_weights": "GPT_weights_v2ProPlus/default-e15.ckpt",
                "sovits_weights": "SoVITS_weights_v2ProPlus/default_e12_s120.pth",
                "default_preset": "chat",
                "aux_ref_audio_paths": [
                    str(PROMPT_DIR / "ref_aux_01.wav"),
                    str(PROMPT_DIR / "ref_aux_02.wav"),
                    str(PROMPT_DIR / "ref_aux_03.wav"),
                ],
                "presets": {
                    k: {"ref_audio_path": v[0], "prompt_text": v[1], "prompt_lang": v[2]}
                    for k, v in VOICE_PRESETS.items()
                },
            }
        },
    }


def resolve_voice_entry(query: str | None = None, reg: dict | None = None) -> tuple[str, dict]:
    reg = reg or load_voice_registry()
    voices = reg.get("voices", {})
    target = (query or reg.get("default_voice") or DEFAULT_VOICE_ID or "default").strip()
    if target in voices:
        return target, voices[target]
    t_low = target.lower()
    for vid, vcfg in voices.items():
        if vid.lower() == t_low or t_low in [a.lower() for a in vcfg.get("aliases", [])]:
            return vid, vcfg
    avail = ", ".join(f"{k} ({'/'.join(v.get('aliases', [])[:3])})" for k, v in voices.items())
    raise ValueError(f"Unknown voice '{target}'. Registered voices in {VOICE_REGISTRY_PATH}: {avail}")


def resolve_voice_preset(
    voice_query: str | None,
    preset_query: str | None,
    reg: dict | None = None,
) -> tuple[str, dict, str, str, str, str]:
    """
    Resolve (voice_id, voice_cfg, effective_preset_key, ref_wav_abs, prompt_text, prompt_lang)
    with automatic preset fallback if a secondary voice only configured 'mix'.
    """
    vid, vcfg = resolve_voice_entry(voice_query, reg)
    presets = vcfg.get("presets", {})
    req_p = (preset_query or vcfg.get("default_preset") or "chat").strip()

    order = [req_p]
    for fb_p in ("chat", "mix"):
        if fb_p not in order:
            order.append(fb_p)
    for k in presets.keys():
        if k not in order:
            order.append(k)

    for cand in order:
        if cand not in presets:
            continue
        p_obj = presets[cand]
        raw_p = p_obj.get("ref_audio_path", "")
        abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
        if abs_p.is_file():
            if cand != req_p:
                print(f"[VoiceClone] Preset '{req_p}' not configured for voice '{vid}'; falling back to '{cand}'.")
            return vid, vcfg, cand, str(abs_p), p_obj.get("prompt_text", ""), p_obj.get("prompt_lang", "zh")

    if not presets:
        raise ValueError(f"Voice '{vid}' has no presets configured in registry.")
    p_obj = presets.get(req_p) or next(iter(presets.values()))
    raw_p = p_obj.get("ref_audio_path", "")
    abs_p = Path(raw_p) if os.path.isabs(raw_p) else (VOICE_CLONE_ROOT / raw_p).resolve()
    return vid, vcfg, req_p, str(abs_p), p_obj.get("prompt_text", ""), p_obj.get("prompt_lang", "zh")


def ensure_voice_weights_on_server(vid: str, vcfg: dict) -> None:
    global _ACTIVE_SERVER_WEIGHTS
    gpt_rel = vcfg.get("gpt_weights", "")
    sov_rel = vcfg.get("sovits_weights", "")
    if not gpt_rel or not sov_rel:
        raise FileNotFoundError(f"Voice '{vid}' is missing gpt_weights or sovits_weights in registry.")
    pair = (gpt_rel, sov_rel)
    persisted = _read_persisted_server_weights()
    if _ACTIVE_SERVER_WEIGHTS == pair and (persisted is None or persisted == pair):
        return

    gpt_abs = (VOICE_CLONE_ROOT / gpt_rel).resolve()
    sov_abs = (VOICE_CLONE_ROOT / sov_rel).resolve()
    if not gpt_abs.is_file() or not sov_abs.is_file():
        raise FileNotFoundError(
            f"Voice '{vid}' ({vcfg.get('name')}) weights not found on disk yet:\n"
            f"  GPT   : {gpt_abs} ({'OK' if gpt_abs.is_file() else 'MISSING'})\n"
            f"  SoVITS: {sov_abs} ({'OK' if sov_abs.is_file() else 'MISSING'})\n"
            f"Configure VSTUDIO_VOICE_ROOT / voices/registry.json (or use --voice-file passthrough mode)."
        )

    for ep, w_rel, label in [
        ("/set_gpt_weights", gpt_rel, "GPT"),
        ("/set_sovits_weights", sov_rel, "SoVITS"),
    ]:
        url = f"{TTS_API_URL}{ep}?weights_path={urllib.parse.quote(w_rel)}"
        with NO_PROXY_OPENER.open(urllib.request.Request(url, method="GET"), timeout=60) as resp:
            body = json.loads(resp.read().decode("utf-8", errors="replace"))
            if not body.get("skipped", False):
                print(f"[VoiceClone] Hot-swapped {label} weights for '{vid}' -> {w_rel}")
    _ACTIVE_SERVER_WEIGHTS = pair
    _write_persisted_server_weights(pair)


def normalize_clause_rms(wav_arr: np.ndarray, target_rms: float = 0.085) -> np.ndarray:
    """Balance per-clause active-speech RMS across different speaker models (e.g. male + female dialogue)."""
    import numpy as np

    if len(wav_arr) == 0:
        return wav_arr
    active = wav_arr[np.abs(wav_arr) > 0.008]
    cur_rms = float(np.sqrt(np.mean(active ** 2))) if len(active) > 64 else float(np.sqrt(np.mean(wav_arr ** 2)))
    if cur_rms < 1e-4:
        return wav_arr
    gain = np.clip(target_rms / cur_rms, 0.45, 2.40)
    scaled = wav_arr * float(gain)
    peak = float(np.max(np.abs(scaled)))
    if peak > 0.90:
        scaled = scaled * (0.90 / peak)
    return scaled.astype(np.float32)


def ensure_tts_server() -> None:
    def is_up() -> bool:
        try:
            NO_PROXY_OPENER.open(urllib.request.Request(f"{TTS_API_URL}/", method="GET"), timeout=2)
            return True
        except urllib.error.HTTPError:
            return True
        except Exception:
            return False

    if is_up():
        return
    with tts_server_lock():
        if is_up():
            return
        start_sh = VOICE_CLONE_ROOT / "2_start_api.sh"
        if not start_sh.is_file():
            raise RuntimeError(
                f"TTS server at {TTS_API_URL} is offline and {start_sh} was not found. "
                f"Start your GPT-SoVITS API server or set VSTUDIO_VOICE_ROOT / VSTUDIO_TTS_URL."
            )
        print(f"[VoiceClone] Starting background GPT-SoVITS service on {TTS_API_URL}...")
        with open("/tmp/gsv_api.log", "ab") as log_f:
            subprocess.Popen(
                ["/bin/bash", str(start_sh)],
                stdout=log_f,
                stderr=log_f,
                start_new_session=True,
            )
        for _ in range(45):
            time.sleep(1.0)
            if is_up():
                print("[VoiceClone] API online!")
                return
    raise RuntimeError(f"VoiceClone API failed to start on {TTS_API_URL}. Check /tmp/gsv_api.log")
