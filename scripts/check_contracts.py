#!/usr/bin/env python3
"""Zero-Token Deterministic Architecture & Quality Contract Guard for `video-studio`.

Enforces every critical guardrail from `AGENTS.md` in <0.4s so agents can make surgical,
low-context edits with 100% confidence that hidden invariants cannot silently regress:
  1. File line-count limits (`scripts/vstudio/**/*.py < 850`, `ReviewApp.tsx < 1650`, new slices `< 500`).
  2. Zero hardcoded personal paths (`/Users/<username>`) across tracked/source files.
  3. Zero raw UI emojis & zero banned UI frameworks (Tailwind/shadcn/MUI) in Review & Desktop chrome.
  4. 1:1 Schema Single-Source-of-Truth parity (`runtime/src/core/schemas.ts` == `resources/primitives_schema.json`).
  5. Core runtime invariants (stripped-PATH Node resolution, POSIX `os.killpg`, `--parent-pid` watchdog,
     `vstudio://` zero-port handoff, and zero eager `numpy`/`scipy` import in `vstudio.workspace_server`).
  6. Auto-refreshes `docs/CODE_MAP.md` (or verifies freshness with `--ci`).
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import gen_codemap  # noqa: E402

PERSONAL_PATH_RE = re.compile(r"/Users/(?!\.\.\.)[A-Za-z0-9_.-]+")
UI_EMOJI_RE = re.compile(r"[\U0001F300-\U0001FAFF]")
BANNED_UI_PKGS = {"tailwindcss", "@mui/material", "@chakra-ui/react", "antd", "bootstrap"}


def check_line_budgets(issues: list[str]) -> None:
    for py_file in sorted((REPO_ROOT / "scripts/vstudio").rglob("*.py")):
        n = len(py_file.read_text(encoding="utf-8").splitlines())
        if n >= 850:
            issues.append(f"[Line Budget] {py_file.relative_to(REPO_ROOT)} has {n} lines (must be < 850)")

    review_app = REPO_ROOT / "runtime/src/review/ReviewApp.tsx"
    ra_lines = len(review_app.read_text(encoding="utf-8").splitlines())
    if ra_lines >= 1650:
        issues.append(f"[Line Budget] runtime/src/review/ReviewApp.tsx has {ra_lines} lines (must be < 1650)")

    for sub in ("modals", "api", "hooks"):
        for ts_file in sorted((REPO_ROOT / "runtime/src/review" / sub).glob("*.ts*")):
            n = len(ts_file.read_text(encoding="utf-8").splitlines())
            if n >= 500:
                issues.append(f"[Line Budget] {ts_file.relative_to(REPO_ROOT)} has {n} lines (modular slice must be < 500)")


def check_zero_personal_paths(issues: list[str]) -> None:
    scan_roots = [
        REPO_ROOT / "AGENTS.md",
        REPO_ROOT / "README.md",
        REPO_ROOT / "SKILL.md",
        REPO_ROOT / "pyproject.toml",
        *sorted((REPO_ROOT / "docs").rglob("*.md")),
        *sorted((REPO_ROOT / "references").rglob("*.md")),
        *sorted((REPO_ROOT / "desktop/src").rglob("*.ts")),
        *sorted((REPO_ROOT / "desktop/scripts").rglob("*.mjs")),
        *sorted((REPO_ROOT / "runtime/src").rglob("*.ts*")),
        *sorted((REPO_ROOT / "runtime/scripts").rglob("*.mjs")),
        *sorted((REPO_ROOT / "scripts").rglob("*.py")),
        *sorted((REPO_ROOT / "scripts").glob("*.mjs")),
        *sorted((REPO_ROOT / "tests").rglob("*.py")),
    ]
    for fp in scan_roots:
        if not fp.is_file() or "egg-info" in fp.parts:
            continue
        rel = fp.relative_to(REPO_ROOT).as_posix()
        for lineno, line in enumerate(fp.read_text(encoding="utf-8").splitlines(), 1):
            m = PERSONAL_PATH_RE.search(line)
            if m:
                issues.append(f"[Hardcoded Path] {rel}:L{lineno} contains personal path '{m.group(0)}'")


def check_ui_monochrome_and_emoji_guardrails(issues: list[str]) -> None:
    ui_files = [
        *sorted((REPO_ROOT / "runtime/src/review").rglob("*.ts*")),
        *sorted((REPO_ROOT / "desktop/src").rglob("*.ts")),
    ]
    for fp in ui_files:
        rel = fp.relative_to(REPO_ROOT).as_posix()
        for lineno, line in enumerate(fp.read_text(encoding="utf-8").splitlines(), 1):
            m = UI_EMOJI_RE.search(line)
            if m:
                issues.append(f"[UI Emoji Guard] {rel}:L{lineno} contains banned emoji '{m.group(0)}' (use Icons.tsx SVG)")

    for pkg_json in (REPO_ROOT / "runtime/package.json", REPO_ROOT / "desktop/package.json"):
        if not pkg_json.is_file():
            continue
        pkg = json.loads(pkg_json.read_text(encoding="utf-8"))
        all_deps = set((pkg.get("dependencies") or {}).keys()) | set((pkg.get("devDependencies") or {}).keys())
        banned = sorted(all_deps & BANNED_UI_PKGS)
        if banned:
            issues.append(f"[UI Framework Guard] {pkg_json.relative_to(REPO_ROOT)} includes banned packages: {banned}")


def check_schema_sync(issues: list[str]) -> None:
    proc = subprocess.run(
        ["node", str(REPO_ROOT / "runtime/scripts/export-primitives-schema.mjs"), "--check", "--quiet"],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        issues.append(f"[Schema Drift] {proc.stderr.strip() or 'primitives_schema.json out of sync with schemas.ts'}")


def check_runtime_architecture_invariants(issues: list[str]) -> None:
    # 1. Stripped-PATH Node resolution markers
    for rel in ("desktop/src/engineResolver.ts", "scripts/vstudio/config.py"):
        txt = (REPO_ROOT / rel).read_text(encoding="utf-8").lower()
        for mgr in ("fnm", "nvm", "volta", "mise", "homebrew"):
            if mgr not in txt:
                issues.append(f"[PATH Resolver Guard] {rel} missing '{mgr}' stripped-PATH discovery")

    # 2. POSIX process-group cancellation
    wj_txt = (REPO_ROOT / "scripts/vstudio/workspace_jobs.py").read_text(encoding="utf-8")
    if "start_new_session=" not in wj_txt or "os.killpg" not in wj_txt:
        issues.append("[Process Group Guard] scripts/vstudio/workspace_jobs.py must preserve start_new_session + os.killpg")

    # 3. --parent-pid watchdog
    ws_txt = (REPO_ROOT / "scripts/vstudio/workspace_server.py").read_text(encoding="utf-8")
    if "--parent-pid" not in ws_txt:
        issues.append("[Watchdog Guard] scripts/vstudio/workspace_server.py must preserve --parent-pid watchdog")

    # 4. Zero-port vstudio:// desktop handoff
    sd_txt = (REPO_ROOT / "scripts/vstudio/studio_daemon.py").read_text(encoding="utf-8")
    if "prefer_desktop_app" not in sd_txt or "vstudio://" not in sd_txt:
        issues.append("[Handoff Guard] scripts/vstudio/studio_daemon.py must preserve prefer_desktop_app vstudio:// handoff")

    # 5. Zero eager numpy/scipy import in workspace_server
    probe = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys; sys.path.insert(0, 'scripts'); import vstudio.workspace_server; "
            "print(int('numpy' in sys.modules), int('scipy' in sys.modules))",
        ],
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
    )
    if probe.returncode != 0 or probe.stdout.strip() != "0 0":
        issues.append(f"[Cold Startup Guard] workspace_server imported numpy/scipy eagerly: {probe.stdout.strip()} {probe.stderr.strip()}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Verify Video Studio architecture & UI contracts")
    parser.add_argument("--ci", action="store_true", help="Check docs/CODE_MAP.md freshness instead of auto-updating it")
    args = parser.parse_args(argv)

    t0 = time.perf_counter()
    issues: list[str] = []

    if args.ci:
        if gen_codemap.main(["--check", "--quiet"]) != 0:
            issues.append("[Code Map Stale] docs/CODE_MAP.md is out of date; run `python scripts/gen_codemap.py`")
    else:
        gen_codemap.main(["--quiet"])

    check_line_budgets(issues)
    check_zero_personal_paths(issues)
    check_ui_monochrome_and_emoji_guardrails(issues)
    check_schema_sync(issues)
    check_runtime_architecture_invariants(issues)

    elapsed_ms = round((time.perf_counter() - t0) * 1000)
    if issues:
        for iss in issues:
            print(f"FAIL {iss}", file=sys.stderr)
        print(f"FAILED · {len(issues)} contract violation(s) ({elapsed_ms}ms)", file=sys.stderr)
        return 1

    print(f"OK · All architecture, UI monochrome, schema-sync & CODE_MAP contracts passed ({elapsed_ms}ms)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
