"""Fail closed when Android instrumentation omits, skips or fails tests."""
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET


def verify(repo: Path) -> None:
    android = (repo / "android" / "app") if (repo / "android" / "app").exists() else (repo / "diploma-quest-android" / "app")
    expected = sum(
        len(re.findall(r"(?m)^\s*@Test\b", source.read_text()))
        for source in (android / "src/androidTest").rglob("*.kt")
    )
    reports = sorted((android / "build/outputs/androidTest-results/connected/debug").rglob("*.xml"))
    roots = [ET.parse(report).getroot() for report in reports]
    cases = [case for root in roots for case in root.iter("testcase")]
    problems = [
        node for root in roots for tag in ("failure", "error", "skipped")
        for node in root.iter(tag)
    ]
    declared_problems = sum(
        int(root.attrib.get(key, 0))
        for root in roots for key in ("failures", "errors", "skipped")
    )
    identities = {(case.get("classname"), case.get("name")) for case in cases}
    print(
        f"Connected test evidence: expected={expected}, cases={len(cases)}, "
        f"unique={len(identities)}, problems={len(problems)}, "
        f"declared_problems={declared_problems}"
    )
    if (
        expected < 1
        or len(cases) != expected
        or len(identities) != expected
        or problems
        or declared_problems
    ):
        raise RuntimeError("Incomplete or unsuccessful connected instrumentation suite")
    print(f"Verified complete suite: {len(cases)} connected Android tests passed")


if __name__ == "__main__":
    try:
        verify(Path(__file__).resolve().parents[1])
    except (OSError, ET.ParseError, ValueError, RuntimeError) as error:
        sys.exit(str(error))
