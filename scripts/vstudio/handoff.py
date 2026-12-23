"""Deterministic cross-session handoff generator (`stage2_handoff.md`).

Extracts exact chapter timestamps, VoiceClone Guard phonetic overrides, reusable
60fps captures, HyperFrames cold-open/mid-roll assets, per-chapter real-evidence
telemetry, top cover candidate images, and closing discussion anchors directly
from finalized project artifacts on disk — zero LLM manual copying or drift.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from .linter import audit_evidence_ratio, is_outro_signoff_clause
from .preview_review import has_distinct_phonetic_tts
from .text_norm import normalize_project_clauses


_TOTAL_DUR_RE = re.compile(r"总时长\s*`([^`]+)`\s*\(`([^`]+)`\)")
_CH_HEADER_RE = re.compile(r"^##\s+Ch(\d+)\s+·\s+(.+?)\s+\(`([^`]+)`\)\s*$")
_SC_HEADER_RE = re.compile(
    r"^###\s+#\d+\s+·\s+`([^`]+)`\s+·\s+`([^`]+)`\s+\(`([^`]+)`\s+·\s+(\d{2}:\d{2})[–-](\d{2}:\d{2})\)"
)


def parse_script_review_timeline(review_md_path: Path | None) -> dict:
    """Parse exact chapter start/end timestamps & total duration from `<slug>_script_review.md`."""
    result: dict = {"total_mmss": None, "total_sec": None, "chapters": [], "scenes": {}}
    if not review_md_path or not review_md_path.is_file():
        return result

    text = review_md_path.read_text(encoding="utf-8", errors="ignore")
    m_tot = _TOTAL_DUR_RE.search(text)
    if m_tot:
        result["total_mmss"] = m_tot.group(1).strip()
        result["total_sec"] = m_tot.group(2).strip()

    cur_ch: dict | None = None
    for line in text.splitlines():
        m_ch = _CH_HEADER_RE.match(line.strip())
        if m_ch:
            cur_ch = {
                "chapter": int(m_ch.group(1)),
                "title": m_ch.group(2).strip(),
                "duration": m_ch.group(3).strip(),
                "start": None,
                "end": None,
                "scene_count": 0,
            }
            result["chapters"].append(cur_ch)
            continue
        m_sc = _SC_HEADER_RE.match(line.strip())
        if m_sc:
            sc_id, prim, dur, start_ts, end_ts = m_sc.groups()
            result["scenes"][sc_id] = {
                "primitive": prim,
                "duration": dur,
                "start": start_ts,
                "end": end_ts,
            }
            if cur_ch is not None:
                if cur_ch["start"] is None:
                    cur_ch["start"] = start_ts
                cur_ch["end"] = end_ts
                cur_ch["scene_count"] += 1
    return result


def _normalize_manifest_img_path(raw_path: str) -> str | None:
    clean = raw_path.strip().strip("`'\"")
    if not clean:
        return None
    low = clean.lower()
    if low.startswith("/tmp/") or "contact_sheet" in low:
        return None
    if clean.startswith("./"):
        return clean
    if clean.startswith("assets/"):
        return f"./{clean}"
    return f"./assets/shared/{Path(clean).name}"


def _extract_manifest_cover_candidates(manifest_path: Path | None, limit: int = 5) -> list[str]:
    """Extract recommended cover image paths from `./assets/shared/MANIFEST.md` if present.

    Pass 1 parses any dedicated cover-candidates section (`## ... 封面/cover ...`),
    taking the primary image column per Markdown table row so secondary note mentions
    cannot displace ranked candidates. Pass 2 falls back to inline `cover`/`封面` lines.
    """
    if not manifest_path or not manifest_path.is_file():
        return []
    raw = manifest_path.read_text(encoding="utf-8", errors="ignore")
    candidates: list[str] = []
    seen: set[str] = set()
    img_re = re.compile(r"([A-Za-z0-9_./-]+\.(?:png|jpe?g|webp))", flags=re.IGNORECASE)
    heading_re = re.compile(r"^(#{1,4})\s+(.+?)\s*$")

    def _add(raw_match: str) -> bool:
        norm = _normalize_manifest_img_path(raw_match)
        if not norm or norm in seen:
            return False
        seen.add(norm)
        candidates.append(norm)
        return len(candidates) >= limit

    # Pass 1: dedicated cover-candidate heading section
    in_cover_sec = False
    sec_level = 0
    for line in raw.splitlines():
        stripped = line.strip()
        m_h = heading_re.match(stripped)
        if m_h:
            lvl = len(m_h.group(1))
            htitle = m_h.group(2)
            if "封面" in htitle or "cover" in htitle.lower():
                in_cover_sec = True
                sec_level = lvl
                continue
            if in_cover_sec and lvl <= sec_level:
                in_cover_sec = False
                continue
        if not in_cover_sec:
            continue
        if stripped in ("---", "***", "___"):
            in_cover_sec = False
            continue
        matches = img_re.findall(line)
        if not matches:
            continue
        # For table rows, prioritize only the first (primary asset) image so note-column mentions don't crowd out later rows
        to_consume = matches[:1] if stripped.startswith("|") else matches
        for m in to_consume:
            if _add(m):
                return candidates

    # Pass 2: fallback inline lines mentioning cover / 封面
    for line in raw.splitlines():
        low = line.lower()
        if "cover" in low or "封面" in line:
            for m in img_re.findall(line):
                if _add(m):
                    return candidates
    return candidates


def _collect_sfx_summary(proj: dict) -> list[str]:
    cues: list[str] = []
    seen: set[str] = set()

    def _add(val) -> None:
        if isinstance(val, str) and val.strip():
            name = val.strip()
        elif isinstance(val, dict) and isinstance(val.get("name"), str) and val["name"].strip():
            name = val["name"].strip()
        else:
            return
        if name not in seen:
            seen.add(name)
            cues.append(name)

    _add(proj.get("sfx"))
    for ch in proj.get("chapters", []):
        _add(ch.get("sfx"))
        for sc in ch.get("scenes", []):
            if bool(sc.get("disabled")):
                continue
            _add(sc.get("sfx"))
            for cl in sc.get("clauses", []):
                if isinstance(cl, dict):
                    _add(cl.get("sfx"))
    return cues


def generate_handoff_markdown(
    proj_path: Path,
    out_dir: Path | None = None,
    manifest_path: Path | None = None,
) -> str:
    """Build a compact (<=120 lines) deterministic `stage2_handoff.md` string."""
    proj_path = Path(proj_path).resolve()
    proj_dir = proj_path.parent
    proj = json.loads(proj_path.read_text(encoding="utf-8"))
    normalize_project_clauses(proj)

    slug = str(proj.get("slug") or proj_path.stem)
    title = str(proj.get("title") or slug)

    if out_dir is None:
        cand_en = proj_dir / "video_output_en"
        out_dir = cand_en if cand_en.is_dir() else (proj_dir / "video_output")
    else:
        out_dir = Path(out_dir).resolve()

    review_md = out_dir / f"{slug}_script_review.md"
    if not review_md.is_file():
        matches = sorted(out_dir.glob("*_script_review.md")) if out_dir.is_dir() else []
        review_md = matches[0] if matches else None

    timeline = parse_script_review_timeline(review_md)
    ev_report = audit_evidence_ratio(proj)

    # Collect Guard phonetic respellings, reusable captures, HyperFrames videos, and cover image fallbacks
    phonetic_pairs: list[tuple[str, str, str]] = []
    seen_phon: set[tuple[str, str]] = set()
    captures_used: list[tuple[str, str, str]] = []
    hf_videos: list[tuple[str, str, str]] = []
    evidence_imgs: list[str] = []
    seen_imgs: set[str] = set()
    last_enabled_scene: dict | None = None

    for ch in proj.get("chapters", []):
        for sc in ch.get("scenes", []):
            if bool(sc.get("disabled")):
                continue
            last_enabled_scene = sc
            sc_id = str(sc.get("id") or "?")
            prim = str(sc.get("primitive") or "")
            sc_data = sc.get("data") if isinstance(sc.get("data"), dict) else {}
            sc_dur = timeline["scenes"].get(sc_id, {}).get("duration", "-")

            vfile = sc_data.get("videoFile")
            if isinstance(vfile, str) and vfile.strip():
                vf = vfile.strip()
                if "hf_" in Path(vf).name.lower():
                    hf_videos.append((sc_id, vf, sc_dur))
                else:
                    captures_used.append((sc_id, vf, sc_dur))

            for img_k in ("imageFile", "secondaryImageFile"):
                ival = sc_data.get(img_k)
                if isinstance(ival, str) and ival.strip() and ival.strip() not in seen_imgs:
                    seen_imgs.add(ival.strip())
                    evidence_imgs.append(ival.strip())

            for cl in sc.get("clauses", []):
                disp = str(cl.get("display_text") or "").strip()
                tts = str(cl.get("tts_text") or "").strip()
                if disp and tts and has_distinct_phonetic_tts(disp, tts):
                    key = (disp, tts)
                    if key not in seen_phon:
                        seen_phon.add(key)
                        phonetic_pairs.append((sc_id, disp, tts))

    manifest_file = manifest_path or (proj_dir / "assets" / "shared" / "MANIFEST.md")
    cover_candidates = _extract_manifest_cover_candidates(manifest_file, limit=5)
    if not cover_candidates:
        cover_candidates = evidence_imgs[:5]

    sfx_list = _collect_sfx_summary(proj)
    sfx_gain = proj.get("sfx_gain_db", -16)
    bgm_cfg = proj.get("bgm")
    bgm_str = "none (default clean voice)" if not bgm_cfg else (bgm_cfg if isinstance(bgm_cfg, str) else json.dumps(bgm_cfg, ensure_ascii=False))

    dur_label = (
        f"`{timeline['total_mmss']}` ({timeline['total_sec']})"
        if timeline.get("total_mmss")
        else f"*(run `--preview` first to populate exact timestamps; ~{ev_report['total_units']} spoken units)*"
    )

    lines: list[str] = [
        f"# Stage 2 Handoff · {title}",
        "",
        f"> Auto-generated deterministically from `{proj_path.name}` — zero manual timestamp copying.",
        "",
        "## 1. 英文终版核心元数据",
        f"- **Slug**: `{slug}` | **总时长**: {dur_label} | **帧率**: `{proj.get('fps', 30)}fps`",
        f"- **语音配置**: `default_voice={proj.get('default_voice', 'english')}` | `speed_factor={proj.get('speed_factor', 1.0)}` | `pause_scale={proj.get('pause_scale', 1.0)}` | `show_subtitles={proj.get('show_subtitles', False)}`",
        f"- **音效与 BGM**: `sfx_gain_db={sfx_gain}` | 使用白名单 SFX: `{', '.join(sfx_list) if sfx_list else 'none'}` | BGM: `{bgm_str}`",
        f"- **真证据占比体检**: 全片 **{ev_report['overall_ratio'] * 100.0:.1f}%** ({ev_report['evidence_scenes']}/{ev_report['total_scenes']} 幕；去章标 {ev_report['non_chapter_evidence_scenes']}/{ev_report['non_chapter_scenes']} 幕)",
        "",
        "## 2. 精确章节时间轴（供 YouTube 简介 & 双语宣发包直接引用）",
    ]

    if timeline["chapters"]:
        lines.append("| 章节 | 起始 | 结束 | 时长 | 真证据占比 | 标题 |")
        lines.append("| :---: | :---: | :---: | :---: | :---: | :--- |")
        ev_by_ch = {c["chapter"]: c["ratio"] * 100.0 for c in ev_report["per_chapter"]}
        for ch_t in timeline["chapters"]:
            cno = ch_t["chapter"]
            ev_pct = ev_by_ch.get(cno, 0.0)
            lines.append(
                f"| Ch{cno:02d} | `{ch_t['start'] or '00:00'}` | `{ch_t['end'] or '-'}` | `{ch_t['duration']}` | `{ev_pct:.0f}%` | {ch_t['title']} |"
            )
    else:
        for ch_s in ev_report["per_chapter"]:
            lines.append(
                f"- Ch{ch_s['chapter']:02d} · {ch_s['title']} — 真证据 `{ch_s['ratio'] * 100.0:.0f}%` ({ch_s['evidence_scenes']}/{ch_s['total_scenes']} 幕)"
            )

    if ev_report["consecutive_abstract_runs"]:
        lines.append("")
        lines.append("> **视觉提醒（连续纯抽象卡）**: " + "; ".join(
            f"`{' -> '.join(r['scenes'])}` ({', '.join(r['primitives'])})" for r in ev_report["consecutive_abstract_runs"]
        ))

    lines.extend(["", "## 3. 可复用动态素材（中文版优先复用前 65% 核心滚屏区）"])
    if captures_used:
        for sc_id, vf, dur in captures_used:
            lines.append(f"- `{sc_id}` ({dur}): `{vf}`")
    else:
        lines.append("- *(无 `cap_*.mp4` 动态录屏)*")

    lines.extend(["", "## 4. HyperFrames 电影级高光镜头（中文派生需复制本地化）"])
    if hf_videos:
        for sc_id, vf, dur in hf_videos:
            lines.append(f"- `{sc_id}` ({dur}): `{vf}`")
    else:
        lines.append("- *(无独立 HyperFrames MP4 镜头)*")

    lines.extend(["", "## 5. 已验证的 VoiceClone Guard 专有名词纠音表"])
    if phonetic_pairs:
        lines.append("| 幕号 | 屏幕原文 (`display_text`) | 音译发音 (`tts_text`) |")
        lines.append("| :---: | :--- | :--- |")
        for sc_id, disp, tts in phonetic_pairs[:16]:
            lines.append(f"| `{sc_id}` | {disp} | {tts} |")
    else:
        lines.append("- *(本片英文版未触发需拆写 `display_text`/`tts_text` 的纠音条目)*")

    lines.extend(["", "## 6. 推荐高反差封面候选底图（会话 4 `/cover-craft` 仅从中选材，勿遍历 45 张图）"])
    if cover_candidates:
        for cp in cover_candidates:
            lines.append(f"- `{cp}`")
    else:
        lines.append("- *(请从 `./assets/shared/MANIFEST.md` 挑选 3~5 张高对比实盘图)*")

    lines.extend(["", "## 7. 结尾二元讨论原句锚点（供置顶投票评论严格呼应）"])
    if last_enabled_scene:
        raw_tail = list(last_enabled_scene.get("clauses") or [])
        signoff_clauses = [
            cl for cl in raw_tail
            if is_outro_signoff_clause(str(cl.get("display_text") or cl.get("tts_text") or ""))
        ]
        disc_clauses = [
            cl for cl in raw_tail
            if not is_outro_signoff_clause(str(cl.get("display_text") or cl.get("tts_text") or ""))
        ]
        tail_clauses = (disc_clauses or raw_tail)[-3:]
        lines.append(f"- **尾幕**: `{last_enabled_scene.get('id')}` (`{last_enabled_scene.get('primitive')}`)")
        for cl in tail_clauses:
            en_txt = str(cl.get("display_text") or "").strip()
            zh_txt = str(cl.get("zh_text") or "").strip()
            lines.append(f"  - EN: {en_txt}")
            if zh_txt:
                lines.append(f"    - ZH: {zh_txt}")
        if signoff_clauses:
            so_cl = signoff_clauses[-1]
            so_en = str(so_cl.get("display_text") or "").strip()
            so_zh = str(so_cl.get("zh_text") or "").strip()
            so_pair = f"{so_en} / {so_zh}" if (so_en and so_zh and so_en != so_zh) else (so_en or so_zh)
            lines.append(f"- **固定收尾口播（已内建）**: `{so_pair}`")
    else:
        lines.append("- *(无)*")

    lines.extend([
        "",
        "## 8. 下游会话防爆禁读清单",
        "- 严禁读取 `./video_output_*/preview_*_props.json`（5MB+ 渲染缓存）",
        "- 严禁通读 `./sources/` 原始冷归档（仅核验争议数字时按关键词局部检索）",
        "- 严禁逐张遍历 `read_file` `./assets/shared/` 全部截图；封面选图仅看第 6 节候选图",
        "- `./teardown_report.md` 仅按需局部关键词检索，严禁整篇通读",
        "",
    ])
    return "\n".join(lines)


def write_stage2_handoff(
    proj_path: Path,
    out_dir: Path | None = None,
    handoff_path: Path | None = None,
    manifest_path: Path | None = None,
) -> Path:
    proj_path = Path(proj_path).resolve()
    target = Path(handoff_path).resolve() if handoff_path else (proj_path.parent / "stage2_handoff.md")
    md = generate_handoff_markdown(proj_path=proj_path, out_dir=out_dir, manifest_path=manifest_path)
    target.write_text(md, encoding="utf-8")
    return target


def emit_handoff_if_requested(
    proj_path: Path,
    out_dir_arg: str | Path | None,
    handoff_out_arg: str | Path | None,
) -> Path:
    ho_out = Path(out_dir_arg).resolve() if out_dir_arg else None
    ho_target = Path(handoff_out_arg).resolve() if handoff_out_arg else None
    written = write_stage2_handoff(proj_path=proj_path, out_dir=ho_out, handoff_path=ho_target)
    print(f"==> [Handoff Ready] {written}")
    return written
