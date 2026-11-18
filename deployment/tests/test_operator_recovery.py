import json
import runpy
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
