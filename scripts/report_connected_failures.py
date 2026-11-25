"""Print failing instrumentation cases from connected Android test XML results.

Diagnostic only: always exits 0 so it can run after a failed Gradle invocation
without masking the real result. verify_connected_tests.py remains the gate.

Artifact storage is quota-limited on this account, so the run log is the only
evidence a red leaves behind. A failing case therefore also prints the stdout it
recorded: the journey tests dump the semantics tree and their fixture counters
there right before they fail, which is what a repair needs to read.
"""
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

FAILURE_HEAD = 4_000
STREAM_TAIL = 20_000


def tail(text: str, limit: int) -> str:
    text = text.strip()
    if len(text) <= limit:
        return text
    return f"... ({len(text) - limit} earlier characters omitted)\n{text[-limit:]}"


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    android = repo / "android" / "app"
    results = android / "build/outputs/androidTest-results/connected/debug"
    reports = sorted(results.rglob("*.xml")) if results.is_dir() else []
    if not reports:
        print("Connected test evidence: no XML results found")
        return
    failed = 0
    for report in reports:
        try:
            root = ET.parse(report).getroot()
        except (OSError, ET.ParseError) as error:
            print(f"REPORT {report.name}: unreadable ({error})")
            continue
        for case in root.iter("testcase"):
            if not any(node.tag in ("failure", "error") for node in case):
                continue
            failed += 1
            print(f"FAILED CASE {case.get('classname')}#{case.get('name')}")
            for node in case:
                if node.tag in ("failure", "error"):
                    text = (node.text or "").strip()
                    if text:
                        print(text[:FAILURE_HEAD])
                elif node.tag in ("system-out", "system-err"):
                    text = (node.text or "").strip()
                    if text:
                        print(f"--- {node.tag} for {case.get('name')}")
                        print(tail(text, STREAM_TAIL))
    print(f"Connected test evidence: {failed} failing case(s) across {len(reports)} report(s)")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        print(f"report_connected_failures: {error}", file=sys.stderr)
