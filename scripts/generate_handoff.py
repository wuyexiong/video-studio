#!/usr/bin/env python3
"""Standalone CLI to deterministically generate `stage2_handoff.md` from a finalized project."""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

_SCRIPTS_DIR = str(Path(__file__).resolve().parent)
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)

if __name__ == "__main__" and sys.version_info < (3, 10):
    _root = Path(__file__).resolve().parent.parent
    _cand_py = os.environ.get("VSTUDIO_PYTHON")
    if not _cand_py and (_root / ".vstudio.local.json").is_file():
        try:
            _cand_py = json.loads((_root / ".vstudio.local.json").read_text(encoding="utf-8")).get("python_bin")
        except Exception:
            _cand_py = None
    if not _cand_py and (_root / ".venv" / "bin" / "python").is_file():
        _cand_py = str(_root / ".venv" / "bin" / "python")
    if _cand_py and Path(_cand_py).is_file() and Path(_cand_py).resolve() != Path(sys.executable).resolve():
        os.execv(_cand_py, [_cand_py, *sys.argv])

from vstudio.handoff import write_stage2_handoff  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description="Deterministically generate stage2_handoff.md for Session 3/4.")
    parser.add_argument("--project", required=True, help="Path to finalized video_project_en.json")
    parser.add_argument("--out-dir", default=None, help="Preview output dir containing *_script_review.md (default: ./video_output_en)")
    parser.add_argument("--output", default=None, help="Destination handoff path (default: <project_dir>/stage2_handoff.md)")
    parser.add_argument("--manifest", default=None, help="Optional ./assets/shared/MANIFEST.md path")
    args = parser.parse_args()

    out_path = write_stage2_handoff(
        proj_path=Path(args.project),
        out_dir=Path(args.out_dir) if args.out_dir else None,
        handoff_path=Path(args.output) if args.output else None,
        manifest_path=Path(args.manifest) if args.manifest else None,
    )
    print(f"==> [Handoff Written] {out_path}")


if __name__ == "__main__":
    main()
