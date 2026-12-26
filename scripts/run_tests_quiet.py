#!/usr/bin/env python3
"""Low-context-token Python test runner for `video-studio`.

Captures verbose `print()` / temp-file logs on passing tests and prints a 1-line summary
when green, while surfacing full captured stdout/stderr + tracebacks on any failure.

Usage:
  python scripts/run_tests_quiet.py                         # run all tests in tests/
  python scripts/run_tests_quiet.py test_desktop_workspace  # run targeted module(s)
"""

from __future__ import annotations

import argparse
import io
import sys
import time
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
TESTS_DIR = REPO_ROOT / "tests"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Quiet targeted unittest runner for video-studio")
    parser.add_argument("targets", nargs="*", help="Optional test module names or dotted test paths (e.g. test_desktop_workspace)")
    args = parser.parse_args(argv)

    loader = unittest.TestLoader()
    if args.targets:
        suite = unittest.TestSuite()
        if str(TESTS_DIR) not in sys.path:
            sys.path.insert(0, str(TESTS_DIR))
        for t in args.targets:
            clean = t.removesuffix(".py").replace("tests/", "").replace("tests.", "")
            suite.addTests(loader.loadTestsFromName(clean))
    else:
        suite = loader.discover(start_dir=str(TESTS_DIR))

    t0 = time.perf_counter()
    report_buf = io.StringIO()
    runner = unittest.TextTestRunner(stream=report_buf, verbosity=0, buffer=True)
    result = runner.run(suite)
    elapsed = time.perf_counter() - t0

    if not result.wasSuccessful():
        sys.stderr.write(report_buf.getvalue())
        print(
            f"FAILED · Ran {result.testsRun} tests in {elapsed:.2f}s "
            f"(failures={len(result.failures)}, errors={len(result.errors)})",
            file=sys.stderr,
        )
        return 1

    scope = ",".join(args.targets) if args.targets else "all"
    print(f"OK · {result.testsRun}/{result.testsRun} Python tests passed [{scope}] ({elapsed:.2f}s)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
