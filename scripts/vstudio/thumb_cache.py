"""Zero-dependency 640px Hub thumbnail resizer & mtime-keyed disk cache (cuts Chromium GPU textures 9x-36x)."""

from __future__ import annotations

import os
import struct
import subprocess
import sys
from pathlib import Path

from .config import sha256_str
from .fs_sync import make_unique_tmp_path


_SIPS_BIN = "/usr/bin/sips"
_RESIZABLE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".heic", ".tiff", ".tif", ".bmp"}


def _probe_image_width_fast(img_path: Path) -> int | None:
    """Read pixel width from PNG/JPEG headers in pure Python (<0.1ms) without loading image bytes."""
    try:
        with img_path.open("rb") as f:
            head = f.read(32)
            # PNG signature + IHDR width at bytes 16..20
            if len(head) >= 24 and head[:8] == b"\x89PNG\r\n\x1a\n" and head[12:16] == b"IHDR":
                return struct.unpack(">I", head[16:20])[0]
            # JPEG SOF marker scan
            if len(head) >= 2 and head[:2] == b"\xff\xd8":
                f.seek(2)
                while True:
                    marker_prefix = f.read(1)
                    if not marker_prefix:
                        break
                    if marker_prefix != b"\xff":
                        continue
                    marker = f.read(1)
                    while marker == b"\xff":
                        marker = f.read(1)
                    if not marker:
                        break
                    m = marker[0]
                    if m in (0xD8, 0xD9, 0x01) or (0xD0 <= m <= 0xD7):
                        continue
                    seg_len_b = f.read(2)
                    if len(seg_len_b) < 2:
                        break
                    seg_len = struct.unpack(">H", seg_len_b)[0]
                    if seg_len < 2:
                        break
                    if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                        sof = f.read(5)
                        if len(sof) == 5:
                            return struct.unpack(">H", sof[3:5])[0]
                        break
                    f.seek(seg_len - 2, os.SEEK_CUR)
    except OSError:
        return None
    return None


def _prune_old_thumbs(thumb_dir: Path, keep_max: int = 24) -> None:
    try:
        items = [p for p in thumb_dir.iterdir() if p.is_file() and p.name.startswith("thumb_") and p.suffix == ".jpg"]
        if len(items) <= keep_max:
            return
        items.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        for stale in items[keep_max:]:
            stale.unlink(missing_ok=True)
    except OSError:
        pass


def get_or_build_cached_thumb(
    src_path: Path,
    cache_dir: Path,
    max_width: int = 640,
    jpeg_quality: int = 84,
) -> Path:
    """
    Return a 640px-wide JPEG thumbnail cached in `<cache_dir>/thumbs/` keyed by source path + size + mtime.
    Uses macOS built-in `/usr/bin/sips` (zero Python imaging dependencies, ~15-30ms once per asset edit).
    Falls back cleanly to `src_path` on non-macOS platforms, small images, or unsupported formats.
    """
    if not src_path.is_file():
        return src_path
    ext = src_path.suffix.lower()
    if ext not in _RESIZABLE_EXTS:
        return src_path
    if sys.platform != "darwin" or not Path(_SIPS_BIN).is_file():
        return src_path

    try:
        st = src_path.stat()
    except OSError:
        return src_path

    # Skip resizing if already <= max_width and already a small JPEG
    probed_w = _probe_image_width_fast(src_path)
    if probed_w is not None and probed_w <= int(max_width) and ext in {".jpg", ".jpeg"} and st.st_size <= 160 * 1024:
        return src_path

    key = sha256_str(f"thumb_v1|{src_path.resolve()}|{st.st_size}|{st.st_mtime_ns}|w={int(max_width)}|q={int(jpeg_quality)}")[:14]
    thumb_dir = cache_dir / "thumbs"
    cached_jpg = thumb_dir / f"thumb_{key}.jpg"
    if cached_jpg.is_file() and cached_jpg.stat().st_size > 0:
        return cached_jpg

    thumb_dir.mkdir(parents=True, exist_ok=True)
    tmp_jpg = make_unique_tmp_path(cached_jpg, ".jpg")
    try:
        cmd = [_SIPS_BIN]
        if probed_w is None or probed_w > int(max_width):
            cmd.extend(["--resampleWidth", str(int(max_width))])
        cmd.extend(["-s", "format", "jpeg", "-s", "formatOptions", str(int(jpeg_quality)), str(src_path), "--out", str(tmp_jpg)])
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8, check=False)
        if res.returncode == 0 and tmp_jpg.is_file() and tmp_jpg.stat().st_size > 0:
            tmp_jpg.replace(cached_jpg)
            _prune_old_thumbs(thumb_dir)
            return cached_jpg
    except Exception:
        pass
    finally:
        tmp_jpg.unlink(missing_ok=True)

    return src_path
