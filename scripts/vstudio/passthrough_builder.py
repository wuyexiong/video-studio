"""Human raw-recording passthrough chapter builder with clean forced-alignment slicing and BGM/SFX mixing."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from .audio_fx import mix_chapter_audio_fx, parse_sfx_cue, prepare_chapter_bgm_runtime
from .avatar import extract_clause_avatar_mood, extract_scene_avatar_fields, is_chinese_video_project
from .config import FFMPEG, sha256_str
from .text_norm import extract_clause_review_text, normalize_project_clauses, normalize_tts_text
from .tts_synth import KINETIC_SFX_PRIMITIVES, PODCAST_MASTER_AF


def build_chapters_passthrough_impl(
    proj: dict[str, Any],
    raw_voice_path: Path,
    cache_dir: Path,
    *,
    fps: int = 30,
    proj_dir: Path | None = None,
    on_chapter_done=None,
    lazy_rt_cls,
    partition_fn,
    pad_fn,
) -> list[dict[str, Any]]:
    """
    Mode 2: Human Raw Recording Passthrough (.wav/.m4a/.mp3).
    Auto-trims stutters/dead-air (>550ms -> 280ms breath), masters to -15.0 LUFS,
    force-aligns full script with Qwen3-ForcedAligner, slices chapter chunks without cross-chapter
    speech duplication, and mixes configured scene/clause SFX + ducked BGM.
    """
    sr = 48000
    clean_full = cache_dir / f"human_clean_v2_{sha256_str(str(raw_voice_path) + str(raw_voice_path.stat().st_mtime))}.wav"
    if not clean_full.exists():
        subprocess.run(
            [
                FFMPEG, "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(raw_voice_path),
                "-af", (
                    "silenceremove=start_periods=1:start_duration=0.05:start_threshold=-40dB:start_silence=0.08:"
                    "stop_periods=-1:stop_duration=0.55:stop_threshold=-40dB:stop_silence=0.28,"
                    + PODCAST_MASTER_AF
                ),
                "-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(clean_full),
            ],
            check=True,
        )

    full_audio, _ = sf.read(str(clean_full), dtype="float32")
    total_audio_sec = len(full_audio) / float(sr)

    normalize_project_clauses(proj)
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

    proj_lang = "zh" if is_chinese_video_project(proj) else "en"
    full_script = " ".join(normalize_tts_text(item[3], lang=proj_lang) for item in flat_clauses)
    align_lang = "English" if proj_lang == "en" else "Chinese"
    aligner = lazy_rt_cls(enable_asr_guard=False).get_aligner()
    aligned = aligner.align(clean_full, full_script, language=align_lang)
    items = aligned.segments or []

    buckets = partition_fn(items, [item[3] for item in flat_clauses], lang=proj_lang)
    clause_spans: dict[tuple[int, int, int], tuple[float, float, str, str, list[dict[str, Any]]]] = {}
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

    chapters_in = active_chapters

    def _chapter_first_start(ch_idx_lookup: int) -> float | None:
        ch_obj = chapters_in[ch_idx_lookup]
        for s_i, sc_obj in enumerate(ch_obj.get("scenes", [])):
            for c_i in range(len(sc_obj.get("clauses", []))):
                span = clause_spans.get((ch_idx_lookup, s_i, c_i))
                if span is not None:
                    return span[0]
        return None

    default_sfx_gain_db = float(proj["sfx_gain_db"]) if proj.get("sfx_gain_db") is not None else None
    chapters_out = []
    total_samples_acc = 0
    pt_seg_elapsed: dict[int, int] = {}

    for ch_i, ch in enumerate(chapters_in):
        sc_list = ch.get("scenes", [])
        first_st = _chapter_first_start(ch_i)
        cur_offset_sec = total_samples_acc / float(sr)
        ch_start_abs = 0.0 if ch_i == 0 else max(0.0, (first_st if first_st is not None else cur_offset_sec) - 0.12)
        if ch_i < len(chapters_in) - 1:
            next_st = _chapter_first_start(ch_i + 1)
            # Never bleed past next chapter's onset boundary; pad_fn ensures >= 30 video frames via clean silence.
            ch_end_abs = max(ch_start_abs, (next_st - 0.12) if next_st is not None else (ch_start_abs + 1.0))
        else:
            ch_end_abs = max(ch_start_abs, total_audio_sec)

        s0 = max(0, min(len(full_audio), int(ch_start_abs * sr)))
        s1 = max(s0, min(len(full_audio), int(ch_end_abs * sr)))
        ch_arr = pad_fn(full_audio[s0:s1].copy(), sr=sr, fps=fps)
        ch_dur = round(len(ch_arr) / float(sr), 3)

        scenes_payload = []
        captions_payload = []
        sfx_list: list[tuple[float, str, float | None, str]] = []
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
                c_obj: dict[str, Any] = {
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
                if isinstance(cl, dict) and cl.get("sfx") is not None:
                    parsed_cl_sfx = parse_sfx_cue(cl.get("sfx"), "click-soft", default_sfx_gain_db)
                    if parsed_cl_sfx is not None:
                        csk, csg, csoff, csalign = parsed_cl_sfx
                        sfx_list.append((max(0.01, rel_st + csoff), csk, csg, csalign))
                clauses_out.append(c_obj)
                captions_payload.append(c_obj)

            sc_rel_start = 0.0 if sc_i == 0 else (clauses_out[0]["start"] if clauses_out else 0.0)
            raw_sc_sfx = sc.get("sfx")
            default_kind = "warm_pop" if sc_i == 0 else "soft_transition"
            if raw_sc_sfx is None:
                if sc_i == 0 or sc.get("primitive") in KINETIC_SFX_PRIMITIVES:
                    sfx_list.append((max(0.01, sc_rel_start - 0.045), default_kind, default_sfx_gain_db, "start"))
            else:
                parsed_sc_sfx = parse_sfx_cue(raw_sc_sfx, default_kind, default_sfx_gain_db)
                if parsed_sc_sfx is not None:
                    sk, sg, soff, salign = parsed_sc_sfx
                    sfx_list.append((max(0.01, sc_rel_start + soff), sk, sg, salign))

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

        eff_bgm, bgm_fp, ch_bgm_start_sec, bgm_seg_idx = prepare_chapter_bgm_runtime(
            proj.get("bgm"), proj_dir=proj_dir, chapter_number=ch_i + 1, total_chapters=len(chapters_in),
            total_samples_acc=total_samples_acc, seg_elapsed_samples=pt_seg_elapsed, sr=sr,
        )
        bgm_sig = f"|bgm={json.dumps(bgm_fp, sort_keys=True)}|off={ch_bgm_start_sec}" if bgm_fp else ""
        sfx_sig = f"|sfx={json.dumps(sfx_list)}" if sfx_list else ""
        ch_wav = cache_dir / f"human_chap_{ch_i + 1:02d}_{sha256_str(f'{clean_full.name}|{s0}|{s1}|{fps}{bgm_sig}{sfx_sig}')}.wav"
        if not ch_wav.exists():
            out_arr = (
                mix_chapter_audio_fx(
                    norm_v=ch_arr, sfx_list=sfx_list, bgm_cfg=eff_bgm, enable_ambient_bed=False,
                    chapter_start_sec=ch_bgm_start_sec, scenes_payload=scenes_payload,
                    sr=sr, proj_dir=proj_dir, is_first_chapter=(ch_i == 0), is_last_chapter=(ch_i == len(chapters_in) - 1),
                )
                if (bgm_fp or sfx_list)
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
