import os
import runpy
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


def test_deploy_installs_the_helper_from_the_checkout(monkeypatch, tmp_path):
    install = _module()["install_operator_helper"]
    source_dir = tmp_path / "deployment/gcp"
    source_dir.mkdir(parents=True)
    source = source_dir / "dq-ops.py"
    source.write_text("new helper\n")
    target = tmp_path / "installed" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("old helper\n")
    monkeypatch.setitem(install.__globals__, "APP_DIR", str(tmp_path))
    monkeypatch.setitem(install.__globals__, "__file__", str(target))

    install()

    assert target.read_text() == "new helper\n"
    assert os.stat(target).st_mode & 0o777 == 0o644
