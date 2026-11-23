import json
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

CHECKOUT = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"


def _installed_helper(tmp_path: Path) -> Path:
    """Put the current helper where the recovery workflow executes it.

    runner-recovery.yml runs the installed /opt/dq/bin/dq-ops.py, so recovery is
    whatever that copy contains. Loading the module from this target keeps the test on
    the executed entry point instead of the checkout; the marker makes the installed
    copy stale relative to the master helper the installer must converge to.
    """
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text(CHECKOUT.read_text() + "# installed before the master fix\n")
    return target


def _host_run(calls, *, head, head_body, master_body, reachable=True, fetch_ok=True,
              health_exit=0):
    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        if command[:1] == ["/usr/bin/git"] and "fetch" in command:
            return (0 if fetch_ok else 1), "", ("" if fetch_ok else "could not read from remote")
        if command[:1] == ["/usr/bin/git"] and "cat-file" in command:
            return 0, "", ""
        if command[:1] == ["/usr/bin/git"] and "merge-base" in command:
            return (0 if reachable else 1), "", ""
        if command[:1] == ["/usr/bin/git"] and "show" in command:
            ref = command[-1].split(":", 1)[0]
            body = head_body if ref == head else master_body if ref == "origin/master" else None
            return (0, body, "") if body is not None else (1, "", "bad object")
        if command[:1] == ["/usr/bin/git"] and "rev-parse" in command:
            return 0, head + "\n", ""
        if command[0] == sys.executable and "-c" in command:
            finished = subprocess.run(command, capture_output=True, text=True)
            return finished.returncode, finished.stdout, finished.stderr
        if command[0] == "/usr/bin/docker":
            return health_exit, "", ""
        return 0, "disabled", ""

    return host_run


def _recover(monkeypatch, recovery, host_run):
    monkeypatch.setitem(recovery.__globals__, "run", host_run)
    monkeypatch.setitem(recovery.__globals__, "compose", lambda *args, timeout=180: (0, "", ""))
    monkeypatch.setitem(recovery.__globals__, "runner_units", list)


@pytest.mark.parametrize("health_exit", [0, 1])
def test_recovery_exit_status_reports_bootstrap_failure(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    health_exit: int,
) -> None:
    recovery = runpy.run_path(str(CHECKOUT))["do_recover"]
    _recover(
        monkeypatch,
        recovery,
        _host_run([], head="a" * 40, head_body="", master_body="", health_exit=health_exit),
    )
    monkeypatch.setitem(recovery.__globals__, "install_operator_helper", lambda sha: False)

    with pytest.raises(SystemExit) as stopped:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert stopped.value.code == health_exit
    assert result["ok"] == (health_exit == 0)
    assert result["health_ok"] == (health_exit == 0)


def test_installed_recovery_entry_point_converges_to_the_verified_master_helper(
    monkeypatch, tmp_path, capsys
):
    target = _installed_helper(tmp_path)
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    version = module["HELPER_VERSION"]
    head = "a" * 40
    head_body = f"HELPER_VERSION = {version - 1}\n# release before the capability\n"
    master_body = f"HELPER_VERSION = {version}\n# master helper fix\n"
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head=head, head_body=head_body, master_body=master_body),
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_changed"] is True
    assert result["helper_fetch_error"] is None
    assert target.read_text() == master_body
    git_calls = [call for call in calls if call[0] == "/usr/bin/git"]
    fetch = next(i for i, call in enumerate(git_calls) if "fetch" in call)
    show = next(i for i, call in enumerate(git_calls) if "show" in call)
    assert fetch < show


def test_recovery_refuses_a_head_the_fetched_master_does_not_carry(
    monkeypatch, tmp_path, capsys
):
    target = _installed_helper(tmp_path)
    before = target.read_text()
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    body = f"HELPER_VERSION = {module['HELPER_VERSION']}\n# runner-controlled helper\n"
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="b" * 40, head_body=body, master_body=body, reachable=False),
    )

    with pytest.raises(SystemExit) as refused:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert refused.value.code == 3
    assert result["ok"] is False
    assert "not reachable from origin/master" in result["error"]
    assert target.read_text() == before
    assert not any("show" in call for call in calls)


def test_recovery_keeps_the_installed_helper_when_master_cannot_be_fetched(
    monkeypatch, tmp_path, capsys
):
    target = _installed_helper(tmp_path)
    before = target.read_text()
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, head_body="", master_body="", fetch_ok=False),
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_changed"] is False
    assert result["helper_fetch_error"] == "could not read from remote"
    assert target.read_text() == before
    assert not any("show" in call for call in calls)
