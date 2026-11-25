"""Regression fixtures for scripts/report_connected_failures.py.

The connected runner under AGP 9.5.1 (android-test-engine 1.0.8) writes ``TEST-<device>.xml`` with
only the failure trace and no per-test stream element, and ``LogcatCollector`` writes each test's
device output in a sibling file named ``logcat-<package>.<class>-<method>.txt`` inside the same
results directory. That is the layout these fixtures build: a device directory holding
``TEST-<device>.xml`` next to the logcat files. A synthetic ``<system-out>`` node would not
exercise it.

Each test runs the reporter against a throwaway workspace, because the reporter derives its results
path from its own location (``Path(__file__).resolve().parents[1]``).
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
REPORTER = REPO / "scripts" / "report_connected_failures.py"
RESULTS = Path("android/app/build/outputs/androidTest-results/connected/debug")
CLASS = "com.diplomaquest.nativeapp.CasinoJourneyTest"


def _device(tmp_path: Path) -> Path:
    scripts = tmp_path / "scripts"
    scripts.mkdir(parents=True)
    shutil.copy2(REPORTER, scripts / REPORTER.name)
    device = tmp_path / RESULTS / "emulator-5554"
    device.mkdir(parents=True)
    return device


def _run(tmp_path: Path) -> str:
    proc = subprocess.run(
        [sys.executable, str(tmp_path / "scripts" / REPORTER.name)],
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout


def _report(device: Path, name: str, failure: str) -> None:
    (device / "TEST-emulator-5554.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<testsuite name="{CLASS}" tests="1" failures="1">\n'
        f'  <testcase classname="{CLASS}" name="{name}" time="30.5">\n'
        f'    <failure>{failure}</failure>\n'
        "  </testcase>\n"
        "</testsuite>\n"
    )


def test_prints_the_device_logcat_that_belongs_to_the_failing_case(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig[0]", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}-dig.txt").write_text(
        "11-25 13:02:10.001 I/TestRunner: started\nDIG_TIMEOUT\nLOGCAT_MARKER\n"
    )

    out = _run(tmp_path)

    assert f"FAILED CASE {CLASS}#dig[0]" in out
    assert f"--- logcat logcat-{CLASS}-dig.txt" in out
    assert "LOGCAT_MARKER" in out


def test_keeps_a_tree_sized_failure_text_and_still_bounds_it(tmp_path: Path) -> None:
    device = _device(tmp_path)
    head_marker = "HEAD_MARKER"
    middle_marker = "MIDDLE_MARKER"
    tail_marker = "TAIL_MARKER"
    failure = (
        "AssertionError: TREE\n"
        + ("h" * 1_000)
        + head_marker
        + ("m" * 11_000)
        + middle_marker
        + ("d" * 9_500)
        + tail_marker
    )
    _report(device, "dig", failure)

    out = _run(tmp_path)

    assert head_marker in out
    assert tail_marker in out
    assert middle_marker not in out
    assert "characters omitted" in out


def test_ignores_a_logcat_belonging_to_another_test_method(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}-spin.txt").write_text("SPIN_MARKER\n")

    out = _run(tmp_path)

    assert "SPIN_MARKER" not in out
    assert "--- logcat" not in out


def test_ignores_a_logcat_whose_method_merely_starts_with_the_failing_one(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}-digSpot.txt").write_text("SPOT_MARKER\n")

    out = _run(tmp_path)

    assert "SPOT_MARKER" not in out
    assert "--- logcat" not in out


def test_falls_back_to_a_class_wide_logcat(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}.txt").write_text("CLASSWIDE_MARKER\n")

    out = _run(tmp_path)

    assert f"--- logcat logcat-{CLASS}.txt" in out
    assert "CLASSWIDE_MARKER" in out


def test_accepts_a_parameterized_log_whose_brackets_became_underscores(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig[0]", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}-dig_0_.txt").write_text("SANITIZED_MARKER\n")

    out = _run(tmp_path)

    assert f"--- logcat logcat-{CLASS}-dig_0_.txt" in out
    assert "SANITIZED_MARKER" in out


def test_ignores_a_logcat_of_a_class_whose_name_starts_with_the_failing_one(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig", "AssertionError: DIG_TIMEOUT")
    sibling = "com.diplomaquest.nativeapp.CasinoJourneyTestExtra"
    (device / f"logcat-{sibling}.txt").write_text("SIBLING_CLASS_MARKER\n")
    (device / f"logcat-{sibling}-other.txt").write_text("SIBLING_METHOD_MARKER\n")

    out = _run(tmp_path)

    assert "SIBLING_CLASS_MARKER" not in out
    assert "SIBLING_METHOD_MARKER" not in out
    assert "--- logcat" not in out


def test_keeps_the_original_cause_in_a_nested_journey_timeout(tmp_path: Path) -> None:
    device = _device(tmp_path)
    tree_marker = "FAILURE_POINT_TREE_MARKER"
    cause_marker = "Caused by: androidx.compose.ui.test.ComposeTimeoutException: Condition still not satisfied"
    cleanup_marker = "SUPPRESSED_CLEANUP_MARKER"
    tail_marker = "LOGCAT_TAIL_MARKER"
    failure = (
        "java.lang.AssertionError: JOURNEY_FAILURE digs=0 rolls=1\n"
        "\tat com.diplomaquest.nativeapp.CasinoJourneyTest.restore(CasinoJourneyTest.kt:511)\n"
        f"\tSuppressed: java.lang.AssertionError: {cleanup_marker}\n"
        + ("f" * 1_500)
        + "\nCaused by: java.lang.AssertionError: WAIT_TIMEOUT text=\"Authoritative turn 1\"\nTREE\n"
        + ("t" * 5_800)
        + tree_marker
        + "\n"
        + ("s" * 6_000)
        + f"\n{cause_marker}\n"
        + ("c" * 7_500)
        + f"\n{tail_marker}"
    )
    _report(device, "animatedJackpotCampRaidAndLiveBalances", failure)

    out = _run(tmp_path)

    assert tree_marker in out
    assert cause_marker in out
    assert cleanup_marker in out
    assert tail_marker in out


def test_keeps_a_cause_class_name_whole_when_the_tail_starts_inside_it(tmp_path: Path) -> None:
    device = _device(tmp_path)
    cause_line = "\nCaused by: androidx.compose.ui.test.ComposeTimeoutException: Condition still not satisfied"
    cause_start = 13_001
    tail_start = cause_start + 44
    failure = "f" * 13_000 + cause_line + "c" * (tail_start + 6_000 - 13_000 - len(cause_line))
    _report(device, "animatedJackpotCampRaidAndLiveBalances", failure)

    out = _run(tmp_path)

    assert "androidx.compose.ui.test.ComposeTimeoutException" in out


def test_names_the_suppressed_failure_an_excerpt_has_to_drop(tmp_path: Path) -> None:
    device = _device(tmp_path)
    dropped_marker = "DROPPED_CLEANUP_MARKER"
    failure = (
        "java.lang.AssertionError: JOURNEY_FAILURE digs=0 rolls=1\n"
        + ("f" * 14_000)
        + f"\n\tSuppressed: java.lang.AssertionError: {dropped_marker}\n"
        + ("g" * 2_000)
        + "\nCaused by: java.lang.AssertionError: WAIT_TIMEOUT\nTREE\n"
        + ("t" * 8_000)
        + "\nLOGCAT_TAIL_MARKER"
    )
    _report(device, "animatedJackpotCampRaidAndLiveBalances", failure)

    out = _run(tmp_path)

    assert dropped_marker not in out
    assert "1 suppressed failure among them" in out


def test_counts_a_suppressed_failure_whose_newline_the_head_retains(tmp_path: Path) -> None:
    device = _device(tmp_path)
    dropped_marker = "DROPPED_AT_THE_BOUNDARY_MARKER"
    opening = "AssertionError: JOURNEY_FAILURE digs=0 rolls=1\n"
    failure = (
        opening
        + ("f" * (12_000 - 1 - len(opening)))
        + f"\n\tSuppressed: java.lang.AssertionError: {dropped_marker}\n"
        + ("g" * 8_000)
        + "\nTAIL_MARKER"
    )
    _report(device, "animatedJackpotCampRaidAndLiveBalances", failure)

    out = _run(tmp_path)

    assert dropped_marker not in out
    assert "1 suppressed failure among them" in out


def test_ignores_another_methods_parameterized_log_when_method_lengths_differ(tmp_path: Path) -> None:
    device = _device(tmp_path)
    _report(device, "dig", "AssertionError: DIG_TIMEOUT")
    (device / f"logcat-{CLASS}-foo_0_.txt").write_text("OTHER_PARAM_MARKER\n")

    out = _run(tmp_path)

    assert "OTHER_PARAM_MARKER" not in out
    assert "--- logcat" not in out


def test_reports_no_evidence_when_the_results_tree_is_absent(tmp_path: Path) -> None:
    scripts = tmp_path / "scripts"
    scripts.mkdir(parents=True)
    shutil.copy2(REPORTER, scripts / REPORTER.name)

    out = _run(tmp_path)

    assert out.startswith("Connected test evidence: no XML results found")
