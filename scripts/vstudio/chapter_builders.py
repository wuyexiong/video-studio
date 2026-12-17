"""Clone/passthrough/dry-preview chapter builders, SRT export, 2x3 QA contact sheet, and 16-band vocal waveform."""

import json
import re
import subprocess
from pathlib import Path
import numpy as np
import soundfile as sf

from .config import DEFAULT_VOICE_ID, FFMPEG, sha256_str
from .avatar import extract_clause_avatar_mood, extract_scene_avatar_fields
from .voice_registry import load_voice_registry
from .text_norm import count_units, extract_clause_review_text, normalize_project_clauses, normalize_tts_text
from .audio_guards import ensure_comma_pauses
from .audio_fx import (
    build_chapter_fx_hash_payload,
    master_or_load_voice_stem,
    mix_chapter_audio_fx,
    parse_sfx_cue,
    prepare_chapter_bgm_runtime,
    resolve_pause_scale,
)
from .tts_synth import (
    KINETIC_SFX_PRIMITIVES,
    PODCAST_MASTER_AF,
    _LazyTTSRuntime,
    _plan_scene_clause_groups,
    compute_semantic_pause_ms,
    synth_and_align_clause,
    synth_and_align_group,
)


_CLAUSE_MOOD_GAIN = {
    "alert": 1.14,       # +1.1 dB warning / punch
    "emphasize": 1.12,   # +1.0 dB thesis punch
    "question": 1.06,    # +0.5 dB lifted curiosity
    "idea": 1.06,
    "approve": 1.04,
    "wait": 0.94,        # -0.5 dB reflective setup
    "inspect": 0.96,
}


def _resolve_clause_pause_override(cl: dict) -> int | None:
    """Resolve optional per-clause pause override (`pause_after_ms` or alias `pause_ms`), clamped to 0..5000ms."""
    if not isinstance(cl, dict):
        return None
    raw = cl.get("pause_after_ms")
    if raw is None:
        raw = cl.get("pause_ms")
    if raw is None or isinstance(raw, bool):
        return None
    try:
        return max(0, min(5000, int(round(float(raw)))))
    except (TypeError, ValueError):
        return None


def _compute_clause_gap_ms(
    cl: dict,
    tts_txt: str,
    c_idx: int,
    clauses_in: list[dict],
    s_idx: int,
    scenes_in: list[dict],
    sc: dict,
    ch: dict,
    multi_chapter: bool,
    speed: float,
    p_scale: float,
) -> int:
    """Resolve explicit per-clause pause or compute semantic pause with pause_scale."""
    cl_pause = _resolve_clause_pause_override(cl)
    if cl_pause is not None:
        return cl_pause
    next_tts: str | None = None
    if c_idx + 1 < len(clauses_in):
        nxt = clauses_in[c_idx + 1]
        next_tts = nxt.get("tts_text") or nxt["display_text"]
    elif s_idx + 1 < len(scenes_in) and scenes_in[s_idx + 1].get("clauses"):
        nxt = scenes_in[s_idx + 1]["clauses"][0]
        next_tts = nxt.get("tts_text") or nxt["display_text"]
    is_sc_end = c_idx == len(clauses_in) - 1
    return compute_semantic_pause_ms(
        tts_txt=tts_txt,
        next_tts_txt=next_tts,
        is_scene_end=is_sc_end,
        is_chapter_end=is_sc_end and (s_idx == len(scenes_in) - 1),
        scene_pause_override=sc.get("pause_after_ms"),
        chapter_tail_override=ch.get("chapter_tail_pause_ms"),
        multi_chapter=multi_chapter,
        speed_factor=speed,
        pause_scale=p_scale,
    )


def _pad_audio_to_video_frames(arr: np.ndarray, sr: int, fps: int, min_frames: int = 30) -> np.ndarray:
    """Pad mono PCM float32 array to exact video-frame sample boundaries (and >= min_frames floor)."""
    samples_per_frame = max(1, sr // max(1, fps))
    min_total = max(samples_per_frame, int(min_frames) * samples_per_frame)
    out = arr
    if len(out) < min_total:
        out = np.concatenate([out, np.zeros(min_total - len(out), dtype=np.float32)])
    rem = len(out) % samples_per_frame
    if rem != 0:
        out = np.concatenate([out, np.zeros(samples_per_frame - rem, dtype=np.float32)])
    return out


class TTSCacheMissError(RuntimeError):
    """Raised when `forbid_tts_synth=True` encounters an uncached TTS clause or group."""


class _CacheOnlyTTSRuntime:
    """Guard runtime ensuring BGM-only remixes 100% skip TTS synthesis and MLX forced alignment."""

    cache_only: bool = True

    def ensure_ready(self) -> None:
        raise TTSCacheMissError("TTS synthesis is forbidden during cached audio-only BGM remix.")

    def get_aligner(self):
        raise TTSCacheMissError("Forced alignment is forbidden during cached audio-only BGM remix.")

    def get_asr_guard(self):
        return None


def build_chapters_clone_mode(
    proj: dict,
    cache_dir: Path,
    speed_default: float,
    fps: int = 30,
    voice_override: str | None = None,
    on_chapter_done=None,
    proj_dir: Path | None = None,
    forbid_tts_synth: bool = False,
) -> list[dict]:
    normalize_project_clauses(proj)
    reg = load_voice_registry()
    default_voice = voice_override or proj.get("default_voice") or proj.get("voice") or reg.get("default_voice", DEFAULT_VOICE_ID)
    tts_rt = _CacheOnlyTTSRuntime() if forbid_tts_synth else _LazyTTSRuntime(enable_asr_guard=bool(proj.get("asr_guard", True)))

    sr = 48000
    chapters_out = []
    total_samples_acc = 0
    chapters_in = proj["chapters"]
    enable_group_tts = bool(proj.get("coherent_group_tts", True))
    enable_ambient_bed = bool(proj.get("ambient_bed", False))
    auto_mood_presets = bool(proj.get("auto_mood_presets", False))
    bgm_cfg = proj.get("bgm")
    total_active_ch = max(1, sum(1 for c in chapters_in if any(not bool(s.get("disabled")) for s in c.get("scenes", []))))
    seg_elapsed_samples: dict[int, int] = {}
    default_sfx_gain_db = float(proj["sfx_gain_db"]) if proj.get("sfx_gain_db") is not None else None

    for ch_idx, ch in enumerate(chapters_in):
        chunks = [np.zeros(int(0.10 * sr), dtype=np.float32)]
        cur = 0.10
        scenes_payload = []
        captions_payload = []
        sfx_list: list[tuple[float, str, float | None, str]] = []

        scenes_in = [sc for sc in ch.get("scenes", []) if not bool(sc.get("disabled"))]
        if not scenes_in:
            continue
        for s_idx, sc in enumerate(scenes_in):
            sc_start = cur
            raw_sc_sfx = sc.get("sfx")
            default_kind = "warm_pop" if s_idx == 0 else "soft_transition"
            if raw_sc_sfx is None:
                if s_idx == 0 or sc.get("primitive") in KINETIC_SFX_PRIMITIVES:
                    sfx_list.append((max(0.01, sc_start - 0.045), default_kind, default_sfx_gain_db, "start"))
            else:
                parsed_sc_sfx = parse_sfx_cue(raw_sc_sfx, default_kind, default_sfx_gain_db)
                if parsed_sc_sfx is not None:
                    sk, sg, soff, salign = parsed_sc_sfx
                    sfx_list.append((max(0.01, sc_start + soff), sk, sg, salign))

            sc_voice = voice_override or sc.get("voice") or ch.get("voice") or default_voice
            preset = sc.get("preset") or proj.get("default_preset")
            speed = float(sc.get("speed") or speed_default)
            p_scale = resolve_pause_scale(proj, ch, sc)
            clauses_in = sc.get("clauses", [])
            clauses_out = []

            # Pre-synthesize scene clauses using Scene-Level Coherent AR grouping (up to 5 clauses / 88 units across punctuation)
            sc_mood = sc.get("avatarMood") if isinstance(sc.get("avatarMood"), str) else None
            synthed_clauses: list[tuple[Path, float, list, str, str] | None] = [None] * len(clauses_in)
            planned_groups = _plan_scene_clause_groups(
                clauses_in=clauses_in,
                sc_voice=sc_voice,
                preset=preset,
                reg=reg,
                voice_override=voice_override,
                enable_group_tts=enable_group_tts,
                scene_mood=sc_mood,
                auto_mood_presets=auto_mood_presets,
            )
            for grp_indices, grp_texts, v0, p0 in planned_groups:
                if len(grp_indices) >= 2:
                    try:
                        grp_res = synth_and_align_group(grp_texts, p0, speed, cache_dir, tts_rt, voice=v0, reg=reg, asr_engine=tts_rt)
                    except TTSCacheMissError:
                        grp_res = None
                    if grp_res and len(grp_res) == len(grp_indices):
                        for k_pos, orig_i in enumerate(grp_indices):
                            synthed_clauses[orig_i] = grp_res[k_pos]
                        continue
                for orig_i, single_t in zip(grp_indices, grp_texts):
                    synthed_clauses[orig_i] = synth_and_align_clause(single_t, p0, speed, cache_dir, tts_rt, voice=v0, reg=reg, asr_engine=tts_rt)

            for c_idx, cl in enumerate(clauses_in):
                tts_txt = cl.get("tts_text") or cl["display_text"]
                disp_txt = cl["display_text"]
                res_tuple = synthed_clauses[c_idx]
                assert res_tuple is not None
                wav_p, c_dur, rel_chars, used_vid, used_preset = res_tuple
                samples, _ = sf.read(str(wav_p), dtype="float32")
                samples, rel_chars = ensure_comma_pauses(samples, sr, rel_chars, ref_text=tts_txt)
                c_dur = round(len(samples) / float(sr), 3)
                eff_mood = (extract_clause_avatar_mood(cl) or sc_mood or "").strip().lower()
                mood_gain = _CLAUSE_MOOD_GAIN.get(eff_mood, 0.96 if sc.get("primitive") == "chapter_card" else 1.0)
                if mood_gain != 1.0:
                    samples = np.clip(samples * float(mood_gain), -0.92, 0.92).astype(np.float32)
                chunks.append(samples)

                abs_chars = [
                    {"text": it["text"], "start": round(cur + it["start"], 3), "end": round(cur + it["end"], 3)}
                    for it in rel_chars
                ]
                c_start = abs_chars[0]["start"] if abs_chars else round(cur, 3)
                c_end = abs_chars[-1]["end"] if abs_chars else round(cur + c_dur, 3)
                c_obj = {
                    "sceneId": sc["id"],
                    "clauseIndex": c_idx,
                    "voice": used_vid,
                    "preset": used_preset,
                    "displayText": disp_txt,
                    "ttsText": tts_txt,
                    "start": c_start,
                    "end": c_end,
                    "chars": abs_chars,
                }
                cl_mood = extract_clause_avatar_mood(cl)
                if cl_mood:
                    c_obj["avatarMood"] = cl_mood
                cl_rev = extract_clause_review_text(cl)
                if cl_rev:
                    c_obj["reviewText"] = cl_rev
                if isinstance(cl, dict) and cl.get("sfx") is not None:
                    parsed_cl_sfx = parse_sfx_cue(cl.get("sfx"), "click-soft", default_sfx_gain_db)
                    if parsed_cl_sfx is not None:
                        csk, csg, csoff, csalign = parsed_cl_sfx
                        sfx_list.append((max(0.01, c_start + csoff), csk, csg, csalign))
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)

                cur += c_dur
                gap_ms = _compute_clause_gap_ms(
                    cl, tts_txt, c_idx, clauses_in, s_idx, scenes_in, sc, ch, len(chapters_in) > 1, speed, p_scale
                )
                chunks.append(np.zeros(int((gap_ms / 1000.0) * sr), dtype=np.float32))
                cur += gap_ms / 1000.0

            sc_end = round(cur, 3)
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_start if s_idx > 0 else 0.0, 3),
                "end": sc_end,
                "duration": round(sc_end - (sc_start if s_idx > 0 else 0.0), 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
                **extract_scene_avatar_fields(sc),
            })

        dry_arr = _pad_audio_to_video_frames(
            np.concatenate(chunks) if chunks else np.zeros(int(1.0 * sr), dtype=np.float32),
            sr=sr,
            fps=fps,
        )

        active_ch_num = len(chapters_out) + 1
        eff_bgm, bgm_fp, ch_bgm_start_sec, bgm_seg_idx = prepare_chapter_bgm_runtime(
            bgm_cfg, proj_dir=proj_dir, chapter_number=active_ch_num, total_chapters=total_active_ch,
            total_samples_acc=total_samples_acc, seg_elapsed_samples=seg_elapsed_samples, sr=sr,
        )
        ch_hash_payload = build_chapter_fx_hash_payload(
            proj=proj, ch=ch, scenes_in=scenes_in, scenes_payload=scenes_payload,
            reg=reg, default_voice=default_voice, fps=fps, speed_default=speed_default,
            enable_ambient_bed=enable_ambient_bed, enable_group_tts=enable_group_tts,
            bgm_fp=bgm_fp, ch_start_sec_est=ch_bgm_start_sec,
            default_sfx_gain_db=default_sfx_gain_db, proj_dir=proj_dir,
            resolve_clause_pause_fn=_resolve_clause_pause_override,
        )
        ch_hash = sha256_str(json.dumps(ch_hash_payload, ensure_ascii=False, sort_keys=True))
        ch_wav = cache_dir / f"chap_{ch_idx + 1:02d}_{ch_hash}.wav"
        if not ch_wav.exists():
            norm_v = master_or_load_voice_stem(
                dry_arr=dry_arr, ch_hash_payload=ch_hash_payload, ch_idx=ch_idx,
                cache_dir=cache_dir, sr=sr, fps=fps, podcast_master_af=PODCAST_MASTER_AF,
                pad_fn=_pad_audio_to_video_frames,
            )
            mix = mix_chapter_audio_fx(
                norm_v=norm_v, sfx_list=sfx_list, bgm_cfg=eff_bgm,
                enable_ambient_bed=enable_ambient_bed, chapter_start_sec=ch_bgm_start_sec,
                scenes_payload=scenes_payload, sr=sr, proj_dir=proj_dir,
                is_first_chapter=(active_ch_num == 1), is_last_chapter=(active_ch_num == total_active_ch),
            )
            sf.write(str(ch_wav), mix, sr, subtype="PCM_16")

        real_info = sf.info(str(ch_wav))
        if bgm_seg_idx is not None:
            seg_elapsed_samples[bgm_seg_idx] = seg_elapsed_samples.get(bgm_seg_idx, 0) + real_info.frames
        ch_start_offset = round(total_samples_acc / float(real_info.samplerate), 3)
        ch_dur = round(real_info.frames / float(real_info.samplerate), 3)
        if scenes_payload:
            scenes_payload[-1]["end"] = ch_dur
            scenes_payload[-1]["duration"] = round(ch_dur - scenes_payload[-1]["start"], 3)

        ch_obj = {
            "chapterIndex": len(chapters_out) + 1,
            "chapterTitle": ch.get("title", f"Chapter {len(chapters_out) + 1}"),
            "chapterStartOffsetSec": ch_start_offset,
            "chapterDurationSec": ch_dur,
            "audioAbsPath": str(ch_wav),
            "scenes": scenes_payload,
            "captions": captions_payload,
        }
        chapters_out.append(ch_obj)
        if on_chapter_done is not None:
            on_chapter_done(ch_obj)
        total_samples_acc += real_info.frames

    if not chapters_out:
        raise ValueError("Project has no enabled scenes to build.")
    global_total_sec = round(total_samples_acc / float(sr), 3)
    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = global_total_sec
    return chapters_out


def _ffmpeg_concat_escape(p: Path) -> str:
    return str(p).replace("'", "'\\''")


def _partition_aligned_segments(raw_segs: list[dict], texts: list[str], lang: str = "zh") -> list[list[dict]]:
    """Partition ForcedAligner segments across clauses by cumulative spoken-character weight to prevent drift."""
    if not texts:
        return []
    if not raw_segs:
        return [[] for _ in texts]

    target_weights = [
        max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", normalize_tts_text(t, lang=lang))))
        for t in texts
    ]
    seg_weights = [
        max(1, len(re.findall(r"[\u4e00-\u9fffA-Za-z0-9]", str(sg.get("text", "")))))
        for sg in raw_segs
    ]
    total_target_w = max(1, sum(target_weights))
    total_seg_w = max(1, sum(seg_weights))

    buckets: list[list[dict]] = []
    seg_idx = 0
    cum_target_w = 0
    cum_seg_w = 0
    n_texts = len(texts)
    n_segs = len(raw_segs)

    for b_i, tw in enumerate(target_weights):
        if b_i == n_texts - 1:
            buckets.append(raw_segs[seg_idx:])
            break
        cum_target_w += tw
        goal_seg_w = total_seg_w * (cum_target_w / float(total_target_w))
        remaining_clauses = n_texts - 1 - b_i
        b_segs: list[dict] = []
        while seg_idx < n_segs:
            if len(b_segs) >= 1 and (n_segs - seg_idx) <= remaining_clauses:
                break
            if len(b_segs) >= 1 and cum_seg_w >= goal_seg_w:
                break
            b_segs.append(raw_segs[seg_idx])
            cum_seg_w += seg_weights[seg_idx]
            seg_idx += 1
        buckets.append(b_segs)

    return buckets


def build_chapters_passthrough_mode(
    proj: dict,
    raw_voice_path: Path,
    cache_dir: Path,
    fps: int = 30,
    proj_dir: Path | None = None,
    on_chapter_done=None,
) -> list[dict]:
    """
    Mode 2: Human Raw Recording Passthrough (.wav/.m4a/.mp3).
    Auto-trims stutters/dead-air (>550ms -> 280ms breath), masters to -16.5 LUFS (LRA 3.5 LU),
    force-aligns full script with Qwen3-ForcedAligner (via warm MLX daemon when enabled), and slices into chapter chunks.
    """
    sr = 48000
    clean_full = cache_dir / f"human_clean_v2_{sha256_str(str(raw_voice_path) + str(raw_voice_path.stat().st_mtime))}.wav"
    if not clean_full.exists():
        subprocess.run([
            FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(raw_voice_path),
            "-af", (
                "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-40dB:start_silence=0.08:"
                "stop_periods=-1:stop_duration=0.55:stop_threshold=-40dB:stop_silence=0.28,"
                + PODCAST_MASTER_AF
            ),
            "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(clean_full)
        ], check=True)

    full_audio, _ = sf.read(str(clean_full), dtype="float32")
    total_audio_sec = len(full_audio) / float(sr)

    normalize_project_clauses(proj)
    # Flatten all enabled clauses to align against the full recording
    active_chapters = []
    for ch in proj["chapters"]:
        enabled_sc = [sc for sc in ch.get("scenes", []) if not bool(sc.get("disabled"))]
        if enabled_sc:
            active_chapters.append({**ch, "scenes": enabled_sc})
    if not active_chapters:
        raise ValueError("Project has no enabled scenes to align.")

    flat_clauses = []
    for ch_i, ch in enumerate(active_chapters):
        for sc_i, sc in enumerate(ch.get("scenes", [])):
            for cl_i, cl in enumerate(sc.get("clauses", [])):
                txt = cl.get("tts_text") or cl["display_text"]
                flat_clauses.append((ch_i, sc_i, cl_i, txt, cl["display_text"], sc))

    proj_lang = "en" if proj.get("default_preset") == "en" else "zh"
    full_script = " ".join(normalize_tts_text(item[3], lang="en") if proj_lang == "en" else item[3] for item in flat_clauses)
    align_lang = "English" if proj_lang == "en" else "Chinese"
    aligner = _LazyTTSRuntime(enable_asr_guard=False).get_aligner()
    aligned = aligner.align(clean_full, full_script, language=align_lang)
    items = aligned.segments or []

    # Map aligned tokens back onto clauses by proportional cumulative character weight
    buckets = _partition_aligned_segments(items, [item[3] for item in flat_clauses], lang=proj_lang)
    clause_spans = {}
    prev_ed = 0.0
    for (ch_i, sc_i, cl_i, tts_txt, disp_txt, _), sub in zip(flat_clauses, buckets):
        if sub:
            st = float(sub[0]["start"])
            ed = max(st, float(sub[-1]["end"]))
            chars = [{"text": x["text"], "start": float(x["start"]), "end": float(x["end"])} for x in sub]
            prev_ed = ed
        else:
            st = ed = prev_ed
            chars = []
        clause_spans[(ch_i, sc_i, cl_i)] = (st, ed, tts_txt, disp_txt, chars)

    def _chapter_first_start(ch_idx_lookup: int) -> float | None:
        ch_obj = chapters_in[ch_idx_lookup]
        for s_i, sc_obj in enumerate(ch_obj.get("scenes", [])):
            for c_i in range(len(sc_obj.get("clauses", []))):
                span = clause_spans.get((ch_idx_lookup, s_i, c_i))
                if span is not None:
                    return span[0]
        return None

    chapters_out = []
    chapters_in = active_chapters
    total_samples_acc = 0

    for ch_i, ch in enumerate(chapters_in):
        sc_list = ch.get("scenes", [])
        first_st = _chapter_first_start(ch_i)
        cur_offset_sec = total_samples_acc / float(sr)
        ch_start_abs = 0.0 if ch_i == 0 else max(0.0, (first_st if first_st is not None else cur_offset_sec) - 0.12)
        if ch_i < len(chapters_in) - 1:
            next_st = _chapter_first_start(ch_i + 1)
            ch_end_abs = max(ch_start_abs + 1.0, (next_st - 0.12) if next_st is not None else (ch_start_abs + 1.0))
        else:
            ch_end_abs = max(ch_start_abs + 1.0, total_audio_sec)

        s0 = max(0, min(len(full_audio), int(ch_start_abs * sr)))
        s1 = max(s0, min(len(full_audio), int(ch_end_abs * sr)))
        ch_arr = _pad_audio_to_video_frames(full_audio[s0:s1].copy(), sr=sr, fps=fps)
        ch_dur = round(len(ch_arr) / float(sr), 3)

        scenes_payload = []
        captions_payload = []
        for sc_i, sc in enumerate(sc_list):
            clauses_out = []
            for cl_i, cl in enumerate(sc.get("clauses", [])):
                span = clause_spans.get((ch_i, sc_i, cl_i))
                if span is None:
                    continue
                st, ed, tts_t, disp_t, chs = span
                rel_st = round(max(0.0, st - ch_start_abs), 3)
                rel_ed = round(min(ch_dur, max(rel_st, ed - ch_start_abs)), 3)
                rel_chs = [
                    {"text": x["text"], "start": round(max(0.0, x["start"] - ch_start_abs), 3), "end": round(min(ch_dur, x["end"] - ch_start_abs), 3)}
                    for x in chs
                ]
                c_obj = {
                    "sceneId": sc["id"],
                    "clauseIndex": cl_i,
                    "displayText": disp_t,
                    "ttsText": tts_t,
                    "start": rel_st,
                    "end": rel_ed,
                    "chars": rel_chs,
                }
                cl_mood = extract_clause_avatar_mood(cl)
                if cl_mood:
                    c_obj["avatarMood"] = cl_mood
                cl_rev = extract_clause_review_text(cl)
                if cl_rev:
                    c_obj["reviewText"] = cl_rev
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)

            sc_rel_start = 0.0 if sc_i == 0 else (clauses_out[0]["start"] if clauses_out else 0.0)
            if sc_i < len(sc_list) - 1:
                next_span = clause_spans.get((ch_i, sc_i + 1, 0))
                next_cl_st = max(sc_rel_start, next_span[0] - ch_start_abs) if next_span else sc_rel_start
                sc_rel_end = round(next_cl_st, 3)
            else:
                sc_rel_end = ch_dur
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_rel_start, 3),
                "end": round(max(sc_rel_start + 0.2, sc_rel_end), 3),
                "duration": round(max(0.2, sc_rel_end - sc_rel_start), 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
                **extract_scene_avatar_fields(sc),
            })

        if ch_i == 0:
            pt_seg_elapsed: dict[int, int] = {}
        eff_bgm, bgm_fp, ch_bgm_start_sec, bgm_seg_idx = prepare_chapter_bgm_runtime(
            proj.get("bgm"), proj_dir=proj_dir, chapter_number=ch_i + 1, total_chapters=len(chapters_in),
            total_samples_acc=total_samples_acc, seg_elapsed_samples=pt_seg_elapsed, sr=sr,
        )
        bgm_sig = f"|bgm={json.dumps(bgm_fp, sort_keys=True)}|off={ch_bgm_start_sec}" if bgm_fp else ""
        ch_wav = cache_dir / f"human_chap_{ch_i + 1:02d}_{sha256_str(f'{clean_full.name}|{s0}|{s1}|{fps}{bgm_sig}')}.wav"
        if not ch_wav.exists():
            out_arr = (
                mix_chapter_audio_fx(
                    norm_v=ch_arr, sfx_list=[], bgm_cfg=eff_bgm, enable_ambient_bed=False,
                    chapter_start_sec=ch_bgm_start_sec, scenes_payload=scenes_payload,
                    sr=sr, proj_dir=proj_dir, is_first_chapter=(ch_i == 0), is_last_chapter=(ch_i == len(chapters_in) - 1),
                )
                if bgm_fp
                else ch_arr
            )
            sf.write(str(ch_wav), out_arr, sr, subtype="PCM_16")
        if bgm_seg_idx is not None:
            pt_seg_elapsed[bgm_seg_idx] = pt_seg_elapsed.get(bgm_seg_idx, 0) + len(ch_arr)

        ch_obj = {
            "chapterIndex": ch_i + 1, "chapterTitle": ch.get("title", f"Chapter {ch_i + 1}"),
            "chapterStartOffsetSec": round(total_samples_acc / float(sr), 3), "chapterDurationSec": ch_dur,
            "audioAbsPath": str(ch_wav), "scenes": scenes_payload, "captions": captions_payload,
        }
        chapters_out.append(ch_obj)
        if on_chapter_done is not None:
            on_chapter_done(ch_obj)
        total_samples_acc += len(ch_arr)

    total_global_sec = round(total_samples_acc / float(sr), 3)
    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = total_global_sec
    return chapters_out


def _format_srt_timestamp(sec: float) -> str:
    ms = int(round(max(0.0, float(sec)) * 1000))
    hh, rem = divmod(ms, 3600000)
    mm, rem = divmod(rem, 60000)
    ss, mmm = divmod(rem, 1000)
    return f"{hh:02d}:{mm:02d}:{ss:02d},{mmm:03d}"


def _write_srt_rows(chapters: list[dict], out_srt: Path, *, use_review: bool = False) -> None:
    lines, idx = [], 1
    for ch in chapters:
        off = ch["chapterStartOffsetSec"]
        for cap in ch["captions"]:
            txt = (str(cap.get("reviewText") or "").strip() or cap["displayText"]) if use_review else cap["displayText"]
            lines.append(f"{idx}\n{_format_srt_timestamp(off + cap['start'])} --> {_format_srt_timestamp(off + cap['end'])}\n{txt}\n")
            idx += 1
    out_srt.write_text("\n".join(lines), encoding="utf-8")


def export_srt(chapters: list[dict], out_srt: Path) -> None:
    _write_srt_rows(chapters, out_srt, use_review=False)


def export_review_srt(chapters: list[dict], out_srt: Path) -> Path | None:
    """Export companion reference-translation SRT (e.g. `<slug>.zh.srt`) when clauses carry `reviewText`."""
    if not any(str(cap.get("reviewText") or "").strip() for ch in chapters for cap in ch.get("captions", [])):
        return None
    _write_srt_rows(chapters, out_srt, use_review=True)
    return out_srt


def build_qa_sheet_ffmpeg_cmd(video_path: Path, out_jpg: Path, total_dur_sec: float) -> list[str]:
    """
    Build a fast O(1) keyframe-seeking FFmpeg command that samples 6 evenly spaced timestamps
    (8%, 24%, 41%, 58%, 75%, 92%) into a single 1920x1620 (2x3 grid of 960x540 16:9 tiles) JPEG
    so post-render visual QA takes 1 image read (~1.1k Vision tokens) instead of 6 separate 1080p reads.
    """
    dur = max(0.6, float(total_dur_sec))
    ratios = (0.08, 0.24, 0.41, 0.58, 0.75, 0.92)
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error"]
    for r in ratios:
        ts = max(0.0, min(dur - 0.15, dur * r))
        cmd.extend(["-ss", f"{ts:.3f}", "-i", str(video_path)])
    scale_parts = [f"[{i}:v]scale=960:540:flags=lanczos[v{i}]" for i in range(6)]
    inputs_join = "".join(f"[v{i}]" for i in range(6))
    layout = "0_0|960_0|0_540|960_540|0_1080|960_1080"
    f_complex = ";".join(scale_parts) + f";{inputs_join}xstack=inputs=6:layout={layout}[out]"
    cmd.extend(["-filter_complex", f_complex, "-map", "[out]", "-frames:v", "1", "-q:v", "3", str(out_jpg)])
    return cmd


def generate_qa_contact_sheet(video_path: Path, out_jpg: Path, total_dur_sec: float) -> Path | None:
    try:
        subprocess.run(build_qa_sheet_ffmpeg_cmd(video_path, out_jpg, total_dur_sec), check=True)
        return out_jpg if out_jpg.is_file() else None
    except Exception as exc:
        print(f"[QA Sheet Warn] Could not generate QA contact sheet: {exc}")
        return None


def compute_voice_waveform_frames(wav_path: str, fps: int = 30, n_bars: int = 16) -> list[list[float]]:
    """Compute per-frame multi-band vocal waveform bars (0.0..1.0) using vectorized batched FFT + sidecar cache."""
    wp = Path(wav_path)
    wf_cache = wp.with_name(f".wf_{wp.stem}_{int(fps)}fps_{int(n_bars)}b.json") if wp.parent.name == ".vstudio_cache" else None
    if wf_cache is not None and wf_cache.is_file():
        try:
            if wf_cache.stat().st_mtime >= wp.stat().st_mtime:
                cached_wf = json.loads(wf_cache.read_text(encoding="utf-8"))
                if isinstance(cached_wf, list) and cached_wf:
                    return cached_wf
        except Exception:
            pass

    audio, sr = sf.read(wav_path, dtype="float32")
    if audio.ndim > 1:
        audio = audio[:, 0]
    total_samples = len(audio)
    if total_samples == 0:
        return []

    total_frames = max(1, int(np.ceil((total_samples / float(sr)) * fps)))
    win_half = max(256, int(sr * 0.024))
    win_len = 2 * win_half
    half_bars_n = n_bars // 2
    band_edges_hz = np.geomspace(95.0, 4200.0, half_bars_n + 1)
    mirror_order = list(range(half_bars_n - 1, -1, -1)) + list(range(half_bars_n))

    padded = np.pad(audio, (win_half, win_half), mode="constant")
    hann = np.hanning(win_len).astype(np.float32)
    freqs = np.fft.rfftfreq(win_len, d=1.0 / sr)
    band_indices = [
        np.where((freqs >= band_edges_hz[b_i]) & (freqs < band_edges_hz[b_i + 1]))[0]
        if np.any((freqs >= band_edges_hz[b_i]) & (freqs < band_edges_hz[b_i + 1]))
        else np.array([int(np.argmin(np.abs(freqs - 0.5 * (band_edges_hz[b_i] + band_edges_hz[b_i + 1]))))])
        for b_i in range(half_bars_n)
    ]

    raw_frames = np.zeros((total_frames, n_bars), dtype=np.float32)
    rms_track = np.zeros(total_frames, dtype=np.float32)
    offsets = np.arange(win_len, dtype=np.int64)
    batch_sz = 2048

    for b0 in range(0, total_frames, batch_sz):
        b1 = min(total_frames, b0 + batch_sz)
        centers = np.clip(((np.arange(b0, b1, dtype=np.float64) + 0.5) / float(fps) * sr).astype(np.int64), 0, total_samples)
        segs = padded[centers[:, None] + offsets[None, :]]
        rms_b = np.sqrt(np.mean(segs * segs, axis=1))
        rms_track[b0:b1] = rms_b
        active_rel = np.where(rms_b >= 0.004)[0]
        if len(active_rel) == 0:
            continue
        spec = np.abs(np.fft.rfft(segs[active_rel] * hann, axis=1))
        half_vals = np.empty((len(active_rel), half_bars_n), dtype=np.float32)
        for b_i, idxs in enumerate(band_indices):
            half_vals[:, b_i] = np.sqrt(np.mean(spec[:, idxs] ** 2, axis=1))
        raw_frames[b0 + active_rel, :] = half_vals[:, mirror_order]

    active_mask = rms_track > 0.006
    rms_ref = float(np.percentile(rms_track[active_mask], 95)) if np.any(active_mask) else 0.05
    rms_norm = np.clip(rms_track / max(1e-4, rms_ref), 0.0, 1.0)
    col_refs = np.percentile(raw_frames[active_mask], 95, axis=0) if np.any(active_mask) else np.ones(n_bars, dtype=np.float32)
    band_norm = np.clip(raw_frames / np.maximum(1e-4, col_refs)[None, :], 0.0, 1.0)
    raw_frames = np.where(
        (rms_track > 0.0045)[:, None],
        np.clip(0.38 * rms_norm[:, None] + 0.62 * band_norm, 0.0, 1.0),
        0.0,
    ).astype(np.float32)

    smoothed = np.zeros_like(raw_frames)
    smoothed[0] = raw_frames[0]
    for f_idx in range(1, total_frames):
        cur, prev = raw_frames[f_idx], smoothed[f_idx - 1]
        alpha = np.where(cur >= prev, 0.72, 0.42)
        smoothed[f_idx] = alpha * cur + (1.0 - alpha) * prev

    out = np.round(smoothed, 3).tolist()
    if wf_cache is not None:
        try:
            tmp_wf = wf_cache.with_suffix(".tmp.json")
            tmp_wf.write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
            tmp_wf.replace(wf_cache)
        except OSError:
            pass
    return out


def compute_synthetic_waveform_frames(
    captions: list[dict],
    chapter_dur: float,
    fps: int = 30,
    n_bars: int = 16,
) -> list[list[float]]:
    """Generate natural rhythmic waveform bars during active caption spans for instant --dry-preview."""
    total_frames = max(1, int(np.ceil(max(0.2, chapter_dur) * fps)))
    out: list[list[float]] = []
    center_idx = (n_bars - 1) / 2.0
    spatial_env = [
        round(float(0.35 + 0.65 * np.exp(-(((b - center_idx) / max(1.0, n_bars * 0.34)) ** 2))), 3)
        for b in range(n_bars)
    ]
    for f_i in range(total_frames):
        t = (f_i + 0.5) / float(fps)
        speaking = any((cap["start"] <= t <= cap["end"]) for cap in captions)
        if not speaking:
            out.append([0.0] * n_bars)
            continue
        pulse = 0.55 + 0.32 * float(np.sin(t * 17.5)) + 0.13 * float(np.cos(t * 29.0))
        out.append([round(float(np.clip(w * pulse, 0.08, 0.96)), 3) for w in spatial_env])
    return out


def build_chapters_dry_preview_mode(
    proj: dict,
    speed_default: float = 1.06,
    fps: int = 30,
) -> list[dict]:
    """
    Gate 1 (--dry-preview): Instant (<1s) zero-TTS, zero-GPU silent layout & pacing preview.
    Estimates spoken clause durations at ~345 CPM scaled by speed_factor plus exact 3-tier semantic pauses.
    """
    normalize_project_clauses(proj)
    chapters_in = proj.get("chapters", [])
    default_voice = (proj.get("default_voice") or proj.get("voice") or DEFAULT_VOICE_ID).strip()
    chapters_out = []
    global_offset = 0.0

    for ch_idx, ch in enumerate(chapters_in):
        cur = 0.0
        scenes_payload = []
        captions_payload = []
        scenes_in = [sc for sc in ch.get("scenes", []) if not bool(sc.get("disabled"))]
        if not scenes_in:
            continue

        for s_idx, sc in enumerate(scenes_in):
            sc_start = cur if s_idx > 0 else 0.0
            sc_voice = sc.get("voice") or ch.get("voice") or default_voice
            preset = sc.get("preset") or proj.get("default_preset", "mix")
            speed = float(sc.get("speed") or speed_default)
            p_scale = resolve_pause_scale(proj, ch, sc)
            est_cpm = max(180.0, 345.0 * (speed / 1.08))
            clauses_in = sc.get("clauses", [])
            clauses_out = []

            for c_idx, cl in enumerate(clauses_in):
                tts_txt = (cl.get("tts_text") or cl["display_text"]).strip()
                disp_txt = cl["display_text"]
                n_u = max(1, count_units(tts_txt))
                c_dur = round(max(0.85, (n_u / est_cpm) * 60.0), 3)

                tokens = re.findall(r"[\u4e00-\u9fff]|[A-Za-z0-9]+", disp_txt) or [disp_txt]
                step_t = c_dur / float(max(1, len(tokens)))
                abs_chars = [
                    {"text": tok, "start": round(cur + t_i * step_t, 3), "end": round(cur + (t_i + 1) * step_t, 3)}
                    for t_i, tok in enumerate(tokens)
                ]
                c_start, c_end = round(cur, 3), round(cur + c_dur, 3)
                c_obj = {
                    "sceneId": sc["id"], "clauseIndex": c_idx, "voice": sc_voice, "preset": preset,
                    "displayText": disp_txt, "ttsText": tts_txt, "start": c_start, "end": c_end, "chars": abs_chars,
                }
                cl_mood = extract_clause_avatar_mood(cl)
                if cl_mood:
                    c_obj["avatarMood"] = cl_mood
                cl_rev = extract_clause_review_text(cl)
                if cl_rev:
                    c_obj["reviewText"] = cl_rev
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)
                cur += c_dur
                gap_ms = _compute_clause_gap_ms(
                    cl, tts_txt, c_idx, clauses_in, s_idx, scenes_in, sc, ch, len(chapters_in) > 1, speed, p_scale
                )
                cur += gap_ms / 1000.0

            sc_end = round(max(sc_start + 0.5, cur), 3)
            scenes_payload.append({
                "id": sc["id"],
                "primitive": sc["primitive"],
                "start": round(sc_start, 3),
                "end": sc_end,
                "duration": round(sc_end - sc_start, 3),
                "clauses": clauses_out,
                "data": sc.get("data", {}),
                **extract_scene_avatar_fields(sc),
            })

        ch_dur = round(max(1.0, cur), 3)
        if scenes_payload:
            scenes_payload[-1]["end"] = ch_dur
            scenes_payload[-1]["duration"] = round(ch_dur - scenes_payload[-1]["start"], 3)

        chapters_out.append({
            "chapterIndex": len(chapters_out) + 1, "chapterTitle": ch.get("title", f"Chapter {len(chapters_out) + 1}"),
            "chapterStartOffsetSec": round(global_offset, 3), "chapterDurationSec": ch_dur,
            "audioAbsPath": "", "scenes": scenes_payload, "captions": captions_payload,
        })
        global_offset += ch_dur

    if not chapters_out:
        raise ValueError("Project has no enabled scenes to preview.")
    for ch_o in chapters_out:
        ch_o["globalTotalDurationSec"] = round(global_offset, 3)
    return chapters_out
