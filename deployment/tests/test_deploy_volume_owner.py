import runpy
from pathlib import Path


def _module():
    return runpy.run_path(str(Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"))


def test_deploy_chowns_the_data_volume_to_the_runtime_user(monkeypatch):
    restore = _module()["restore_volume_owner"]
    calls = []
    mountpoint = "/var/lib/docker/volumes/deployment_quest-data/_data\n"

    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        if command[:2] == ["/usr/bin/docker", "volume"]:
            return 0, mountpoint, ""
        return 0, "", ""

    monkeypatch.setitem(restore.__globals__, "run", host_run)
    restore()

    assert ["/bin/chown", "-R", "root:root", mountpoint.strip()] in calls


def test_deploy_skips_the_chown_when_the_volume_is_absent(monkeypatch):
    restore = _module()["restore_volume_owner"]
    calls = []

    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        return 1, "", "no such volume"

    monkeypatch.setitem(restore.__globals__, "run", host_run)
    restore()

    assert not any(call[0] == "/bin/chown" for call in calls)
