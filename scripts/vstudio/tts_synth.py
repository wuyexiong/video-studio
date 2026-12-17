"""3-tier semantic pauses, smart hybrid clause grouping, cut0 coherent AR synthesis, and forced alignment."""

import io
import json
import os
import re
import subprocess
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
import numpy as np
import soundfile as sf
from scipy import signal

from .config import FFMPEG, NO_PROXY_OPENER, TTS_API_URL, sha256_str
from .voice_registry import ensure_tts_server, ensure_voice_weights_on_server, normalize_clause_rms, resolve_voice_aux_refs, resolve_voice_entry, resolve_voice_preset, tts_server_lock
from .text_norm import count_units, normalize_clause_entry, normalize_tts_text
from .audio_guards import _max_silent_mid_gap, compact_intra_clause_silences, is_healthy_clause_audio, resample_mono_audio, verify_group_audio_asr
from .mlx_audio_daemon import (
    DEFAULT_ALIGNER_MODEL,
    DEFAULT_ASR_MODEL,
    RemoteSTTEngineClient,
    create_local_stt_engine,
    ensure_mlx_audio_daemon,
    is_mlx_daemon_enabled,
)


def decode_and_resample_tts_wav(
    raw_bytes: bytes,
    target_sr: int = 48000,
    align_sr: int = 16000,
    cache_dir: Path | None = None,
) -> tuple[np.ndarray, np.ndarray]:
    """
    Decode TTS WAV bytes in-memory and resample via polyphase filtering to (target_sr, align_sr).
    Avoids spawning an FFmpeg subprocess + 2 temp disk writes on every TTS clause, falling back to
    FFmpeg only if a custom TTS backend returns a non-soundfile format.
    """
    wav_src: np.ndarray | None = None
    src_sr = target_sr
    try:
        wav_src, src_sr = sf.read(io.BytesIO(raw_bytes), dtype="float32")
    except Exception:
        wav_src = None

    if wav_src is None:
        base_dir = str(cache_dir) if cache_dir else None
        fd_in, in_name = tempfile.mkstemp(prefix="vstudio_raw_", suffix=".bin", dir=base_dir)
        fd_out, out_name = tempfile.mkstemp(prefix="vstudio_pcm_", suffix=".wav", dir=base_dir)
        os.close(fd_in)
        os.close(fd_out)
        in_p, out_p = Path(in_name), Path(out_name)
        try:
            in_p.write_bytes(raw_bytes)
            subprocess.run(
                [
                    FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(in_p), "-ac", "1", "-ar", str(target_sr), "-c:a", "pcm_s16le", str(out_p),
                ],
                check=True,
            )
            wav_src, src_sr = sf.read(str(out_p), dtype="float32")
        finally:
            in_p.unlink(missing_ok=True)
            out_p.unlink(missing_ok=True)

    arr = np.asarray(wav_src, dtype=np.float32)
    if arr.ndim > 1:
        arr = arr.mean(axis=1).astype(np.float32)
    if len(arr) == 0:
        return np.zeros(int(0.1 * target_sr), dtype=np.float32), np.zeros(int(0.1 * align_sr), dtype=np.float32)
    arr = arr - float(np.mean(arr))
    wav_target = resample_mono_audio(arr, src_sr, target_sr)
    wav_align = resample_mono_audio(arr, src_sr, align_sr)
    return wav_target, wav_align


def _select_next_retry_config(
    pending_configs: list[dict],
    mix_cfg: dict | None,
    last_fail_reason: str,
) -> tuple[dict | None, dict | None]:
    """Fast-track bilingual 'en_mispronounced' failures directly onto the 'mix' preset on the next attempt."""
    if last_fail_reason and "en_mispronounced" in last_fail_reason and mix_cfg is not None:
        return mix_cfg, None
    if pending_configs:
        return pending_configs.pop(0), mix_cfg
    if mix_cfg is not None:
        return mix_cfg, None
    return None, None


PODCAST_MASTER_AF = (
    "highpass=f=75,"
    "equalizer=f=175:t=q:w=1.1:g=1.2,"
    "equalizer=f=3200:t=q:w=1.4:g=1.0,"
    "equalizer=f=6800:t=q:w=2.0:g=-1.6,"
    "acompressor=threshold=-18dB:ratio=1.8:attack=16:release=160:makeup=1.2,"
    "loudnorm=I=-15.0:TP=-1.0:LRA=5.5"
)


KINETIC_SFX_PRIMITIVES = {
    "chapter_card",
    "synergy_puzzle_pair",
    "before_after_transformer",
    "focus_hud_demo",
    "spotlight_window_tour",
}


def compute_semantic_pause_ms(
    tts_txt: str,
    next_tts_txt: str | None,
    is_scene_end: bool,
    is_chapter_end: bool,
    scene_pause_override: int | None = None,
    chapter_tail_override: int | None = None,
    multi_chapter: bool = True,
    speed_factor: float = 1.0,
    pause_scale: float = 1.0,
) -> int:
    """
    Speed- & Pause-Scale-Aware 3-Tier Semantic Breath & Suspense Pause Engine:
    - Accounts for ~55ms trailing safety margin inside each sliced clause WAV.
    - `pause_scale` (0.25..2.0, default 1.0) compresses or expands inter-clause dead air
      independently of `speed_factor` (e.g., keep English narration at 1.0x for clarity/study
      while setting pause_scale=0.55 for snappy YouTube pacing).
    """
    s = tts_txt.strip()
    jitter = (int(sha256_str(s)[:4], 16) % 31) - 15  # deterministic +-15ms human micro-variance
    spd = max(0.85, float(speed_factor or 1.0))
    speed_scale = (1.0 / (spd ** 1.15)) if spd > 1.01 else 1.0
    p_scale = max(0.25, min(2.0, float(pause_scale if pause_scale is not None else 1.0)))
    scale = speed_scale * p_scale

    def _s(base_ms: int, floor_ms: int, hard_min_ms: int = 45) -> int:
        return max(hard_min_ms, max(int(round(floor_ms * scale)), int(round((base_ms + jitter) * scale))))

    if is_chapter_end:
        if chapter_tail_override is not None:
            return max(180, int(round(int(chapter_tail_override) * scale)))
        return _s(540 if multi_chapter else 360, 320, hard_min_ms=160)

    is_question = bool(
        re.search(r"[？?]|[吗嗎][。！]?$|呢[。！]?$|[为為][什甚][么麼]|怎[么麼]|到底|什[么麼]", s)
    )
    next_is_contrast = bool(
        next_tts_txt
        and re.match(
            r"^\s*(?:但|不[过過]|然而|[结結]果|偏偏|[关關][键鍵]是|最[关關][键鍵]|[问問][题題]是|反[过過][来來]"
            r"|(?:But|Yet|However|Except|Still|Instead|Even\s+wilder|The\s+catch|Here'?s\s+the\s+(?:catch|twist))\b)",
            next_tts_txt,
            flags=re.IGNORECASE,
        )
    )
    ends_full_stop = s.endswith(("。", "！", "；", ".", "!", ";"))

    if is_scene_end:
        if scene_pause_override is not None:
            return max(120, int(round(int(scene_pause_override) * speed_scale)))
        if is_question:
            return _s(585, 520, hard_min_ms=180)
        if next_is_contrast:
            return _s(500, 420, hard_min_ms=160)
        return _s(415, 340, hard_min_ms=140)

    # Intra-scene boundary between clauses
    if is_question:
        return _s(555, 520, hard_min_ms=160)
    if ends_full_stop:
        return _s(385, 320, hard_min_ms=100)
    if next_is_contrast:
        return _s(285, 240, hard_min_ms=85)
    # Continuation comma / short breath
    return max(45, max(int(round(105 * scale)), int(round((145 + (jitter // 2)) * scale))))


def _bilingual_preset_guard(preset: str | None, text: str, vcfg: dict | None = None) -> str | None:
    """When pure-Chinese 'zh' preset encounters ASCII terms, route to 'chat' (if configured) or 'mix'."""
    p = (preset or "").strip()
    if p == "zh" and re.search(r"[A-Za-z]", text):
        presets = (vcfg or {}).get("presets", {})
        return "chat" if "chat" in presets else "mix"
    return p or None


def _join_group_clauses(norm_list: list[str], resolved_lang: str = "zh") -> str:
    """Join multi-clause scene text while preserving internal '？'/'。'/'！' contours for RoBERTa + AR GPT."""
    sep = ", " if resolved_lang == "en" else "，"
    eos = "." if resolved_lang == "en" else "。"
    pieces: list[str] = []
    for raw_s in norm_list:
        s = raw_s.strip()
        if not s:
            continue
        if s.endswith(("，", "。", "？", "！", "；", "：", ",", ".", "?", "!", ";", ":")):
            pieces.append(s + (" " if resolved_lang == "en" else ""))
        else:
            pieces.append(s + sep)
    joined = "".join(pieces).strip()
    if not joined:
        return eos
    if not joined.endswith(("。", "！", "？", ".", "!", "?")):
        joined = joined.rstrip("，,、；;：: ") + eos
    return joined


def _is_en_voice_preset(preset: str | None, vcfg: dict | None = None, prompt_lang: str | None = None) -> bool:
    if (prompt_lang or "").strip().lower() == "en" or (preset or "").strip().lower() == "en":
        return True
    if isinstance(vcfg, dict):
        p_obj = (vcfg.get("presets") or {}).get((preset or "").strip())
        if isinstance(p_obj, dict) and str(p_obj.get("prompt_lang") or "").strip().lower() == "en":
            return True
        if not preset and str(vcfg.get("default_preset") or "").strip().lower() == "en":
            return True
    return False


def _count_bilingual_en_tokens(text: str, resolved_p: str | None, vcfg: dict | None = None) -> int:
    """Count ASCII English word tokens in a Chinese-base clause (0 for pure-Chinese or 'en' preset/prompt_lang)."""
    if _is_en_voice_preset(resolved_p, vcfg):
        return 0
    return len(re.findall(r"[A-Za-z]+", normalize_tts_text(text, lang="zh")))


def _clause_has_bilingual_en(text: str, resolved_p: str | None) -> bool:
    """True when a Chinese-base clause contains English words."""
    return _count_bilingual_en_tokens(text, resolved_p) > 0


def _resolve_asr_lang_hint(resolved_lang: str, text: str) -> str | None:
    """Pass explicit Whisper language hint for monolingual speech; leave bilingual CJK+English on auto-detect."""
    if resolved_lang == "en":
        return "en"
    if re.search(r"[A-Za-z]", text):
        return None
    return resolved_lang


_MOOD_PRESET_MAP = {"question": "hook", "idea": "hook", "emphasize": "hook", "alert": "alert", "awkward": "alert"}


def _resolve_clause_preset(
    cl: dict, scene_preset: str | None, vcfg: dict | None, text: str,
    scene_mood: str | None = None, auto_mood_presets: bool = False,
) -> str | None:
    if cl.get("preset"):
        return _bilingual_preset_guard(cl.get("preset"), text, vcfg)
    base_p = scene_preset or (vcfg or {}).get("default_preset") or "chat"
    if auto_mood_presets and base_p in ("chat", "zh"):
        cand = _MOOD_PRESET_MAP.get((cl.get("avatarMood") or scene_mood or "").strip().lower())
        if cand and cand in ((vcfg or {}).get("presets") or {}) and _count_bilingual_en_tokens(text, base_p) <= 2:
            return cand
    return _bilingual_preset_guard(base_p, text, vcfg)


def _plan_scene_clause_groups(
    clauses_in: list[dict],
    sc_voice: str,
    preset: str | None,
    reg: dict | None = None,
    voice_override: str | None = None,
    enable_group_tts: bool = True,
    max_group_clauses: int = 5,
    max_group_units: int = 88,
    max_bilingual_group_units: int = 78,
    max_group_en_tokens: int = 4,
    scene_mood: str | None = None,
    auto_mood_presets: bool = False,
) -> list[tuple[list[int], list[str], str, str | None]]:
    """Coherent bilingual & emotion-aware clause grouping into smooth cut0 AR passes."""
    clauses_in = [normalize_clause_entry(c) for c in clauses_in]
    out: list[tuple[list[int], list[str], str, str | None]] = []
    n = len(clauses_in)
    idx_c = 0
    while idx_c < n:
        cl0 = clauses_in[idx_c]
        v0 = voice_override or cl0.get("voice") or sc_voice
        _, vcfg0 = resolve_voice_entry(v0, reg)
        t0 = (cl0.get("tts_text") or cl0["display_text"]).strip()
        p0 = _resolve_clause_preset(cl0, preset, vcfg0, t0, scene_mood=scene_mood, auto_mood_presets=auto_mood_presets)
        u0 = count_units(t0)
        en0 = _count_bilingual_en_tokens(t0, p0, vcfg=vcfg0)
        cap0 = max_bilingual_group_units if en0 > 0 else max_group_units

        if not enable_group_tts or idx_c + 1 >= n or u0 > cap0 or en0 > max_group_en_tokens:
            out.append(([idx_c], [t0], v0, p0))
            idx_c += 1
            continue

        grp_indices = [idx_c]
        grp_texts = [t0]
        grp_units = u0
        grp_en = en0
        j = idx_c + 1
        while j < n and len(grp_indices) < max_group_clauses:
            clj = clauses_in[j]
            vj = voice_override or clj.get("voice") or sc_voice
            _, vcfgj = resolve_voice_entry(vj, reg)
            tj = (clj.get("tts_text") or clj["display_text"]).strip()
            pj = _resolve_clause_preset(clj, preset, vcfgj, tj, scene_mood=scene_mood, auto_mood_presets=auto_mood_presets)
            uj = count_units(tj)
            enj = _count_bilingual_en_tokens(tj, pj, vcfg=vcfgj)
            next_en = grp_en + enj
            unit_cap = max_bilingual_group_units if next_en > 0 else max_group_units
            if vj != v0 or pj != p0 or (grp_units + uj) > unit_cap or enj > max_group_en_tokens or next_en > max_group_en_tokens:
                break
            grp_indices.append(j)
            grp_texts.append(tj)
            grp_units += uj
            grp_en = next_en
            j += 1
            # On very long 6-8 clause scenes, prefer splitting cleanly right after a full sentence once >= 52 units
            if grp_units >= 52 and (n - j) >= 2 and tj.endswith(("。", "！", "？", ".", "!", "?")):
                break

        out.append((grp_indices, grp_texts, v0, p0))
        idx_c = grp_indices[-1] + 1
    return out


def synth_and_align_clause(
    tts_text: str,
    preset: str | None,
    speed: float,
    cache_dir: Path,
    aligner,
    voice: str | None = None,
    reg: dict | None = None,
    asr_engine=None,
) -> tuple[Path, float, list, str, str]:
    """
    Aligner-Guided + Acoustic-Bounded Exact Trim & Timestamping (v8 Seeded + Tail-Safe + ASR Guard):
    """
    _, vcfg_pre = resolve_voice_entry(voice, reg)
    req_preset = _bilingual_preset_guard(preset, tts_text, vcfg_pre)
    vid, vcfg, eff_preset, ref_wav_init, ref_txt_init, ref_lang_init = resolve_voice_preset(voice, req_preset, reg)
    resolved_lang_init = "en" if (_is_en_voice_preset(eff_preset, vcfg, ref_lang_init) or req_preset == "en") else "zh"
    clean_tts = normalize_tts_text(tts_text, lang=resolved_lang_init)
    clean_prompt_init = normalize_tts_text(ref_txt_init, lang=ref_lang_init)
    prompt_sig = f"|p={sha256_str(clean_prompt_init)[:6]}" if clean_prompt_init != ref_txt_init else ""
    aux_refs = resolve_voice_aux_refs(vcfg)
    aux_sig = ",".join(Path(p).name for p in aux_refs)
    weight_sig = f"{vid}|{vcfg.get('gpt_weights', '')}|{vcfg.get('sovits_weights', '')}|{Path(ref_wav_init).name}|{aux_sig}{prompt_sig}"
    key = sha256_str(f"v8_seeded_clause|{weight_sig}|{eff_preset}|{speed:.3f}|{clean_tts}")
    wav_cache = cache_dir / f"clause_{key}.wav"
    json_cache = cache_dir / f"clause_{key}.json"
    n_units = max(1, count_units(clean_tts))
    sr = 48000

    is_cache_only = bool(getattr(aligner, "cache_only", False))
    if wav_cache.exists() and json_cache.exists():
        try:
            meta = json.loads(json_cache.read_text(encoding="utf-8"))
            cached_wav, cached_sr = sf.read(str(wav_cache), dtype="float32")
            if is_cache_only and len(cached_wav) > 0:
                return wav_cache, float(meta["duration"]), meta.get("chars", []), vid, eff_preset
            ok, reason = is_healthy_clause_audio(cached_wav, cached_sr, meta.get("chars", []), n_units, expected_text=clean_tts)
            if ok:
                return wav_cache, float(meta["duration"]), meta["chars"], vid, eff_preset
            print(f"[VoiceClone Guard] Purging unhealthy cached clause ({reason}): {clean_tts}")
        except Exception:
            pass
        if not is_cache_only:
            wav_cache.unlink(missing_ok=True)
            json_cache.unlink(missing_ok=True)

    if hasattr(aligner, "ensure_ready"):
        aligner.ensure_ready()
    aligner_obj = aligner.get_aligner() if hasattr(aligner, "get_aligner") else aligner
    asr_obj = asr_engine.get_asr_guard() if hasattr(asr_engine, "get_asr_guard") else asr_engine

    eos_punct = "." if resolved_lang_init == "en" else "。"
    has_trailing_cont = clean_tts.rstrip().endswith(("，", ",", "；", ";"))
    punct_text = clean_tts.rstrip("，,；; ") + ("" if clean_tts.rstrip().endswith(("。", "！", "？", ".", "!", "?")) else eos_punct)
    retry_cont_text = clean_tts if has_trailing_cont else punct_text
    pending_configs = [
        {"preset": eff_preset, "temp": 0.72, "top_p": 0.86, "top_k": 14, "split": "cut0", "parallel": False, "text": clean_tts},
        {"preset": eff_preset, "temp": 0.68, "top_p": 0.84, "top_k": 12, "split": "cut0", "parallel": False, "text": retry_cont_text},
        {"preset": eff_preset, "temp": 0.76, "top_p": 0.88, "top_k": 16, "split": "cut0", "parallel": False, "text": punct_text},
        {"preset": eff_preset, "temp": 0.64, "top_p": 0.82, "top_k": 12, "split": "cut5", "parallel": False, "text": punct_text},
    ]
    # Layer 4 Fallback: if a bilingual CJK+English clause slurs English under pure-Mandarin 'chat' ref,
    # immediately promote bilingual 'mix' reference prompt on the very next attempt while preserving continuation commas!
    mix_cfg: dict | None = None
    if resolved_lang_init == "zh" and eff_preset != "mix" and "mix" in (vcfg.get("presets") or {}) and re.search(r"[A-Za-z]", clean_tts):
        mix_cfg = {"preset": "mix", "temp": 0.68, "top_p": 0.85, "top_k": 14, "split": "cut0", "parallel": False, "text": retry_cont_text}

    clipped = np.zeros(int(0.5 * sr), dtype=np.float32)
    chars = []
    best_candidate: tuple[float, np.ndarray, list[dict]] | None = None
    attempt_idx = 0
    last_fail_reason = ""
    succeeded = False

    while True:
        cfg, mix_cfg = _select_next_retry_config(pending_configs, mix_cfg, last_fail_reason)
        if cfg is None:
            break
        attempt_idx += 1
        _, _, cur_preset, ref_wav, ref_txt, ref_lang = resolve_voice_preset(vid, cfg["preset"], reg)
        if not os.path.isfile(ref_wav):
            raise FileNotFoundError(
                f"Reference audio for voice '{vid}' preset '{cur_preset}' does not exist: {ref_wav}"
            )
        resolved_lang = "en" if (_is_en_voice_preset(cur_preset, vcfg, ref_lang) or req_preset == "en") else "zh"
        clean_prompt_txt = normalize_tts_text(ref_txt, lang=ref_lang)
        payload = {
            "text": cfg["text"],
            "text_lang": resolved_lang,
            "ref_audio_path": ref_wav,
            "aux_ref_audio_paths": aux_refs,
            "prompt_text": clean_prompt_txt,
            "prompt_lang": ref_lang,
            "top_k": cfg["top_k"],
            "top_p": cfg["top_p"],
            "temperature": cfg["temp"],
            "text_split_method": cfg["split"],
            "batch_size": 1,
            "speed_factor": speed,
            "fragment_interval": 0.07,
            "seed": 42 + attempt_idx - 1,
            "parallel_infer": cfg["parallel"],
            "repetition_penalty": 1.35,
            "media_type": "wav",
            "streaming_mode": False,
        }
        align16_tmp = cache_dir / f"align16_{key}_{attempt_idx}.wav"
        try:
            req = urllib.request.Request(
                f"{TTS_API_URL}/tts",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with tts_server_lock():
                ensure_voice_weights_on_server(vid, vcfg)
                with NO_PROXY_OPENER.open(req, timeout=180) as resp:
                    raw_bytes = resp.read()

            wav, wav_16k = decode_and_resample_tts_wav(raw_bytes, target_sr=sr, align_sr=16000, cache_dir=cache_dir)
            sf.write(str(align16_tmp), wav_16k, 16000, subtype="PCM_16")

            align_lang = "English" if resolved_lang == "en" else "Chinese"
            res = aligner_obj.align(align16_tmp, clean_tts, language=align_lang)
        finally:
            align16_tmp.unlink(missing_ok=True)
        raw_segs = res.segments or []

        win = max(1, int(0.005 * sr))
        padded = np.pad(np.abs(wav), (0, (-len(wav)) % win))
        # -53 dBFS (0.0022) preserves soft falling-tone sentence-ending vowels/nasals (e.g. '穿', '计', '阅')
        active_wins = np.where(padded.reshape(-1, win).max(axis=1) > 0.0022)[0]
        ac_on_sec = float(active_wins[0] * win) / sr if len(active_wins) > 0 else 0.0
        ac_off_sec = float(min(len(wav), (active_wins[-1] + 1) * win)) / sr if len(active_wins) > 0 else (len(wav) / float(sr))

        if raw_segs:
            first_st = float(raw_segs[0]["start"])
            last_ed = float(raw_segs[-1]["end"])
            eff_start = min(first_st, ac_on_sec) if len(active_wins) > 0 else first_st
            eff_end = max(last_ed, ac_off_sec) if len(active_wins) > 0 else last_ed
            cut_start_sec = max(0.0, eff_start - 0.055)
            cut_end_sec = min(len(wav) / float(sr), eff_end + 0.095)
            i0 = int(round(cut_start_sec * sr))
            i1 = max(i0 + 1, int(round(cut_end_sec * sr)))
            clipped = wav[i0:i1].copy()
            extra_pre_sec = 0.0
            if (eff_start - cut_start_sec) < 0.045:
                extra_pre_sec = 0.045 - (eff_start - cut_start_sec)
                clipped = np.concatenate([np.zeros(int(round(extra_pre_sec * sr)), dtype=np.float32), clipped])

            fade_in_n = min(int(0.008 * sr), len(clipped) // 8)
            fade_out_n = min(int(0.016 * sr), len(clipped) // 6)
            if fade_in_n > 1:
                clipped[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_in_n, dtype=np.float32) / fade_in_n))
            if fade_out_n > 1:
                clipped[-fade_out_n:] *= (0.5 * (1.0 - np.cos(np.pi * np.arange(fade_out_n, dtype=np.float32) / fade_out_n)))[::-1]

            clip_dur = round(len(clipped) / float(sr), 3)
            chars = [
                {
                    "text": s["text"],
                    "start": round(max(0.0, min(clip_dur, float(s["start"]) - cut_start_sec + extra_pre_sec)), 3),
                    "end": round(max(0.0, min(clip_dur, float(s["end"]) - cut_start_sec + extra_pre_sec)), 3),
                }
                for s in raw_segs
            ]
            if chars and chars[-1]["end"] < clip_dur - 0.22:
                chars[-1]["end"] = round(max(chars[-1]["start"] + 0.08, clip_dur - 0.06), 3)
            clipped, chars = compact_intra_clause_silences(clipped, sr, chars, ref_text=clean_tts)
        else:
            clipped = wav.copy()
            chars = []

        asr_lang_hint = _resolve_asr_lang_hint(resolved_lang, clean_tts)
        ok, reason = is_healthy_clause_audio(
            clipped, sr, chars, n_units, asr_engine=asr_obj, expected_text=clean_tts, asr_lang=asr_lang_hint
        )
        worst_gap, _ = _max_silent_mid_gap(clipped, sr, chars, expected_text=clean_tts)
        reason_pen = 0.0
        if not ok:
            if "word_drop" in reason or "collapse" in reason or "truncation" in reason or "en_cjk_bleed" in reason:
                reason_pen += 5.0
            if "en_mispronounced" in reason:
                reason_pen += 3.5
            if reason_pen == 0.0:
                reason_pen = 1.0
        penalty = worst_gap + reason_pen
        if best_candidate is None or penalty < best_candidate[0]:
            best_candidate = (penalty, clipped.copy(), [dict(c) for c in chars])
        if ok:
            succeeded = True
            if attempt_idx > 1:
                print(f"[VoiceClone Guard] Retry #{attempt_idx} succeeded for: {clean_tts} (dur={len(clipped)/sr:.2f}s)")
            break
        last_fail_reason = reason
        print(f"[VoiceClone Guard] Attempt #{attempt_idx} unhealthy ({reason}) for '{clean_tts}' -> retrying...")

    if not succeeded and best_candidate is not None:
        clipped, chars = best_candidate[1], best_candidate[2]
        print(f"[VoiceClone Guard] Selected best-of-N candidate (penalty={best_candidate[0]:.2f}) for '{clean_tts}'")

    clipped = normalize_clause_rms(clipped, target_rms=0.085)
    sf.write(str(wav_cache), clipped, sr, subtype="PCM_16")
    dur = round(len(clipped) / float(sr), 3)
    json_cache.write_text(
        json.dumps({"duration": dur, "chars": chars, "voice": vid, "preset": eff_preset}, ensure_ascii=False),
        encoding="utf-8",
    )
    return wav_cache, dur, chars, vid, eff_preset


def synth_and_align_group(
    raw_texts: list[str],
    preset: str | None,
    speed: float,
    cache_dir: Path,
    aligner,
    voice: str | None = None,
    reg: dict | None = None,
    asr_engine=None,
) -> list[tuple[Path, float, list, str, str]] | None:
    """
    Scene-Level Coherent Prosody Synthesis ('cut0' Single-Pass AR Trajectory):
    Synthesizes 2-5 contiguous scene clauses (preserving '，', '？', '。' contours) in ONE seeded GPT-SoVITS
    pass so RoBERTa + AR GPT keep a continuous, natural vocal trajectory across sentences without abrupt pitch
    steps, then slices clean per-clause WAVs via Qwen3-ForcedAligner + 5ms minimum-RMS valley detection.
    """
    if len(raw_texts) < 2:
        return None
    _, vcfg_pre = resolve_voice_entry(voice, reg)
    req_preset = _bilingual_preset_guard(preset, " ".join(raw_texts), vcfg_pre)
    vid, vcfg, eff_preset, ref_wav, ref_txt, ref_lang = resolve_voice_preset(voice, req_preset, reg)
    if not os.path.isfile(ref_wav):
        return None
    resolved_lang = "en" if (_is_en_voice_preset(eff_preset, vcfg, ref_lang) or req_preset == "en") else "zh"
    norm_list = [normalize_tts_text(t, lang=resolved_lang) for t in raw_texts]
    stripped = [t.rstrip("，,、；; ") for t in norm_list]
    joined = _join_group_clauses(norm_list, resolved_lang=resolved_lang)

    clean_prompt_txt = normalize_tts_text(ref_txt, lang=ref_lang)
    prompt_sig = f"|p={sha256_str(clean_prompt_txt)[:6]}" if clean_prompt_txt != ref_txt else ""
    aux_refs = resolve_voice_aux_refs(vcfg)
    aux_sig = ",".join(Path(p).name for p in aux_refs)
    weight_sig = f"{vid}|{vcfg.get('gpt_weights', '')}|{vcfg.get('sovits_weights', '')}|{Path(ref_wav).name}|{aux_sig}{prompt_sig}"
    g_key = sha256_str(f"v8_coherent_scene_group|{weight_sig}|{eff_preset}|{speed:.3f}|{'||'.join(norm_list)}")
    g_meta_path = cache_dir / f"group_{g_key}.json"
    sr = 48000

    is_cache_only = bool(getattr(aligner, "cache_only", False))
    if g_meta_path.exists():
        try:
            g_meta = json.loads(g_meta_path.read_text(encoding="utf-8"))
            out_cached = []
            for idx, item in enumerate(g_meta["items"]):
                wp = cache_dir / item["wav_name"]
                if not wp.exists():
                    out_cached = []
                    break
                cw, csr = sf.read(str(wp), dtype="float32")
                if not is_cache_only:
                    ok_g, _ = is_healthy_clause_audio(cw, csr, item["chars"], max(1, count_units(norm_list[idx])), expected_text=norm_list[idx])
                    if not ok_g:
                        out_cached = []
                        break
                elif len(cw) == 0:
                    out_cached = []
                    break
                out_cached.append((wp, float(item["duration"]), item["chars"], vid, eff_preset))
            if len(out_cached) == len(raw_texts):
                return out_cached
        except Exception:
            pass

    if hasattr(aligner, "ensure_ready"):
        aligner.ensure_ready()
    aligner_obj = aligner.get_aligner() if hasattr(aligner, "get_aligner") else aligner
    asr_obj = asr_engine.get_asr_guard() if hasattr(asr_engine, "get_asr_guard") else asr_engine

    payload = {
        "text": joined,
        "text_lang": resolved_lang,
        "ref_audio_path": ref_wav,
        "aux_ref_audio_paths": aux_refs,
        "prompt_text": clean_prompt_txt,
        "prompt_lang": ref_lang,
        "top_k": 14,
        "top_p": 0.86,
        "temperature": 0.68,
        "text_split_method": "cut0",
        "batch_size": 1,
        "speed_factor": speed,
        "fragment_interval": 0.07,
        "seed": 42,
        "parallel_infer": False,
        "repetition_penalty": 1.35,
        "media_type": "wav",
        "streaming_mode": False,
    }
    align16_tmp = cache_dir / f"align16_grp_{g_key}.wav"
    try:
        req = urllib.request.Request(
            f"{TTS_API_URL}/tts",
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with tts_server_lock():
            ensure_voice_weights_on_server(vid, vcfg)
            with NO_PROXY_OPENER.open(req, timeout=180) as resp:
                raw_bytes = resp.read()
        wav, wav_16k = decode_and_resample_tts_wav(raw_bytes, target_sr=sr, align_sr=16000, cache_dir=cache_dir)
        if len(wav) < int(0.6 * sr):
            return None
        wav = normalize_clause_rms(wav, target_rms=0.085)
        sf.write(str(align16_tmp), wav_16k, 16000, subtype="PCM_16")

        align_lang = "English" if resolved_lang == "en" else "Chinese"
        res = aligner_obj.align(align16_tmp, joined, language=align_lang)
        align16_tmp.unlink(missing_ok=True)
        raw_segs = res.segments or []
        if len(raw_segs) < len(norm_list) * 2:
            return None

        # Partition aligned segments across norm_list proportionally by spoken char count
        target_counts = [max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", s))) for s in stripped]
        seg_weights = [max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", str(sg.get("text", ""))))) for sg in raw_segs]
        if abs(sum(seg_weights) - sum(target_counts)) > max(4, int(0.25 * sum(target_counts))):
            return None

        buckets: list[list[dict]] = []
        seg_idx = 0
        for b_i, want in enumerate(target_counts):
            if b_i == len(target_counts) - 1:
                buckets.append(raw_segs[seg_idx:])
                break
            acc = 0
            b_segs = []
            while seg_idx < len(raw_segs) - (len(target_counts) - 1 - b_i):
                b_segs.append(raw_segs[seg_idx])
                acc += seg_weights[seg_idx]
                seg_idx += 1
                if acc >= want:
                    break
            if not b_segs:
                return None
            buckets.append(b_segs)

        if any(len(b) == 0 for b in buckets):
            return None

        # Locate clean 5ms minimum-RMS valleys between adjacent clauses + protect final acoustic tail (-53 dBFS)
        total_sec = len(wav) / float(sr)
        win_5ms = max(1, int(0.005 * sr))
        padded_g = np.pad(np.abs(wav), (0, (-len(wav)) % win_5ms))
        active_g = np.where(padded_g.reshape(-1, win_5ms).max(axis=1) > 0.0022)[0]
        ac_on_g = float(active_g[0] * win_5ms) / sr if len(active_g) > 0 else 0.0
        ac_off_g = float(min(len(wav), (active_g[-1] + 1) * win_5ms)) / sr if len(active_g) > 0 else total_sec

        boundaries = [max(0.0, min(float(buckets[0][0]["start"]), ac_on_g) - 0.050)]
        for k in range(len(buckets) - 1):
            prev_st = float(buckets[k][-1]["start"])
            prev_ed = float(buckets[k][-1]["end"])
            next_st = float(buckets[k + 1][0]["start"])
            lo_s = max(0.0, max(prev_st, prev_ed - 0.012))
            hi_s = min(total_sec, max(prev_ed + 0.025, next_st + 0.012))
            i_lo = int(lo_s * sr)
            i_hi = max(i_lo + win_5ms, int(hi_s * sr))
            region = wav[i_lo:i_hi]
            n_w = len(region) // win_5ms
            if n_w < 1:
                best_s = max(0.0, min(total_sec, 0.5 * (prev_ed + next_st)))
            else:
                rms_w = np.sqrt(np.mean(region[:n_w * win_5ms].reshape(n_w, win_5ms) ** 2, axis=1) + 1e-12)
                best_s = lo_s + (int(np.argmin(rms_w)) + 0.5) * 0.005
            boundaries.append(best_s)
        boundaries.append(min(total_sec, max(float(buckets[-1][-1]["end"]), ac_off_g) + 0.095))

        staged_outputs = []
        bad_indices: set[int] = set()
        for k, b_segs in enumerate(buckets):
            c0 = boundaries[k]
            c1 = max(c0 + 0.25, boundaries[k + 1])
            s0 = int(round(c0 * sr))
            s1 = min(len(wav), max(s0 + 1, int(round(c1 * sr))))
            sub_wav = wav[s0:s1].copy()
            fade_in_n = min(int(0.006 * sr), len(sub_wav) // 8)
            fade_out_n = min(int(0.014 * sr), len(sub_wav) // 6) if k == len(buckets) - 1 else min(int(0.006 * sr), len(sub_wav) // 8)
            if fade_in_n > 1:
                sub_wav[:fade_in_n] *= 0.5 * (1.0 - np.cos(np.pi * np.arange(fade_in_n, dtype=np.float32) / fade_in_n))
            if fade_out_n > 1:
                sub_wav[-fade_out_n:] *= (0.5 * (1.0 - np.cos(np.pi * np.arange(fade_out_n, dtype=np.float32) / fade_out_n)))[::-1]
            sub_dur = round(len(sub_wav) / float(sr), 3)
            sub_chars = [
                {
                    "text": sg["text"],
                    "start": round(max(0.0, min(sub_dur, float(sg["start"]) - c0)), 3),
                    "end": round(max(0.0, min(sub_dur, float(sg["end"]) - c0)), 3),
                }
                for sg in b_segs
            ]
            sub_wav, sub_chars = compact_intra_clause_silences(sub_wav, sr, sub_chars, ref_text=norm_list[k])
            sub_dur = round(len(sub_wav) / float(sr), 3)
            n_u = max(1, count_units(norm_list[k]))
            # Pass 1: Fast acoustic + aligner health check per clause (zero Whisper calls yet!)
            ok_ac, _ = is_healthy_clause_audio(sub_wav, sr, sub_chars, n_u, asr_engine=None, expected_text=norm_list[k])
            if not ok_ac:
                bad_indices.add(k)
            staged_outputs.append((k, sub_wav, sub_dur, sub_chars))

        # Pass 2: Single whole-group Whisper ASR verification (cuts M Whisper calls -> 1!)
        # Only bisect per-clause if the group-level check flags a word drop or slur.
        if asr_obj is not None and len(bad_indices) < len(norm_list):
            grp_asr_lang = _resolve_asr_lang_hint(resolved_lang, " ".join(norm_list))
            grp_asr_ok, grp_asr_reason = verify_group_audio_asr(
                wav_16k, 16000, norm_list, asr_obj, asr_lang=grp_asr_lang
            )
            if not grp_asr_ok:
                found_specific = False
                for k, sub_wav, _sub_dur, sub_chars in staged_outputs:
                    if k in bad_indices:
                        continue
                    n_u = max(1, count_units(norm_list[k]))
                    cl_asr_lang = _resolve_asr_lang_hint(resolved_lang, norm_list[k])
                    ok_k, _ = is_healthy_clause_audio(
                        sub_wav, sr, sub_chars, n_u, asr_engine=asr_obj, expected_text=norm_list[k], asr_lang=cl_asr_lang
                    )
                    if not ok_k:
                        bad_indices.add(k)
                        found_specific = True
                if not found_specific and not bad_indices:
                    print(f"[GroupProsody Fallback] Group ASR flagged ({grp_asr_reason}) -> falling back to single-clause.")
                    return None

        if len(bad_indices) >= len(norm_list):
            return None

        results: list[tuple[Path, float, list, str, str]] = []
        meta_items: list[dict] = []
        for k, sub_wav, sub_dur, sub_chars in staged_outputs:
            if k in bad_indices:
                # Partial-salvage: keep healthy coherent group slices and re-synthesize ONLY the failing clause!
                wp, c_dur, c_chars, c_vid, c_preset = synth_and_align_clause(
                    raw_texts[k], eff_preset, speed, cache_dir, aligner, voice=vid, reg=reg, asr_engine=asr_engine
                )
                results.append((wp, c_dur, c_chars, c_vid, c_preset))
                meta_items.append({"wav_name": wp.name, "duration": c_dur, "chars": c_chars})
            else:
                wav_name = f"group_{g_key}_{k:02d}.wav"
                wp = cache_dir / wav_name
                sf.write(str(wp), sub_wav, sr, subtype="PCM_16")
                results.append((wp, sub_dur, sub_chars, vid, eff_preset))
                meta_items.append({"wav_name": wav_name, "duration": sub_dur, "chars": sub_chars})

        g_meta_path.write_text(json.dumps({"items": meta_items}, ensure_ascii=False), encoding="utf-8")
        return results
    except Exception as exc:
        align16_tmp.unlink(missing_ok=True)
        print(f"[GroupProsody Fallback] Group synthesis fell back to single-clause ({exc})")
        return None


from .audio_fx import make_warm_sfx, render_ducked_bgm_track, resolve_bgm_file, resolve_sfx_file  # noqa: F401


class _LazyTTSRuntime:
    """Defer TTS server check, ForcedAligner, and Whisper ASR loading until cache miss (warm MLX daemon by default)."""

    def __init__(self, enable_asr_guard: bool = True, use_daemon: bool | None = None):
        self.enable_asr_guard = enable_asr_guard
        self.use_daemon = is_mlx_daemon_enabled() if use_daemon is None else bool(use_daemon)
        self._tts_ready = self._daemon_checked = self._asr_loaded = False
        self._daemon_url: str | None = None
        self._aligner = self._asr_guard = None

    def ensure_ready(self) -> None:
        if not self._tts_ready:
            ensure_tts_server()
            self._tts_ready = True

    def _get_daemon_url(self) -> str | None:
        if not self.use_daemon:
            return None
        if not self._daemon_checked:
            self._daemon_checked = True
            try:
                self._daemon_url = ensure_mlx_audio_daemon()
            except Exception as exc:
                print(f"[MLX Daemon] Unavailable ({exc}); falling back to in-process MLX models.")
                self._daemon_url = None
        return self._daemon_url

    def get_aligner(self):
        if self._aligner is None:
            daemon_url = self._get_daemon_url()
            self._aligner = (
                RemoteSTTEngineClient(DEFAULT_ALIGNER_MODEL, base_url=daemon_url, disable_vad_pretrim=False)
                if daemon_url
                else create_local_stt_engine(DEFAULT_ALIGNER_MODEL, disable_vad_pretrim=False)
            )
        return self._aligner

    def get_asr_guard(self):
        if not self._asr_loaded:
            self._asr_loaded = True
            if self.enable_asr_guard:
                daemon_url = self._get_daemon_url()
                if daemon_url:
                    self._asr_guard = RemoteSTTEngineClient(DEFAULT_ASR_MODEL, base_url=daemon_url, disable_vad_pretrim=True)
                    print(f"[ASR Guard] Connected to warm MLX Audio Daemon ({daemon_url}) for whisper-large-v3-turbo.")
                else:
                    try:
                        self._asr_guard = create_local_stt_engine(DEFAULT_ASR_MODEL, disable_vad_pretrim=True)
                        print("[ASR Guard] Loaded local whisper-large-v3-turbo (VAD pretrim off) for zero-word-drop verification.")
                    except Exception as exc:
                        print(f"[ASR Guard] Whisper local check unavailable ({exc}); relying on aligner & acoustic guard.")
                        self._asr_guard = None
        return self._asr_guard
