"""Print failing instrumentation cases from connected Android test XML results.

Diagnostic only: always exits 0 so it can run after a failed Gradle invocation
without masking the real result. verify_connected_tests.py remains the gate.

Artifact storage is quota-limited on this account, so the run log is the only
evidence a red leaves behind. The connected runner's XML keeps only the failure
text and writes each test's device output to a sibling logcat file instead of
emitting stream elements, so both are printed: the failure text up to its bound,
then the tail of the logcat recorded for that case.
"""
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

JOURNEY_TREE_CHARS = 6_000
FAILURE_HEAD = 2 * JOURNEY_TREE_CHARS
FAILURE_TAIL = JOURNEY_TREE_CHARS
STREAM_TAIL = 20_000


def tail(text: str, limit: int) -> str:
    text = text.strip()
    if len(text) <= limit:
        return text
    return f"... ({len(text) - limit} earlier characters omitted)\n{text[-limit:]}"


def excerpt(text: str, head: int, tail_size: int) -> str:
    text = text.strip()
    if len(text) <= head + tail_size:
        return text
    omitted = len(text) - head - tail_size
    return f"{text[:head]}\n... ({omitted} characters omitted) ...\n{text[-tail_size:]}"


def method_component(stem: str, simple: str) -> str | None:
    marker = f"{simple}-"
    if marker not in stem:
        return None
    return stem.split(marker, 1)[1] or None


def case_logcat(report: Path, classname: str, name: str) -> list[Path]:
    """Device logs the connected runner recorded for one case, matched by class and method."""
    simple = classname.rsplit(".", 1)[-1]
    method = name.split("[", 1)[0]
    for directory in (report.parent, report.parent.parent):
        exact: list[Path] = []
        classwide: list[Path] = []
        for log in sorted(directory.glob(f"logcat-*{simple}*.txt")):
            component = method_component(log.stem, simple)
            if component is None:
                classwide.append(log)
            elif component == method or component.startswith(f"{method}["):
                exact.append(log)
        if exact or classwide:
            return exact or classwide
    return []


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
            classname = case.get("classname") or ""
            name = case.get("name") or ""
            print(f"FAILED CASE {classname}#{name}")
            for node in case:
                if node.tag in ("failure", "error"):
                    text = (node.text or "").strip()
                    if text:
                        print(excerpt(text, FAILURE_HEAD, FAILURE_TAIL))
                elif node.tag in ("system-out", "system-err"):
                    text = (node.text or "").strip()
                    if text:
                        print(f"--- {node.tag} for {name}")
                        print(tail(text, STREAM_TAIL))
            for log in case_logcat(report, classname, name):
                try:
                    text = log.read_text(errors="replace")
                except OSError as error:
                    print(f"--- logcat {log.name}: unreadable ({error})")
                    continue
                print(f"--- logcat {log.name} for {name}")
                print(tail(text, STREAM_TAIL))
    print(f"Connected test evidence: {failed} failing case(s) across {len(reports)} report(s)")


if __name__ == "__main__":
    try:
        main()
    except OSError as error:
        print(f"report_connected_failures: {error}", file=sys.stderr)
