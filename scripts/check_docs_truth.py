#!/usr/bin/env python3
"""Docs truth checker (stdlib only).

Derives counts from the repo and fails loudly if the three truth documents
(root AGENTS.md, server/AGENTS.md, docs/PILOT_READINESS.md) drift from the
code: workflow and table counts, test-file claims, and the specific stale
sentences removed in the 2026-12-08 truth pass (DIP-194/245/246).

Run from the repo root: python3 scripts/check_docs_truth.py
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Claims the truth pass removed. If any of these reappear, the docs lie again.
FORBIDDEN = [
    "22 tables",
    "28 workflows",
    "18/18",
    "no antivirus",
    "no full PDF structure parsing",
    "no PDF parser hardening",
    "no scan log",
    "no uptime alert",
    "None of those",
    "no paging\nor alert",
    "no endpoint and no audit trail",
    "account export/deletion, antivirus scanning, alerting and multi-tenant isolation do not",
]

# Claims the truth pass added; each needs a code anchor to stay true.
REQUIRED_ANCHORS = [
    ("(docs claim account export exists)", "/api/export", "server/server.mjs"),
    ("(docs claim account deletion exists)", "/api/account", "server/server.mjs"),
    ("(docs claim antivirus scanning exists)", "clamav.mjs", "server/evidence.mjs"),
    ("(docs claim antivirus tests exist)", "", "server/tests/antivirus.test.mjs"),
    ("(docs claim evidence hardening tests exist)", "", "server/tests/evidence-hardening.test.mjs"),
    ("(docs claim account-data tests exist)", "", "server/tests/account-data.test.mjs"),
    ("(docs claim watchdog workflow exists)", "", ".github/workflows/dq-watchdog.yml"),
    ("(docs claim uptime workflow exists)", "", ".github/workflows/dq-uptime.yml"),
]


def read(path):
    return (ROOT / path).read_text(encoding="utf-8")


def count_tables():
    total = 0
    for mjs in sorted((ROOT / "server").glob("*.mjs")):
        total += mjs.read_text(encoding="utf-8").count("CREATE TABLE IF NOT EXISTS")
    return total


def count_workflows():
    return len(list((ROOT / ".github" / "workflows").glob("*.yml")))


def fail(msg):
    print(f"docs-truth: {msg}", file=sys.stderr)
    sys.exit(1)


def main():
    root_doc = read("AGENTS.md")
    server_doc = read("server/AGENTS.md")
    pilot_doc = read("docs/PILOT_READINESS.md")

    docs = {"AGENTS.md": root_doc, "server/AGENTS.md": server_doc,
            "docs/PILOT_READINESS.md": pilot_doc}

    for name, text in docs.items():
        for claim in FORBIDDEN:
            if claim in text:
                fail(f"{name} still contains the removed stale claim {claim!r}")

    workflows = count_workflows()
    m = re.search(r"# (\d+) workflows", root_doc)
    if not m:
        fail("AGENTS.md structure block no longer states a workflow count")
    if int(m.group(1)) != workflows:
        fail(f"AGENTS.md says {m.group(1)} workflows, repo has {workflows} "
             f"(.github/workflows/*.yml)")

    tables = count_tables()
    m = re.search(r"SQLite schema \((\d+) tables\)", server_doc)
    if not m:
        fail("server/AGENTS.md no longer states the table count")
    if int(m.group(1)) != tables:
        fail(f"server/AGENTS.md says {m.group(1)} tables, server/*.mjs "
             f"creates {tables} (CREATE TABLE IF NOT EXISTS)")

    # A hard-coded test count in PILOT_READINESS would rot; demand the file
    # describes npm test without a pass/fail number.
    if re.search(r"npm test\s*#\s*\d+/\d+", pilot_doc):
        fail("docs/PILOT_READINESS.md pins a numeric npm test count")

    for label, needle, path in REQUIRED_ANCHORS:
        if needle:
            if needle not in read(path):
                fail(f"{label} but {path} does not contain {needle!r}")
        elif not (ROOT / path).exists():
            fail(f"{label} but {path} is missing")

    print(f"docs-truth: OK ({workflows} workflows, {tables} tables, "
          f"anchors verified)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
