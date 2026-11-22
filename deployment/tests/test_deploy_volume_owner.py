import os
import runpy
import subprocess
from pathlib import Path

import pytest


def _module():
    return runpy.run_path(str(Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"))


def _restore_with(monkeypatch, responses):
    restore = _module()["restore_volume_owner"]
    calls = []

    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        return responses(command)

    monkeypatch.setitem(restore.__globals__, "run", host_run)
    return restore, calls


def test_deploy_chowns_the_data_volume_to_the_runtime_user(monkeypatch):
    mountpoint = "/var/lib/docker/volumes/deployment_quest-data/_data\n"
    restore, calls = _restore_with(
        monkeypatch,
        lambda command: (0, mountpoint, "") if command[:2] == ["/usr/bin/docker", "volume"] else (0, "", ""),
    )

    restore()

    assert ["/bin/chown", "-R", "root:root", mountpoint.strip()] in calls


def test_deploy_skips_the_chown_when_the_volume_is_absent(monkeypatch):
    restore, calls = _restore_with(
        monkeypatch,
        lambda command: (1, "", "Error: no such volume: deployment_quest-data"),
    )

    restore()

    assert not any(call[0] == "/bin/chown" for call in calls)


def test_deploy_aborts_when_the_volume_cannot_be_inspected(monkeypatch):
    restore, _ = _restore_with(
        monkeypatch,
        lambda command: (1, "", "Cannot connect to the Docker daemon"),
    )

    with pytest.raises(SystemExit) as failure:
        restore()

    assert failure.value.code == 6


def test_deploy_aborts_when_ownership_cannot_be_repaired(monkeypatch):
    restore, _ = _restore_with(
        monkeypatch,
        lambda command: (0, "/var/lib/docker/volumes/deployment_quest-data/_data\n", "")
        if command[:2] == ["/usr/bin/docker", "volume"]
        else (1, "", "chown: Operation not permitted"),
    )

    with pytest.raises(SystemExit) as failure:
        restore()

    assert failure.value.code == 7


def _install_with(monkeypatch, tmp_path, content):
    install = _module()["install_operator_helper"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# old helper\n")
    calls = []

    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        if "show" in command:
            return 0, content, ""
        # The compile guard is part of what these tests are about, so the staged file is
        # compiled for real. Answering it with a canned success let a fixture that is not
        # Python install cleanly, which is exactly what the guard exists to refuse.
        finished = subprocess.run(command, capture_output=True, text=True)
        return finished.returncode, finished.stdout, finished.stderr

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))
    return install, target, calls


def test_deploy_installs_the_helper_from_the_deployed_commit(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "# new helper\n")

    install("a" * 40)

    assert target.read_text() == "# new helper\n"
    assert os.stat(target).st_mode & 0o777 == 0o644
    assert sorted(p.name for p in target.parent.iterdir()) == ["dq-ops.py"]


def test_deploy_reads_the_helper_from_the_deployed_commit(monkeypatch, tmp_path):
    install, _, calls = _install_with(monkeypatch, tmp_path, "# new helper\n")

    install("b" * 40)

    show = [call for call in calls if "show" in call]
    assert show, calls
    assert show[0][-1] == "b" * 40 + ":deployment/gcp/dq-ops.py"
    assert show[0][1:3] == ["-C", _module()["APP_DIR"]]


def test_deploy_keeps_the_helper_when_it_already_matches(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "# old helper\n")
    before = target.stat().st_mtime_ns

    install("a" * 40)

    assert target.stat().st_mtime_ns == before


def test_deploy_aborts_when_the_helper_cannot_be_read(monkeypatch, tmp_path):
    install = _module()["install_operator_helper"]
    target = tmp_path / "dq-ops.py"
    target.write_text("# old helper\n")

    monkeypatch.setitem(install.__globals__, "run", lambda command, cwd=None, timeout=180: (1, "", "bad object"))
    monkeypatch.setitem(install.__globals__, "__file__", str(target))

    with pytest.raises(SystemExit) as failure:
        install("a" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"


def test_deploy_aborts_before_replacing_an_uncompilable_helper(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "def broken(:\n")

    with pytest.raises(SystemExit) as failure:
        install("a" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"
    assert sorted(p.name for p in target.parent.iterdir()) == ["dq-ops.py"]
