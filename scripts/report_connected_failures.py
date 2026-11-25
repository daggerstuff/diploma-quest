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
import re
import sys
import xml.etree.ElementTree as ET

JOURNEY_TREE_CHARS = 6_000
FAILURE_HEAD = 2 * JOURNEY_TREE_CHARS
CAUSE_BUDGET = 2_000
FAILURE_TAIL = JOURNEY_TREE_CHARS
STREAM_TAIL = 20_000
SUPPRESSED_HEADER = re.compile(r"(?m)^\tSuppressed: ")


def tail(text: str, limit: int) -> str:
    text = text.strip()
    if len(text) <= limit:
        return text
    return f"... ({len(text) - limit} earlier characters omitted)\n{text[-limit:]}"


def gap(text: str, start: int, end: int) -> str:
    """The marker for ``text[start:end]``, naming any suppressed failure it drops.

    A journey exception carries its cleanup failures as suppressed exceptions, so they are the one
    kind of evidence an excerpt must never lose track of: when the budget drops them, the marker
    says how many. The header is found at its own line start rather than behind a newline the
    retained head may have kept, which would otherwise hide the failure this marker exists for.
    """
    dropped = len(SUPPRESSED_HEADER.findall(text, start, end))
    note = f"... ({end - start} characters omitted"
    if dropped:
        note += f", {dropped} suppressed failure{'s' if dropped > 1 else ''} among them"
    return note + ") ..."


def excerpt(text: str, head: int, tail_size: int, cause_budget: int = CAUSE_BUDGET) -> str:
    text = text.strip()
    if len(text) <= head + tail_size:
        return text
    tail_start = len(text) - tail_size
    cause_index = text.rfind("\nCaused by: ")
    if cause_index != -1:
        cause_start = cause_index + 1
        cause_end = min(cause_start + cause_budget, tail_start)
        if cause_start < tail_start and cause_end > head:
            if cause_start <= head:
                parts = [text[:cause_end]]
            else:
                parts = [text[:head], gap(text, head, cause_start), text[cause_start:cause_end]]
            if tail_start > cause_end:
                parts.append(gap(text, cause_end, tail_start))
                parts.append(text[tail_start:])
            else:
                parts[-1] += text[cause_end:]
            return "\n".join(parts)
    return f"{text[:head]}\n{gap(text, head, tail_start)}\n{text[tail_start:]}"


def log_target(stem: str) -> tuple[str, str | None]:
    """The class and method a runner log records, named ``logcat-<class>[-<method>].txt``."""
    parts = stem.split("-", 2)
    return parts[1], parts[2] if len(parts) > 2 else None


def names_method(component: str, method: str) -> bool:
    """Whether a method component names this method, plain or with inline parameters.

    A parameterized case reaches the file name as ``dig[0]`` on one runner and as ``dig_0_`` on a
    runner that replaces brackets, and neither may be read as a method that merely starts with the
    same letters.
    """
    if component == method:
        return True
    if not component.startswith(method):
        return False
    suffix = component[len(method) :]
    return re.fullmatch(r"\[[^\]]*\]|_\d+(?:_\d+)*_?", suffix) is not None


def case_logcat(report: Path, classname: str, name: str) -> list[Path]:
    """Device logs the connected runner recorded for one case, matched by class and method."""
    simple = classname.rsplit(".", 1)[-1]
    method = name.split("[", 1)[0]
    for directory in (report.parent, report.parent.parent):
        exact: list[Path] = []
        classwide: list[Path] = []
        for log in sorted(directory.glob("logcat-*.txt")):
            owner, component = log_target(log.stem)
            if owner.rsplit(".", 1)[-1] != simple:
                continue
            if component is None:
                classwide.append(log)
            elif names_method(component, method):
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
