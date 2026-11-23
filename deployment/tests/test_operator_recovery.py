import json
import runpy
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize("health_exit", [0, 1])
def test_recovery_exit_status_reports_bootstrap_failure(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    health_exit: int,
) -> None:
    script = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"
    recovery = runpy.run_path(str(script))["do_recover"]

    def host_run(command: list[str], cwd: str | None = None, timeout: int = 180) -> tuple[int, str, str]:
        if command[0] == "/usr/bin/docker":
            return health_exit, "", ""
        return 0, "disabled", ""

    def compose(*args: str, timeout: int = 180) -> tuple[int, str, str]:
        return 0, "", ""

    monkeypatch.setitem(recovery.__globals__, "run", host_run)
    monkeypatch.setitem(recovery.__globals__, "compose", compose)
    monkeypatch.setitem(recovery.__globals__, "runner_units", list)
    with pytest.raises(SystemExit) as stopped:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert stopped.value.code == health_exit
    assert result["ok"] == (health_exit == 0)
    assert result["health_ok"] == (health_exit == 0)


def test_recovery_installs_the_required_helper_from_the_checkout(monkeypatch, tmp_path):
    script = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"
    module = runpy.run_path(str(script))
    recovery = module["do_recover"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("HELPER_VERSION = 1\n# stale helper\n")
    content = f"HELPER_VERSION = {module['HELPER_VERSION']}\n# checkout helper\n"

    def host_run(command, cwd=None, timeout=180):
        if "show" in command:
            return 0, content, ""
        if command[0] == sys.executable and "-c" in command:
            finished = subprocess.run(command, capture_output=True, text=True)
            return finished.returncode, finished.stdout, finished.stderr
        if command[1:2] == ["-C"] and "rev-parse" in command:
            return 0, "a" * 40 + "\n", ""
        return 0, "disabled", ""

    def compose(*args, timeout=180):
        return 0, "", ""

    monkeypatch.setitem(recovery.__globals__, "run", host_run)
    monkeypatch.setitem(recovery.__globals__, "compose", compose)
    monkeypatch.setitem(recovery.__globals__, "runner_units", list)
    monkeypatch.setitem(recovery.__globals__, "__file__", str(target))

    with pytest.raises(SystemExit) as finished:
        recovery()

    assert finished.value.code == 0
    assert target.read_text() == content
