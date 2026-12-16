"""Global & per-project PNGTuber IP avatar pack resolution, dynamic sprite discovery, and zero-copy staging."""

import json
import os
import re
import shutil
from pathlib import Path
from typing import Any

from .config import LOCAL_CONFIG, sha256_str


CORE_SPRITE_KEYS = ("idle", "blink", "talk", "talk_blink")
SUPPORTED_SPRITE_EXTS = {".png", ".webp"}

VALID_AVATAR_SHAPES = {"sticker", "circle", "rounded"}
VALID_AVATAR_GLOW_MODES = {"amber", "white", "mood", "none"}
VALID_AVATAR_MOTIONS = {"editorial", "bouncy", "still"}
VALID_AVATAR_POSITIONS = {"bottom_left", "bottom_right"}
VALID_AVATAR_SENSITIVITIES = {"calm", "balanced", "lively"}

_DISABLED_AVATAR_VALUES = {"none", "off", "false", "0", ""}
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_NON_ZH_EAST_ASIAN_RE = re.compile(r"[\u3040-\u30ff\uac00-\ud7af]")
_LATIN_WORD_RE = re.compile(r"[A-Za-z]+")
_EN_VOICE_HINTS = {"english", "en", "en_main", "en_us", "en_gb", "英文", "英语"}
_EN_PRESET_HINTS = {"en", "english", "en_us", "en_gb"}
_ZH_LANG_HINTS = {"zh", "zh-cn", "zh_cn", "zh-tw", "zh_tw", "zh-hk", "zh_hk", "chinese", "cn", "mandarin", "中文"}
_ZH_PRESET_HINTS = {"zh", "zh_cn", "zh_tw", "chinese"}

DEFAULT_AVATAR_OPTIONS: dict[str, Any] = {
    "sizePx": 200,
    "shape": "sticker",
    "glowMode": "amber",
    "motion": "editorial",
    "position": "bottom_left",
    "sensitivity": "balanced",
    "reactionDurationSec": 2.8,
    "hideOnChapterCards": False,
}


def _hardlink_or_copy(src: Path, dst: Path, use_hardlink: bool = True) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        return
    if use_hardlink:
        try:
            os.link(src, dst)
            return
        except OSError:
            pass
    shutil.copy2(src, dst)


def _stage_sprite_image(src: Path, dst: Path, max_px: int, use_hardlink: bool = True) -> None:
    """
    Stage a PNGTuber sprite into `dst`.
    Downscales oversized AI sprites (> max_px, e.g. 1024x1024 -> 512x512) with LANCZOS so 4K
    multi-tab Chromium renders consume 4x less GPU texture memory without visual softening.
    """
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        return
    try:
        from PIL import Image

        with Image.open(src) as im:
            w, h = im.size
            if max(w, h) > max_px:
                resized = im.convert("RGBA")
                resized.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
                tmp = dst.with_name(f".tmp_{os.getpid()}_{dst.name}")
                try:
                    ext = dst.suffix.lower()
                    if ext == ".webp":
                        resized.save(tmp, format="WEBP", lossless=True)
                    else:
                        resized.save(tmp, format="PNG", optimize=True, compress_level=6)
                    tmp.replace(dst)
                    return
                finally:
                    if tmp.exists():
                        tmp.unlink(missing_ok=True)
    except Exception:
        pass
    _hardlink_or_copy(src, dst, use_hardlink=use_hardlink)


def _pick_opt(d: dict[str, Any], camel: str, snake: str, default: Any = None) -> Any:
    if camel in d and d[camel] is not None:
        return d[camel]
    if snake in d and d[snake] is not None:
        return d[snake]
    return default


def extract_scene_avatar_fields(sc: dict[str, Any]) -> dict[str, Any]:
    """Extract normalized optional per-scene avatar override fields."""
    out: dict[str, Any] = {}
    if not isinstance(sc, dict):
        return out
    if "avatar" in sc and isinstance(sc["avatar"], bool):
        out["avatar"] = sc["avatar"]
    mood = _pick_opt(sc, "avatarMood", "avatar_mood")
    if isinstance(mood, str) and mood.strip():
        out["avatarMood"] = mood.strip().lower()
    dur = _pick_opt(sc, "avatarMoodDurationSec", "avatar_mood_duration_sec")
    if dur is not None:
        if isinstance(dur, str) and dur.strip().lower() == "scene":
            out["avatarMoodDurationSec"] = 0.0
        else:
            try:
                out["avatarMoodDurationSec"] = max(0.0, float(dur))
            except (TypeError, ValueError):
                pass
    return out


def extract_clause_avatar_mood(cl: dict[str, Any]) -> str | None:
    """Extract normalized optional per-clause avatarMood tag."""
    if not isinstance(cl, dict):
        return None
    mood = _pick_opt(cl, "avatarMood", "avatar_mood")
    if isinstance(mood, str) and mood.strip():
        return mood.strip().lower()
    return None


def discover_avatar_sprites(pack_dir: Path) -> tuple[dict[str, Path], dict[str, Any]]:
    """
    Dynamically discover PNGTuber sprites inside `pack_dir`:
    - Reads optional `avatar.json` for `name`, `defaults`, and explicit `core` / `moods` mappings.
    - Auto-scans all `*.png` / `*.webp` files in `pack_dir` by lowercase stem so adding a new mood
      requires zero code changes (just drop `<mood>.png` into the pack directory).
    - Requires an `idle` sprite; gracefully falls back missing `blink`/`talk`/`talk_blink` to `idle`/`talk`.
    """
    resolved_dir = pack_dir.resolve()
    if not resolved_dir.is_dir():
        raise ValueError(f"Avatar pack directory not found: {resolved_dir}")

    manifest: dict[str, Any] = {}
    manifest_p = resolved_dir / "avatar.json"
    if manifest_p.is_file():
        try:
            parsed = json.loads(manifest_p.read_text(encoding="utf-8"))
            if isinstance(parsed, dict):
                manifest = parsed
        except (OSError, ValueError) as exc:
            raise ValueError(f"Invalid avatar.json in {resolved_dir}: {exc}") from exc

    discovered: dict[str, Path] = {}
    # 1. Auto-scan all PNG/WebP files in pack directory (extensible zero-code discovery)
    for item in sorted(resolved_dir.iterdir()):
        if not item.is_file():
            continue
        if item.suffix.lower() not in SUPPORTED_SPRITE_EXTS:
            continue
        key = item.stem.strip().lower()
        if key:
            discovered[key] = item.resolve()

    # 2. Apply explicit manifest core / moods mappings (enforcing containment inside pack_dir)
    for section in ("core", "moods"):
        mapping = manifest.get(section)
        if not isinstance(mapping, dict):
            continue
        for raw_key, raw_rel in mapping.items():
            if not raw_key or not isinstance(raw_rel, str) or not raw_rel.strip():
                continue
            cand = (resolved_dir / raw_rel.strip()).resolve()
            if not cand.is_relative_to(resolved_dir):
                raise ValueError(
                    f"Security error: avatar.json {section}.{raw_key}={raw_rel!r} escapes pack directory {resolved_dir}."
                )
            if cand.is_file():
                discovered[str(raw_key).strip().lower()] = cand

    if "idle" not in discovered:
        raise ValueError(
            f"Avatar pack '{resolved_dir}' is missing required 'idle.png' sprite "
            f"(found: {sorted(discovered.keys()) or 'none'})."
        )

    # Graceful fallbacks for minimal 1-2 sprite packs
    discovered.setdefault("blink", discovered["idle"])
    discovered.setdefault("talk", discovered["idle"])
    discovered.setdefault("talk_blink", discovered["talk"] if "talk" in discovered else discovered["blink"])

    return discovered, manifest


def _extract_clause_spoken_text(cl: Any) -> str:
    """Return spoken narration text for a raw or normalized clause (ignoring preview-only zh_text/translation)."""
    if isinstance(cl, str):
        return cl.strip()
    if isinstance(cl, dict):
        primary = ""
        for key in ("display_text", "text"):
            val = cl.get(key)
            if isinstance(val, str) and val.strip():
                primary = val.strip()
                break
        tts = cl.get("tts_text")
        tts_str = tts.strip() if isinstance(tts, str) else ""
        if primary:
            if _CJK_RE.search(primary) or not tts_str:
                return primary
            if _CJK_RE.search(tts_str):
                return tts_str
            return primary
        return tts_str
    return ""


def _is_zh_avatar_auto_enabled(local_config: dict[str, Any] | None) -> bool:
    """Return True unless user explicitly disables Chinese auto-default avatar via env or local config."""
    env_flag = os.environ.get("VSTUDIO_AVATAR_AUTO_ZH")
    if env_flag is not None and env_flag.strip() != "":
        return env_flag.strip().lower() not in {"0", "false", "no", "off"}
    if isinstance(local_config, dict) and "avatar_auto_zh" in local_config and local_config["avatar_auto_zh"] is not None:
        raw = local_config["avatar_auto_zh"]
        if isinstance(raw, bool):
            return raw
        return str(raw).strip().lower() not in {"0", "false", "no", "off"}
    return True


def is_chinese_video_project(proj: dict[str, Any]) -> bool:
    """
    Determine whether `proj` is a Chinese-language video project.
    - Honors explicit `language` / `lang` first.
    - Treats explicit English voice/preset (`default_preset="en"`, `default_voice="english"`, etc.) as non-Chinese.
    - Inspects spoken `clauses` (strictly ignoring preview-only `zh_text` / `translation` / `review_text`) so
      English editions with Chinese review glosses are never misclassified, while bilingual Chinese tech scripts
      with English terms are accurately recognized as Chinese.
    """
    if not isinstance(proj, dict) or not proj:
        return False

    raw_lang = str(proj.get("language") or proj.get("lang") or "").strip().lower()
    if raw_lang:
        return raw_lang in _ZH_LANG_HINTS or raw_lang.startswith("zh-") or raw_lang.startswith("zh_")

    default_preset = str(proj.get("default_preset") or "").strip().lower()
    if default_preset in _EN_PRESET_HINTS or default_preset.startswith("en_") or default_preset.startswith("en-"):
        return False

    default_voice = str(proj.get("default_voice") or proj.get("voice") or "").strip().lower()
    if default_voice in _EN_VOICE_HINTS or default_voice.startswith("en_") or default_voice.startswith("en-"):
        return False

    chapters = proj.get("chapters")
    enabled_texts: list[str] = []
    all_texts: list[str] = []
    if isinstance(chapters, list):
        for ch in chapters:
            if not isinstance(ch, dict):
                continue
            for sc in ch.get("scenes") or []:
                if not isinstance(sc, dict):
                    continue
                sc_disabled = bool(sc.get("disabled"))
                for cl in sc.get("clauses") or []:
                    txt = _extract_clause_spoken_text(cl)
                    if not txt:
                        continue
                    all_texts.append(txt)
                    if not sc_disabled:
                        enabled_texts.append(txt)

    spoken_texts = enabled_texts or all_texts
    if spoken_texts:
        total_clauses = len(spoken_texts)
        cjk_clauses = 0
        cjk_chars = 0
        kana_hangul_chars = 0
        latin_words = 0
        for txt in spoken_texts:
            n_cjk = len(_CJK_RE.findall(txt))
            if n_cjk > 0:
                cjk_clauses += 1
                cjk_chars += n_cjk
            kana_hangul_chars += len(_NON_ZH_EAST_ASIAN_RE.findall(txt))
            latin_words += len(_LATIN_WORD_RE.findall(txt))
        if kana_hangul_chars > 0 and kana_hangul_chars >= max(3, int(cjk_chars * 0.15)):
            return False
        if cjk_chars == 0:
            return False
        if cjk_chars == 1 and latin_words >= 3:
            return False
        return (cjk_clauses / total_clauses) >= 0.35

    # Metadata-only fallback when no spoken clauses are present
    slug = str(proj.get("slug") or "").strip().lower()
    if slug.endswith("_en") or slug.endswith("-en"):
        return False
    if default_preset in _ZH_PRESET_HINTS:
        return True
    meta_parts = [str(proj.get("title") or "")]
    if isinstance(chapters, list):
        for ch in chapters:
            if isinstance(ch, dict) and ch.get("title"):
                meta_parts.append(str(ch["title"]))
    meta_blob = " ".join(meta_parts)
    n_meta_cjk = len(_CJK_RE.findall(meta_blob))
    n_meta_non_zh = len(_NON_ZH_EAST_ASIAN_RE.findall(meta_blob))
    return n_meta_cjk > 0 and n_meta_non_zh == 0


def resolve_default_show_subtitles(proj: dict[str, Any]) -> bool:
    """
    Resolve effective burned-in subtitle visibility for a project.
    - Honors explicit `"show_subtitles"` (or CLI `--subtitles` / `--no-subtitles` applied onto `proj`) first.
    - When omitted: Chinese editions default to `True` (burn in Chinese subtitles), while English /
      non-Chinese editions default to `False` (clean video; `.srt` / `.zh.srt` sidecars always export).
    """
    if isinstance(proj, dict) and "show_subtitles" in proj and proj["show_subtitles"] is not None:
        return bool(proj["show_subtitles"])
    return is_chinese_video_project(proj)


def resolve_avatar_config(
    proj: dict[str, Any],
    proj_dir: Path | None = None,
    avatar_override: str | None = None,
    local_config: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    """
    Resolve project + global PNGTuber avatar pack configuration.
    Chinese video projects automatically default to the user's configured global `default_avatar`
    pack when `avatar` is omitted (gracefully returning `None` if no global pack is installed),
    while explicit `"avatar": false` / `"none"` / `--no-avatar` always disables it.
    Returns `None` when disabled, or a normalized config dict containing discovered sprites.
    """
    lcfg = LOCAL_CONFIG if local_config is None else local_config

    # Handle explicit CLI override first
    override_norm = str(avatar_override).strip() if avatar_override is not None else ""
    if override_norm.lower() in {"none", "off", "false", "0"}:
        return None

    raw_spec = proj.get("avatar") if isinstance(proj, dict) else None
    is_implicit_default = False
    if not override_norm:
        if raw_spec is False:
            return None
        if isinstance(raw_spec, str) and raw_spec.strip().lower() in _DISABLED_AVATAR_VALUES:
            return None
        if isinstance(raw_spec, dict) and raw_spec.get("enabled") is False:
            return None
        if raw_spec is None:
            if _is_zh_avatar_auto_enabled(lcfg) and is_chinese_video_project(proj):
                is_implicit_default = True
            else:
                return None

    spec_dict: dict[str, Any] = raw_spec if isinstance(raw_spec, dict) else {}
    if override_norm:
        pack_ref: Any = override_norm
    elif is_implicit_default:
        pack_ref = "default"
    elif isinstance(raw_spec, (str, bool)):
        pack_ref = raw_spec
    else:
        pack_ref = _pick_opt(spec_dict, "pack", "pack_dir") or _pick_opt(spec_dict, "dir", "path") or "default"

    # Resolve pack directory path
    is_default_ref = pack_ref is True or str(pack_ref).strip().lower() in {"", "default", "true"}
    if is_default_ref:
        env_dir = os.environ.get("VSTUDIO_DEFAULT_AVATAR")
        cfg_dir = lcfg.get("default_avatar") if isinstance(lcfg, dict) else None
        raw_path = env_dir or cfg_dir
        if not raw_path:
            fallback = Path.home() / ".config" / "video-studio" / "avatar"
            if fallback.is_dir():
                raw_path = str(fallback)
        if not raw_path:
            if is_implicit_default:
                return None
            raise ValueError(
                "Project requests 'avatar: default', but no global default_avatar directory is configured. "
                "Set \"default_avatar\" in .vstudio.local.json or $VSTUDIO_DEFAULT_AVATAR."
            )
        pack_dir = Path(str(raw_path)).expanduser().resolve()
        if is_implicit_default and not pack_dir.is_dir():
            return None
    else:
        raw_p = Path(str(pack_ref).strip()).expanduser()
        if raw_p.is_absolute():
            pack_dir = raw_p.resolve()
        else:
            if proj_dir is None:
                raise ValueError(f"Relative avatar pack path {pack_ref!r} requires a project directory.")
            resolved_proj = proj_dir.resolve()
            pack_dir = (resolved_proj / raw_p).resolve()
            if not pack_dir.is_relative_to(resolved_proj):
                raise ValueError(
                    f"Security error: avatar path {pack_ref!r} escapes project directory {resolved_proj}."
                )

    try:
        sprites, manifest = discover_avatar_sprites(pack_dir)
    except ValueError:
        if is_implicit_default:
            return None
        raise

    # Merge defaults: built-in -> avatar.json defaults -> .vstudio.local.json avatar_defaults -> project spec
    merged = dict(DEFAULT_AVATAR_OPTIONS)
    local_defaults = lcfg.get("avatar_defaults") if isinstance(lcfg, dict) else None
    for layer in (manifest.get("defaults"), local_defaults, spec_dict):
        if not isinstance(layer, dict):
            continue
        size_v = _pick_opt(layer, "sizePx", "size_px")
        if size_v is not None:
            merged["sizePx"] = int(max(80, min(420, round(float(size_v)))))
        shape_v = _pick_opt(layer, "shape", "shape")
        if shape_v is not None:
            merged["shape"] = str(shape_v).strip().lower()
        glow_v = _pick_opt(layer, "glowMode", "glow_mode")
        if glow_v is not None:
            merged["glowMode"] = str(glow_v).strip().lower()
        motion_v = _pick_opt(layer, "motion", "motion")
        if motion_v is not None:
            merged["motion"] = str(motion_v).strip().lower()
        pos_v = _pick_opt(layer, "position", "position")
        if pos_v is not None:
            merged["position"] = str(pos_v).strip().lower()
        sens_v = _pick_opt(layer, "sensitivity", "sensitivity")
        if sens_v is not None:
            merged["sensitivity"] = str(sens_v).strip().lower()
        rdur_v = _pick_opt(layer, "reactionDurationSec", "reaction_duration_sec")
        if rdur_v is not None:
            merged["reactionDurationSec"] = max(0.0, float(rdur_v))
        hide_cc_v = _pick_opt(layer, "hideOnChapterCards", "hide_on_chapter_cards")
        if hide_cc_v is not None:
            merged["hideOnChapterCards"] = bool(hide_cc_v)

    if merged["shape"] not in VALID_AVATAR_SHAPES:
        raise ValueError(f"Invalid avatar shape {merged['shape']!r}. Valid: {sorted(VALID_AVATAR_SHAPES)}")
    if merged["glowMode"] not in VALID_AVATAR_GLOW_MODES:
        raise ValueError(
            f"Invalid avatar glow_mode {merged['glowMode']!r}. Valid (non-green): {sorted(VALID_AVATAR_GLOW_MODES)}"
        )
    if merged["motion"] not in VALID_AVATAR_MOTIONS:
        raise ValueError(f"Invalid avatar motion {merged['motion']!r}. Valid: {sorted(VALID_AVATAR_MOTIONS)}")
    if merged["position"] not in VALID_AVATAR_POSITIONS:
        raise ValueError(f"Invalid avatar position {merged['position']!r}. Valid: {sorted(VALID_AVATAR_POSITIONS)}")
    if merged["sensitivity"] not in VALID_AVATAR_SENSITIVITIES:
        raise ValueError(
            f"Invalid avatar sensitivity {merged['sensitivity']!r}. Valid: {sorted(VALID_AVATAR_SENSITIVITIES)}"
        )

    return {
        "packDir": str(pack_dir),
        "packName": str(manifest.get("name") or pack_dir.name),
        **merged,
        "sprites": sprites,
        "availableMoods": sorted(k for k in sprites if k not in CORE_SPRITE_KEYS),
    }


def stage_avatar_pack(
    avatar_cfg: dict[str, Any] | None,
    dst_dir: Path,
    rel_prefix: str,
    use_hardlink: bool = True,
) -> tuple[dict[str, Any] | None, set[str], float]:
    """
    Stage all discovered PNGTuber sprites into `dst_dir` with content-hashed filenames and build
    the Remotion-ready `ChapterRenderPayload.avatar` dict.
    """
    if not avatar_cfg:
        return None, set(), 0.0

    dst_dir.mkdir(parents=True, exist_ok=True)
    staged_paths: dict[str, str] = {}
    keep_files: set[str] = set()
    latest_mtime = 0.0
    file_to_staged_name: dict[Path, str] = {}
    target_max_px = max(512, int(avatar_cfg.get("sizePx", 200)) * 2)

    for key, src_p in sorted(avatar_cfg["sprites"].items()):
        src_path = Path(src_p)
        if src_path in file_to_staged_name:
            staged_name = file_to_staged_name[src_path]
        else:
            st = src_path.stat()
            latest_mtime = max(latest_mtime, st.st_mtime)
            sig = sha256_str(f"{src_path}|{st.st_size}|{st.st_mtime_ns}|max{target_max_px}")[:8]
            staged_name = f"avatar_{src_path.stem}_{sig}{src_path.suffix.lower()}"
            dst_p = dst_dir / staged_name
            _stage_sprite_image(src_path, dst_p, max_px=target_max_px, use_hardlink=use_hardlink)
            file_to_staged_name[src_path] = staged_name
        keep_files.add(staged_name)
        staged_paths[key] = f"{rel_prefix}/{staged_name}"

    payload = {
        "enabled": True,
        "packName": avatar_cfg["packName"],
        "sizePx": avatar_cfg["sizePx"],
        "shape": avatar_cfg["shape"],
        "glowMode": avatar_cfg["glowMode"],
        "motion": avatar_cfg["motion"],
        "position": avatar_cfg["position"],
        "sensitivity": avatar_cfg["sensitivity"],
        "reactionDurationSec": avatar_cfg["reactionDurationSec"],
        "hideOnChapterCards": avatar_cfg["hideOnChapterCards"],
        "sprites": staged_paths,
    }
    return payload, keep_files, latest_mtime
