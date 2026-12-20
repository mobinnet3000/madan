#!/usr/bin/env python3
"""Scan UI source files for dev hints, hype copy, filler/mock text, and debug leftovers."""

from __future__ import annotations

import re
import sys
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

EXTENSIONS = {".tsx", ".jsx", ".ts", ".js", ".html"}
IGNORE_DIRS = {"node_modules", "dist", "build", ".git", "__pycache__", ".vite"}

RULES: list[tuple[str, str, re.Pattern[str]]] = [
    (
        "hype_fa",
        "Persian hype / AI commentary copy",
        re.compile(
            r"(جادویی|خفن|فوق‌العاده|فوق العاده|بی‌نظیر|شگفت‌انگیز|شگفت انگیز|"
            r"همونیه که|همان‌طور که خواستید|همانطور که خواستید|"
            r"کاملاً هوشمند|این صفحه این.?طور کار|به سادگی|لذت ببرید)"
        ),
    ),
    (
        "hype_en",
        "English hype / AI commentary copy",
        re.compile(
            r"\b(magical|awesome|amazing|supercharged|game[- ]changing|"
            r"revolutionary|what you asked for|here is your|effortless|next[- ]level)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "dev_hint_fa",
        "Persian dev/tutorial/hint copy",
        re.compile(
            r"(برای تست کلیک|در حال توسعه|داده.?های نمونه|مقدار نمونه|"
            r"متصل به (بک.?اند|سرور|api)|این بخش به|راهنما:|نکته:|"
            r"در این قسمت می.?توانید|این دکمه برای)",
            re.IGNORECASE,
        ),
    ),
    (
        "dev_hint_en",
        "English dev/placeholder/todo copy",
        re.compile(
            r"\b(lorem ipsum|TODO|FIXME|console\.log\(|mock\s*data|sample\s*data|"
            r"dummy\s*data|coming soon|click here to test|pro tip:)\b",
            re.IGNORECASE,
        ),
    ),
]


def iter_files(target: Path):
    if target.is_file():
        if target.suffix in EXTENSIONS:
            yield target
        return
    for path in target.rglob("*"):
        if not path.is_file() or path.suffix not in EXTENSIONS:
            continue
        if any(part in IGNORE_DIRS for part in path.parts):
            continue
        yield path


def is_comment_line(line: str) -> bool:
    stripped = line.strip()
    return stripped.startswith("//") or stripped.startswith("/*") or stripped.startswith("*")


def scan_path(target: Path) -> list[str]:
    findings: list[str] = []
    for file_path in sorted(iter_files(target)):
        try:
            text = file_path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            findings.append(f"[ERR] {file_path}: {exc}")
            continue
        for line_no, line in enumerate(text.splitlines(), start=1):
            if is_comment_line(line):
                continue
            for rule_id, label, pattern in RULES:
                match = pattern.search(line)
                if match:
                    snippet = line.strip()
                    if len(snippet) > 140:
                        snippet = snippet[:137] + "..."
                    findings.append(
                        f"[{rule_id}] {file_path}:{line_no} ({label}: '{match.group(0)}') -> {snippet}"
                    )
    return findings


def main() -> int:
    targets = [Path(arg) for arg in sys.argv[1:]] or [Path("frontend/src")]
    all_findings: list[str] = []
    for target in targets:
        if not target.exists():
            print(f"[SKIP] Path does not exist: {target}")
            continue
        all_findings.extend(scan_path(target))

    if not all_findings:
        print("OK: No UI fluff, dev hints, or hype copy detected.")
        return 0

    for item in all_findings:
        print(item)
    print(f"\nTotal findings: {len(all_findings)}")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
