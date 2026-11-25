"""Print failing instrumentation cases from connected Android test XML results.

Diagnostic only: always exits 0 so it can run after a failed Gradle invocation
without masking the real result. verify_connected_tests.py remains the gate.
"""
from pathlib import Path
import sys
import xml.etree.ElementTree as ET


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
            for node in case:
                if node.tag in ("failure", "error"):
                    failed += 1
                    print(f"FAILED CASE {case.get('classname')}#{case.get('name')}")
                    text = (node.text or "").strip()
                    if text:
                        print(text[:4000])
    print(f"Connected test evidence: {failed} failing case(s) across {len(reports)} report(s)")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        print(f"report_connected_failures: {error}", file=sys.stderr)
