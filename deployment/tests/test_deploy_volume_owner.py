import hashlib
import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest
import yaml


REPO = Path(__file__).resolve().parents[2]


def _module():
    return runpy.run_path(str(Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"))


def _public_route_reply(command):
    """Answer a probe the way both production names do.

    The route gate covers the quest and the lock vhost, so a fake that only understood
    the quest hostname raised on the lock probes and hid half the route list.
    """
    url = command[-1].rsplit("https://", 1)[-1]
    host, _, rest = url.partition("/")
    path = "/" + rest
    if (host, path) == ("lock.pixelthis.app", "/"):
        return 0, "200\ntext/html; charset=utf-8\nhttps://lock.pixelthis.app/lock/", ""
    kinds = {
        ("quest.pixelthis.app", "/api/bootstrap"): "application/json",
        ("quest.pixelthis.app", "/"): "text/html",
        ("lock.pixelthis.app", "/lock/"): "text/html",
        ("lock.pixelthis.app", "/api/countdown"): "application/json",
        ("lock.pixelthis.app", "/api/countdown.png"): "image/png",
    }
    kind = kinds.get((host, path), "application/vnd.android.package-archive")
    if (host, path) in kinds and kind != "image/png":
        kind += "; charset=utf-8"
    return 0, "200\n" + kind + "\nhttps://" + host + path, ""


def _helper_version():
    return _module()["HELPER_VERSION"]


def _restore_with(monkeypatch, responses):
    restore = _module()["restore_volume_owner"]
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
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


def _restore_repo_with(monkeypatch, tmp_path, responses):
    module = _module()
    restore = module["restore_repo_owner"]
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        return responses(command)

    monkeypatch.setitem(restore.__globals__, "run", host_run)
    monkeypatch.setitem(restore.__globals__, "APP_DIR", str(tmp_path))
    return restore, calls


def test_deploy_chowns_the_repo_to_the_runner_user(monkeypatch, tmp_path):
    restore, calls = _restore_repo_with(
        monkeypatch,
        tmp_path,
        lambda command: (0, "", ""),
    )

    restore()

    assert ["/bin/chown", "-R", "dq-runner:dq-runner", str(tmp_path)] in calls


def test_deploy_skips_repo_chown_when_app_dir_is_absent(monkeypatch, tmp_path):
    absent = tmp_path / "absent"
    restore, calls = _restore_repo_with(
        monkeypatch,
        absent,
        lambda command: (0, "", ""),
    )

    restore()

    assert not any(call[0] == "/bin/chown" for call in calls)


def test_deploy_aborts_when_repo_ownership_cannot_be_repaired(monkeypatch, tmp_path):
    restore, _ = _restore_repo_with(
        monkeypatch,
        tmp_path,
        lambda command: (1, "", "chown: Operation not permitted"),
    )

    with pytest.raises(SystemExit) as failure:
        restore()

    assert failure.value.code == 7


def _artifact_dirs_with(monkeypatch, tmp_path):
    module = _module()
    prepare = module["ensure_artifact_host_dirs"]
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        return 0, "", ""

    monkeypatch.setitem(prepare.__globals__, "run", host_run)
    monkeypatch.setitem(prepare.__globals__, "APP_DIR", str(repo))
    return prepare, repo, calls


def test_deploy_prepares_every_publisher_directory(monkeypatch, tmp_path):
    prepare, repo, calls = _artifact_dirs_with(monkeypatch, tmp_path)

    prepare()

    # Both are bind-mounted into a read-only container root, so a missing one stops `compose up`
    # outright; and Docker would create it root-owned, which locks the publisher out of the
    # directory it must write.
    for rel in ("server/public/apk", "server/public/ipa"):
        assert (repo / rel).is_dir(), rel
        assert ["/bin/chown", "dq-runner:dq-runner", str(repo / rel)] in calls


def test_deploy_refuses_a_symlinked_publisher_directory(monkeypatch, tmp_path):
    prepare, repo, calls = _artifact_dirs_with(monkeypatch, tmp_path)
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    public = repo / "server" / "public"
    public.mkdir(parents=True)
    link = public / "ipa"
    link.symlink_to(elsewhere)

    prepare()

    # A root chown through a symlink would hand dq-runner whatever it points at, and naming the
    # link itself is the same mistake - chown follows it. Both spellings are refused here, because
    # asserting on the target alone accepted a helper that chowned `repo/server/public/ipa`.
    chowned = [call[-1] for call in calls if call[0] == "/bin/chown"]
    assert str(public / "apk") in chowned
    assert str(link) not in chowned
    assert str(elsewhere) not in chowned
    assert link.is_symlink()
    assert list(elsewhere.iterdir()) == []


def test_every_api_bind_mount_is_carried_by_the_commit():
    # The API runs with a read-only root, so runc cannot create a bind mountpoint under /app: a
    # source the commit does not carry stopped `compose up` with EROFS on /app/public/ipa and
    # rolled the whole release back. Only committed entries reach the serve snapshot, so this
    # reads the commit - an untracked directory in the working tree would satisfy a tree check
    # while the deployed archive is still missing the mountpoint.
    compose = yaml.safe_load((REPO / "deployment" / "compose.yaml").read_text())
    prefix = "/opt/dq/app/repo/"
    mounts = [mount for mount in compose["services"]["api"]["volumes"]
              if isinstance(mount, str) and mount.startswith(prefix)]
    assert mounts

    committed = subprocess.run(
        ["git", "-C", str(REPO), "ls-tree", "-r", "--name-only", "HEAD"],
        capture_output=True, text=True, check=True).stdout.split()
    for mount in mounts:
        source, target = mount.split(":")[:2]
        # `/app` is a read-only bind of `server/` in the same service, so a mountpoint under /app
        # corresponds to `server/<path>` in the tree. The target is what runc has to create: a
        # target naming a directory the commit does not carry fails the deploy whatever the source
        # holds, so the check derives the tree path from the target and confirms the pair matches.
        # The target has to sit under /app for that derivation to mean anything - `/srv/public/ipa`
        # would otherwise resolve to the same tree path and pass without being the mount at all.
        assert target.startswith("/app/"), "compose bind target is outside the served tree: " + mount
        rel = "server/" + target[len("/app/"):]
        assert source == prefix + rel, "compose bind target does not match its source: " + mount
        assert [path for path in committed if path.startswith(rel + "/")], (
            "compose bind target carries no committed entry: " + target)


# The snapshot script the mocked trusted store carries next to dq-backup.sh. It must
# be valid ES module source: the installer syntax-checks the staged copy with node.
SNAPSHOT_BODY = "\n// snapshot\nconsole.log(\"snapshot\");\n"


def _install_with(monkeypatch, tmp_path, content, script="#!/bin/bash\necho backup\n",
                  snapshot=SNAPSHOT_BODY):
    install = _module()["install_operator_helper"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# old helper\n")
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        if "show" in command:
            if command[-1].endswith("dq-backup.sh"):
                return 0, script, ""
            if command[-1].endswith("sqlite_snapshot.mjs"):
                return 0, snapshot, ""
            return 0, content, ""
        if "cat-file" in command or "merge-base" in command:
            return 0, "", ""
        # The compile guard is part of what these tests are about, so the staged file is
        # compiled for real. Answering it with a canned success let a fixture that is not
        # Python install cleanly, which is exactly what the guard exists to refuse.
        finished = subprocess.run(command, capture_output=True, text=True)
        return finished.returncode, finished.stdout, finished.stderr

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))
    monkeypatch.setitem(install.__globals__, "BACKUP_SCRIPT", str(target.parent / "dq-backup.sh"))
    monkeypatch.setitem(install.__globals__, "SNAPSHOT_SCRIPT",
                        str(target.parent / "sqlite_snapshot.mjs"))
    return install, target, calls


def test_deploy_installs_the_helper_from_the_deployed_commit(monkeypatch, tmp_path):
    content = f"HELPER_VERSION = {_helper_version()}\n# new helper\n"
    install, target, _ = _install_with(monkeypatch, tmp_path, content)

    install("a" * 40, "f" * 40)

    assert target.read_text() == content
    assert os.stat(target).st_mode & 0o777 == 0o644
    assert sorted(p.name for p in target.parent.iterdir()) == [
        "dq-backup.sh", "dq-ops.py", "sqlite_snapshot.mjs"]


def test_deploy_reads_the_helper_from_the_deployed_commit(monkeypatch, tmp_path):
    install, _, calls = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\n# new helper\n"
    )

    install("b" * 40, "f" * 40)

    show = [call for call in calls if "show" in call]
    assert show, calls
    assert show[0][-1] == "b" * 40 + ":deployment/gcp/dq-ops.py"
    # Helper content is read from the trusted object store, never the checkout.
    assert show[0][1] == "--git-dir=" + _module()["TRUSTED_GIT_DIR"]


def test_deploy_keeps_the_helper_when_it_already_matches(monkeypatch, tmp_path):
    content = f"HELPER_VERSION = {_helper_version()}\n# old helper\n"
    install, target, _ = _install_with(monkeypatch, tmp_path, content)
    target.write_text(content)
    script = target.parent / "dq-backup.sh"
    script.write_text("#!/bin/bash\necho backup\n")
    snapshot = target.parent / "sqlite_snapshot.mjs"
    snapshot.write_text(SNAPSHOT_BODY)
    before = target.stat().st_mtime_ns
    script_before = script.stat().st_mtime_ns
    snapshot_before = snapshot.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.stat().st_mtime_ns == before
    assert script.stat().st_mtime_ns == script_before
    assert snapshot.stat().st_mtime_ns == snapshot_before


def test_deploy_installs_the_backup_script_from_the_deployed_commit(monkeypatch, tmp_path):
    # A release that only changed dq-backup.sh used to leave the host running the old
    # copy, because the installer refreshed dq-ops.py alone.
    script = "#!/bin/bash\n# new backup\n"
    install, target, _ = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\n# new helper\n", script)

    install("a" * 40, "f" * 40)

    backup = target.parent / "dq-backup.sh"
    assert backup.read_text() == script
    assert os.stat(backup).st_mode & 0o777 == 0o755


def test_deploy_installs_a_changed_backup_script_when_the_helper_matches(monkeypatch, tmp_path):
    content = f"HELPER_VERSION = {_helper_version()}\n# helper\n"
    install, target, _ = _install_with(monkeypatch, tmp_path, content, "#!/bin/bash\n# new\n")
    target.write_text(content)
    backup = target.parent / "dq-backup.sh"
    backup.write_text("#!/bin/bash\n# old\n")
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is True
    assert backup.read_text() == "#!/bin/bash\n# new\n"
    assert target.stat().st_mtime_ns == before


def test_deploy_aborts_before_replacing_an_invalid_backup_script(monkeypatch, tmp_path):
    # Both files are staged and validated before either replace, so a bad script cannot
    # leave the host with a new helper and an old script (or a half bundle).
    install, target, _ = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\n# new helper\n",
        "#!/bin/bash\nif then\n")

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"
    assert not (target.parent / "dq-backup.sh").exists()
    assert sorted(p.name for p in target.parent.iterdir()) == ["dq-ops.py"]


def test_deploy_aborts_when_the_backup_script_is_missing(monkeypatch, tmp_path):
    install = _module()["install_operator_helper"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# old helper\n")

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        if "cat-file" in command or "merge-base" in command:
            return 0, "", ""
        if "show" in command and command[-1].endswith("dq-backup.sh"):
            return 1, "", "bad object"
        return 0, f"HELPER_VERSION = {_helper_version()}\n", ""

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))
    monkeypatch.setitem(install.__globals__, "BACKUP_SCRIPT", str(target.parent / "dq-backup.sh"))

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"


def test_deploy_installs_the_snapshot_script_with_the_backup_script(monkeypatch, tmp_path):
    # dq-backup.sh runs sqlite_snapshot.mjs from beside itself, so the installer must
    # land the pair together: a host with the backup script and no snapshot script has
    # a backup that fails immediately on its first checkpoint.
    install, target, _ = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\n# new helper\n")

    install("a" * 40, "f" * 40)

    staged = target.parent / "sqlite_snapshot.mjs"
    assert staged.read_text() == SNAPSHOT_BODY
    assert os.stat(staged).st_mode & 0o777 == 0o644
    assert sorted(p.name for p in target.parent.iterdir()) == [
        "dq-backup.sh", "dq-ops.py", "sqlite_snapshot.mjs"]


def test_deploy_aborts_before_replacing_an_invalid_snapshot_script(monkeypatch, tmp_path):
    # A bad snapshot script aborts the whole bundle for the same reason a bad backup
    # script does: every file is staged and validated before any replace.
    install, target, _ = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\n# new helper\n",
        snapshot="if then\n")

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"
    assert not (target.parent / "sqlite_snapshot.mjs").exists()
    assert not (target.parent / "dq-backup.sh").exists()


def test_deploy_aborts_when_the_snapshot_script_is_missing(monkeypatch, tmp_path):
    # A commit that carries the backup script but not the snapshot script is a broken
    # pair: the install is refused rather than leaving the half pair on the host.
    install = _module()["install_operator_helper"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# old helper\n")

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        if "cat-file" in command or "merge-base" in command:
            return 0, "", ""
        if "show" in command and command[-1].endswith("sqlite_snapshot.mjs"):
            return 1, "", "bad object"
        if "show" in command and command[-1].endswith("dq-backup.sh"):
            return 0, "#!/bin/bash\necho backup\n", ""
        return 0, f"HELPER_VERSION = {_helper_version()}\n", ""

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))
    monkeypatch.setitem(install.__globals__, "BACKUP_SCRIPT", str(target.parent / "dq-backup.sh"))
    monkeypatch.setitem(install.__globals__, "SNAPSHOT_SCRIPT", str(target.parent / "sqlite_snapshot.mjs"))

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"
    assert not (target.parent / "sqlite_snapshot.mjs").exists()
    assert not (target.parent / "dq-backup.sh").exists()


def test_deploy_keeps_a_newer_helper_than_the_target_declares(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "# helper without a version\n")
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def test_deploy_keeps_a_helper_that_predates_rejection_markers(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "HELPER_VERSION = 1\n# older helper\n")
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def test_deploy_keeps_a_helper_from_before_the_ownership_repair(monkeypatch, tmp_path):
    # The last release without repair_permissions declared version 2. A rollback to it
    # must keep the installed helper, or recovery runs without the ownership repair.
    install, target, _ = _install_with(
        monkeypatch,
        tmp_path,
        "HELPER_VERSION = 2\n# helper before the ownership repair\n",
    )
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def test_deploy_keeps_a_helper_from_before_the_sideload_routes(monkeypatch, tmp_path):
    # The release that predates the sideload probes declared version 3. A rollback to it must
    # not lower the copy, or every later `ensure_serving` on that host goes back to the shorter
    # route list and /ios can answer 404 again without any gate noticing.
    install, target, _ = _install_with(
        monkeypatch,
        tmp_path,
        "HELPER_VERSION = 3\n# helper before the sideload routes\n",
    )
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def test_deploy_aborts_when_the_helper_cannot_be_read(monkeypatch, tmp_path):
    install = _module()["install_operator_helper"]
    target = tmp_path / "dq-ops.py"
    target.write_text("# old helper\n")

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        if "cat-file" in command or "merge-base" in command:
            return 0, "", ""
        return 1, "", "bad object"

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"


def test_deploy_aborts_before_replacing_an_uncompilable_helper(monkeypatch, tmp_path):
    install, target, _ = _install_with(
        monkeypatch, tmp_path, f"HELPER_VERSION = {_helper_version()}\ndef broken(:\n"
    )

    with pytest.raises(SystemExit) as failure:
        install("a" * 40, "f" * 40)

    assert failure.value.code == 10
    assert target.read_text() == "# old helper\n"
    assert sorted(p.name for p in target.parent.iterdir()) == ["dq-ops.py"]


def _install_from(monkeypatch, tmp_path, contents):
    """Install with one helper body per git ref; a missing ref answers a failed show."""
    install = _module()["install_operator_helper"]
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# old helper\n")
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        if "show" in command:
            ref = command[-1].split(":", 1)[0]
            body = contents.get(ref)
            if body is None:
                return 1, "", "bad object"
            if command[-1].endswith("dq-backup.sh"):
                return 0, "#!/bin/bash\necho backup\n", ""
            if command[-1].endswith("sqlite_snapshot.mjs"):
                return 0, SNAPSHOT_BODY, ""
            return 0, body, ""
        if "cat-file" in command or "merge-base" in command:
            return 0, "", ""
        finished = subprocess.run(command, capture_output=True, text=True)
        return finished.returncode, finished.stdout, finished.stderr

    monkeypatch.setitem(install.__globals__, "run", host_run)
    monkeypatch.setitem(install.__globals__, "__file__", str(target))
    monkeypatch.setitem(install.__globals__, "BACKUP_SCRIPT", str(target.parent / "dq-backup.sh"))
    monkeypatch.setitem(install.__globals__, "SNAPSHOT_SCRIPT",
                        str(target.parent / "sqlite_snapshot.mjs"))
    return install, target, calls


@pytest.mark.parametrize("installed", ["# old helper\n", None])
def test_deploy_installs_the_required_helper_when_the_release_predates_it(
    monkeypatch, tmp_path, installed
):
    # A deploy of a release older than the capability the host requires must still
    # leave the host on HELPER_VERSION: the newest master helper is installed instead.
    version = _helper_version()
    master = f"HELPER_VERSION = {version}\n# master helper\n"
    install, target, _ = _install_from(monkeypatch, tmp_path, {
        "a" * 40: f"HELPER_VERSION = {version - 1}\n# release before the capability\n",
        "f" * 40: master,
    })
    if installed is None:
        target.unlink()
    else:
        target.write_text(installed)

    install("a" * 40, "f" * 40)

    assert target.read_text() == master


def test_deploy_keeps_an_installed_helper_at_the_required_version(monkeypatch, tmp_path):
    version = _helper_version()
    master = f"HELPER_VERSION = {version}\n# master helper\n"
    install, target, _ = _install_from(monkeypatch, tmp_path, {
        "a" * 40: f"HELPER_VERSION = {version - 1}\n# release before the capability\n",
        "f" * 40: master,
    })
    target.write_text(master)
    (target.parent / "dq-backup.sh").write_text("#!/bin/bash\necho backup\n")
    (target.parent / "sqlite_snapshot.mjs").write_text(SNAPSHOT_BODY)
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == master
    assert target.stat().st_mtime_ns == before


def test_deploy_refuses_a_helper_below_the_required_version(monkeypatch, tmp_path):
    version = _helper_version()
    install, target, _ = _install_from(monkeypatch, tmp_path, {
        "a" * 40: f"HELPER_VERSION = {version - 1}\n# old release\n",
        "f" * 40: f"HELPER_VERSION = {version - 1}\n# old master\n",
    })
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def _patched(monkeypatch, tmp_path, fail_restart=False, fail_wait=False):
    module = _module()
    module_globals = module["main"].__globals__
    deployed = {"sha": "c" * 40}
    calls = []
    trusted_git_dir = tmp_path / "trusted.git"
    trusted_git_dir.mkdir()
    serve_dir = tmp_path / "serve"

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        if fail_restart and "restart" in command:
            return 1, "", "Error: api did not restart"
        if fail_wait and "--wait-timeout" in command:
            return 1, "", "dependency failed to start: container deployment-api-1 is unhealthy"
        if command[0] == "/usr/bin/git" and command[1].startswith("--git-dir=") and "-C" not in command:
            # The trusted object store: fetch, ref reads, and verification all
            # answer as the canonical remote would.
            if "rev-parse" in command:
                return 0, "f" * 40 + "\n", ""
            if "ls-tree" in command:
                # The capability read lists the served tree; this commit carries the
                # countdown, so the lock routes belong to the gate.
                return 0, "server/countdown.mjs\n", ""
            return 0, "", ""
        if "reset" in command and "--hard" in command:
            deployed["sha"] = command[-1]
            return 0, "", ""
        if command[0] == "/bin/tar":
            # Stand in for the archive extraction: the snapshot only needs the
            # Compose file for the mocked docker calls to find it plausible.
            compose_file = Path(command[-1]) / "deployment" / "compose.yaml"
            compose_file.parent.mkdir(parents=True, exist_ok=True)
            compose_file.write_text("services: {}\n")
            return 0, "", ""
        if command[1:2] == ["-C"]:
            return 0, deployed["sha"] + "\n", ""
        if command[0] == "/bin/bash" and "curl" in command[-1]:
            return _public_route_reply(command)
        return 0, "", ""

    monkeypatch.setitem(module_globals, "run", host_run)
    monkeypatch.setitem(module_globals, "restore_volume_owner", lambda: None)
    monkeypatch.setitem(module_globals, "install_operator_helper", lambda deployed_sha, tip, fatal=True: None)
    monkeypatch.setitem(module_globals, "BACKUP_SCRIPT", "/bin/true")
    monkeypatch.setitem(module_globals, "STATE_DIR", str(tmp_path / "state"))
    monkeypatch.setitem(module_globals, "TRUSTED_GIT_DIR", str(trusted_git_dir))
    monkeypatch.setitem(module_globals, "SERVE_DIR", str(serve_dir))
    # sync_apk_directory derives both APK layouts from APP_DIR, so the production default
    # made these tests stat the host's real /opt/dq checkout: absent on a workstation, but
    # present and unreadable to the runner's build user, where it raised PermissionError
    # before the deploy path under test was reached.
    monkeypatch.setitem(module_globals, "APP_DIR", str(tmp_path / "app"))
    return module, deployed["sha"], calls


def _compose_calls(calls, verb):
    return [i for i, call in enumerate(calls)
            if call[:2] == ["/usr/bin/docker", "compose"] and verb in call]


def _stamp(tmp_path):
    return json.loads((tmp_path / "state" / "deployed.json").read_text())


def test_deploy_restarts_the_api_between_compose_up_and_the_stamp(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0
    restarts = _compose_calls(calls, "restart")
    assert len(restarts) == 1, calls
    assert calls[restarts[0]][-1] == "api"
    ups = _compose_calls(calls, "up")
    assert ups and ups[0] < restarts[0] < ups[-1]
    assert _stamp(tmp_path)["sha"] == sha


def test_deploy_aborts_without_stamping_when_the_api_cannot_restart(monkeypatch, tmp_path):
    module, sha, _ = _patched(monkeypatch, tmp_path, fail_restart=True)

    with pytest.raises(SystemExit) as failure:
        module["do_deploy"](sha)

    assert failure.value.code == 7
    assert not (tmp_path / "state" / "deployed.json").exists()


def test_deploy_does_not_stamp_a_release_that_fails_the_health_gate(monkeypatch, tmp_path):
    module, sha, _ = _patched(monkeypatch, tmp_path, fail_wait=True)

    with pytest.raises(SystemExit) as failure:
        module["do_deploy"](sha)

    assert failure.value.code == 5
    assert not (tmp_path / "state" / "deployed.json").exists()


def test_deploy_recreates_caddy_so_a_replaced_caddyfile_is_remounted(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0
    recreates = [i for i, call in enumerate(calls) if "--force-recreate" in call]
    assert len(recreates) == 1, calls
    assert calls[recreates[0]][-1] == "caddy"
    waits = [i for i, call in enumerate(calls) if "--wait-timeout" in call]
    assert recreates[0] < waits[-1]


def _recorded_history(tmp_path, previous, *, served="c" * 40):
    """Write the state a host carries after a release that served.

    The stamp names the release that served and the checkout sits on it: that is the
    pair rollback chooses from, so the fixture carries both rather than a stamp that
    disagrees with the tree.
    """
    state = tmp_path / "state"
    state.mkdir(parents=True, exist_ok=True)
    (state / "deployed.json").write_text(json.dumps({"sha": served, "at": "2026-11-22T00:00:00Z"}))
    (state / "deploy_history.json").write_text(json.dumps([{"sha": previous, "at": None}]))
    return previous


def test_rollback_restarts_the_api_after_moving_the_checkout_back(monkeypatch, tmp_path):
    module, _, calls = _patched(monkeypatch, tmp_path)
    previous = _recorded_history(tmp_path, "d" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    restarts = _compose_calls(calls, "restart")
    assert len(restarts) == 1, calls
    assert calls[restarts[0]][-1] == "api"
    assert _stamp(tmp_path)["sha"] == previous


def test_rollback_aborts_without_stamping_when_the_api_cannot_restart(monkeypatch, tmp_path):
    module, _, _ = _patched(monkeypatch, tmp_path, fail_restart=True)
    _recorded_history(tmp_path, "e" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 7
    assert json.loads((tmp_path / "state" / "deployed.json").read_text())["sha"] == "c" * 40


def test_rollback_returns_to_the_release_a_failed_deploy_left_behind(monkeypatch, tmp_path):
    module, _, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "a" * 40, served="b" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    resets = [call for call in calls if "reset" in call and "--hard" in call]
    assert resets and resets[-1][-1] == "b" * 40
    assert _stamp(tmp_path)["sha"] == "b" * 40


def test_rollback_works_from_the_stamp_when_no_history_was_recorded(monkeypatch, tmp_path):
    module, _, calls = _patched(monkeypatch, tmp_path)
    state = tmp_path / "state"
    state.mkdir(parents=True)
    (state / "deployed.json").write_text(json.dumps({"sha": "b" * 40, "at": None}))
    (state / "deploy_history.json").write_text("[]")
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    resets = [call for call in calls if "reset" in call and "--hard" in call]
    assert resets and resets[-1][-1] == "b" * 40
    assert _stamp(tmp_path)["sha"] == "b" * 40


def test_ensure_serving_skips_a_release_that_already_serves(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40, served=sha)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving", sha])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert _compose_calls(calls, "restart") == []
    assert not any("--force-recreate" in call for call in calls), calls


def test_ensure_serving_reloads_a_checkout_the_stamp_does_not_cover(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40, served="e" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving", sha])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    restarts = _compose_calls(calls, "restart")
    assert len(restarts) == 1, calls
    assert calls[restarts[0]][-1] == "api"
    assert any("--force-recreate" in call for call in calls), calls
    assert _stamp(tmp_path)["sha"] == sha


def test_ensure_serving_reads_the_checkout_when_no_sha_is_named(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40, served="e" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert _compose_calls(calls, "restart")
    assert _stamp(tmp_path)["sha"] == sha


def test_ensure_serving_refuses_a_checkout_that_moved(monkeypatch, tmp_path):
    module, sha, calls = _patched(monkeypatch, tmp_path)
    monkeypatch.setitem(module["main"].__globals__, "current_sha", lambda: "b" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving", sha])

    with pytest.raises(SystemExit) as failure:
        module["main"]()

    assert failure.value.code == 4
    assert calls == []


class _Clock:
    def __init__(self, now=100.0):
        self.now = now

    def time(self):
        return self.now

    def sleep(self, seconds):
        self.now += seconds


def test_public_probe_retries_until_the_route_answers(monkeypatch):
    probe = _module()["public_probe"]
    clock = _Clock()
    calls = []

    def fake_sh(command, cwd=None, timeout=180):
        calls.append(command)
        return (0 if len(calls) > 1 else 7), "200\napplication/json; charset=utf-8\nhttps://quest.pixelthis.app/api/bootstrap", "connection refused"

    monkeypatch.setitem(probe.__globals__, "sh", fake_sh)
    monkeypatch.setitem(probe.__globals__, "time", clock)

    ok, detail, evidence = probe("quest.pixelthis.app", "/api/bootstrap", ("application/json",), None, clock.time() + 30)
    assert evidence == {"status": 200, "content_type": "application/json; charset=utf-8", "url": "https://quest.pixelthis.app/api/bootstrap"}

    assert ok is True and detail == ""
    assert len(calls) == 2
    assert "https://quest.pixelthis.app/api/bootstrap" in calls[0]
    assert "-o /dev/null" in calls[0]
    assert "-fsSL" in calls[0]


def test_public_probe_reports_the_last_error_at_the_deadline(monkeypatch):
    probe = _module()["public_probe"]
    clock = _Clock()

    monkeypatch.setitem(probe.__globals__, "sh", lambda command, cwd=None, timeout=180: (7, "", "route broken"))
    monkeypatch.setitem(probe.__globals__, "time", clock)

    ok, detail, _ = probe("quest.pixelthis.app", "/", ("text/html",), None, clock.time() + 5)

    assert ok is False
    assert detail == "route broken"
    assert clock.now >= 105


def test_public_probe_rejects_a_wrong_content_type(monkeypatch):
    probe = _module()["public_probe"]
    clock = _Clock()

    monkeypatch.setitem(probe.__globals__, "sh", lambda command, cwd=None, timeout=180: (0, "200\ntext/html; charset=utf-8\nhttps://quest.pixelthis.app/apk/diploma-quest-latest.apk", ""))
    monkeypatch.setitem(probe.__globals__, "time", clock)

    ok, detail, _ = probe("quest.pixelthis.app", "/apk/diploma-quest-latest.apk",
          ("application/vnd.android.package-archive",), None, clock.time() + 3)

    assert ok is False
    assert "text/html" in detail


def test_public_probe_rejects_a_redirect_off_origin(monkeypatch):
    probe = _module()["public_probe"]
    clock = _Clock()

    monkeypatch.setitem(probe.__globals__, "sh", lambda command, cwd=None, timeout=180: (0, "200\napplication/json\nhttps://elsewhere.example/api/bootstrap", ""))
    monkeypatch.setitem(probe.__globals__, "time", clock)

    ok, detail, _ = probe("quest.pixelthis.app", "/api/bootstrap", ("application/json",), None, clock.time() + 3)

    assert ok is False
    assert "elsewhere.example" in detail


def test_public_probe_rejects_a_same_origin_redirect_to_another_path(monkeypatch):
    probe = _module()["public_probe"]
    clock = _Clock()

    monkeypatch.setitem(probe.__globals__, "sh", lambda command, cwd=None, timeout=180: (0, "200\ntext/html; charset=utf-8\nhttps://quest.pixelthis.app/landing.html", ""))
    monkeypatch.setitem(probe.__globals__, "time", clock)

    ok, detail, _ = probe("quest.pixelthis.app", "/", ("text/html",), None, clock.time() + 3)

    assert ok is False
    assert "/landing.html" in detail


def test_deploy_reports_the_validated_public_routes(monkeypatch, tmp_path, capsys):
    module, sha, _ = _patched(monkeypatch, tmp_path)
    mount = "/var/lib/docker/volumes/deployment_quest-data/_data"
    monkeypatch.setitem(module["main"].__globals__, "restore_volume_owner", lambda: mount)

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0
    payload = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert payload["volume_mount"] == mount
    assert payload["volume_owner"] == "root:root"
    assert payload["public_routes"]["https://quest.pixelthis.app/api/bootstrap"]["status"] == 200
    assert payload["public_routes"]["https://quest.pixelthis.app/"]["content_type"].startswith("text/html")
    assert payload["public_routes"]["https://quest.pixelthis.app/apk/diploma-quest-latest.apk"]["content_type"].startswith("application/vnd.android.package-archive")
    # The lock hostname is a Cloudflare Workers custom domain, not this VM's vhost, so it
    # is not part of a deploy's evidence; dq-public-health probes it unpinned.
    assert not [route for route in payload["public_routes"] if "lock.pixelthis.app" in route]


def test_deploy_restarts_itself_when_the_installed_helper_changed(monkeypatch, tmp_path):
    module, sha, _ = _patched(monkeypatch, tmp_path)
    monkeypatch.delenv("DQ_OPS_HELPER_REEXEC", raising=False)
    monkeypatch.setitem(module["main"].__globals__, "install_operator_helper", lambda deployed_sha, tip, fatal=True: True)
    seen = {}

    def fake_execv(executable, argv):
        seen["argv"] = argv
        raise SystemExit(0)

    monkeypatch.setattr(os, "execv", fake_execv)

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0
    assert seen["argv"][1:] == [os.path.realpath(module["main"].__globals__["__file__"]), "deploy", sha]
    assert os.environ.get("DQ_OPS_HELPER_REEXEC") == "1"


def test_deploy_does_not_restart_itself_when_the_helper_matches(monkeypatch, tmp_path):
    module, sha, _ = _patched(monkeypatch, tmp_path)
    monkeypatch.delenv("DQ_OPS_HELPER_REEXEC", raising=False)
    monkeypatch.setitem(module["main"].__globals__, "install_operator_helper", lambda deployed_sha, tip, fatal=True: False)
    monkeypatch.setattr(os, "execv", lambda *args: pytest.fail("deploy restarted with an unchanged helper"))

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0


def test_deploy_does_not_restart_itself_twice(monkeypatch, tmp_path):
    module, sha, _ = _patched(monkeypatch, tmp_path)
    monkeypatch.setenv("DQ_OPS_HELPER_REEXEC", "1")
    monkeypatch.setitem(module["main"].__globals__, "install_operator_helper", lambda deployed_sha, tip, fatal=True: True)
    monkeypatch.setattr(os, "execv", lambda *args: pytest.fail("deploy restarted twice"))

    with pytest.raises(SystemExit) as finished:
        module["do_deploy"](sha)

    assert finished.value.code == 0


def test_ensure_serving_checks_the_routes_when_the_stamp_matches(monkeypatch, tmp_path, capsys):
    module, sha, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40, served=sha)
    monkeypatch.setitem(
        module["main"].__globals__,
        "volume_state",
        lambda: ("/var/lib/docker/volumes/deployment_quest-data/_data", "root:root"),
    )
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving", sha])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    payload = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert payload["reloaded"] is False
    assert payload["volume_owner"] == "root:root"
    assert payload["public_routes"]["https://quest.pixelthis.app/api/bootstrap"]["status"] == 200
    assert any(call[0] == "/bin/bash" and "curl" in call[-1] for call in calls)


def test_rollback_does_not_switch_to_the_older_helper(monkeypatch, tmp_path):
    module, _, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40)
    installed = []
    monkeypatch.setitem(
        module["main"].__globals__,
        "install_operator_helper",
        lambda deployed_sha, tip, fatal=True: installed.append(deployed_sha) or True,
    )
    monkeypatch.setattr(os, "execv", lambda *args: pytest.fail("rollback switched helpers"))
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert installed == ["d" * 40]
    assert _compose_calls(calls, "restart")


def test_rollback_installs_the_helper_from_the_restored_release(monkeypatch, tmp_path):
    module = _module()
    globals_ = module["main"].__globals__
    target = tmp_path / "bin" / "dq-ops.py"
    target.parent.mkdir()
    version = _helper_version()
    target.write_text(f"HELPER_VERSION = {version}\n# current helper\n")
    restored_sha = "c" * 40
    retained_sha = "d" * 40
    # Each revision answers with its own helper body, so a rollback that read the
    # retained release instead of the restored one would install different bytes.
    helpers = {
        restored_sha: f"HELPER_VERSION = {version}\n# restored helper\n",
        retained_sha: f"HELPER_VERSION = {version}\n# retained helper\n",
    }
    deployed = {"sha": retained_sha}
    helper_revisions = []
    trusted_git_dir = tmp_path / "trusted.git"
    trusted_git_dir.mkdir()

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        trusted = (command[0] == "/usr/bin/git" and command[1].startswith("--git-dir=")
                   and "-C" not in command)
        if trusted and "rev-parse" in command:
            return 0, restored_sha + "\n", ""
        if trusted and "show" in command:
            revision, path = command[-1].split(":", 1)
            if path == "deployment/gcp/dq-backup.sh":
                return 0, "#!/bin/bash\necho backup\n", ""
            if path == "deployment/gcp/sqlite_snapshot.mjs":
                return 0, SNAPSHOT_BODY, ""
            assert path == "deployment/gcp/dq-ops.py", command
            helper_revisions.append(revision)
            body = helpers.get(revision)
            assert body is not None, f"helper read from unexpected revision {revision}"
            return 0, body, ""
        if trusted:
            return 0, "", ""
        if "reset" in command and "--hard" in command:
            deployed["sha"] = command[-1]
            return 0, "", ""
        if command[0] == "/bin/tar":
            compose_file = Path(command[-1]) / "deployment" / "compose.yaml"
            compose_file.parent.mkdir(parents=True, exist_ok=True)
            compose_file.write_text("services: {}\n")
            return 0, "", ""
        if command[0] == "/bin/bash" and "curl" in command[-1]:
            return _public_route_reply(command)
        if command[0] == sys.executable and "-c" in command:
            done = subprocess.run(command, capture_output=True, text=True)
            return done.returncode, done.stdout, done.stderr
        if command[1:2] == ["-C"] and "rev-parse" in command:
            return 0, deployed["sha"] + "\n", ""
        return 0, "", ""

    monkeypatch.setitem(globals_, "run", host_run)
    monkeypatch.setitem(globals_, "__file__", str(target))
    monkeypatch.setitem(globals_, "restore_volume_owner", lambda: None)
    monkeypatch.setitem(globals_, "BACKUP_SCRIPT", str(tmp_path / "bin" / "dq-backup.sh"))
    monkeypatch.setitem(globals_, "SNAPSHOT_SCRIPT", str(tmp_path / "bin" / "sqlite_snapshot.mjs"))
    monkeypatch.setitem(globals_, "STATE_DIR", str(tmp_path / "state"))
    monkeypatch.setitem(globals_, "TRUSTED_GIT_DIR", str(trusted_git_dir))
    monkeypatch.setitem(globals_, "SERVE_DIR", str(tmp_path / "serve"))
    monkeypatch.setitem(globals_, "APP_DIR", str(tmp_path / "app"))
    monkeypatch.setattr(os, "execv", lambda *args: pytest.fail("rollback switched helpers"))
    _recorded_history(tmp_path, retained_sha)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert helper_revisions == [restored_sha]
    assert target.read_text() == helpers[restored_sha]
    assert target.read_text() != helpers[retained_sha]


def test_a_deploy_after_a_rollback_keeps_the_retained_helper(monkeypatch, tmp_path):
    install, target, _ = _install_with(monkeypatch, tmp_path, "# helper without a version\n")
    before = target.stat().st_mtime_ns

    assert install("a" * 40, "f" * 40) is False
    assert install("b" * 40, "f" * 40) is False
    assert target.read_text() == "# old helper\n"
    assert target.stat().st_mtime_ns == before


def test_reject_forgets_a_failed_release_and_returns_to_the_previous(monkeypatch, tmp_path):
    module, _, _ = _patched(monkeypatch, tmp_path)
    state = tmp_path / "state"
    state.mkdir()
    rejected = "c" * 40
    previous = "d" * 40
    (state / "deployed.json").write_text(json.dumps({"sha": rejected, "at": None}))
    (state / "deploy_history.json").write_text(json.dumps([{"sha": previous, "at": None}]))
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "reject", rejected])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert _stamp(tmp_path)["sha"] == previous
    history = json.loads((state / "deploy_history.json").read_text())
    assert history == []


def test_reject_skips_the_backup_when_the_api_is_down(monkeypatch, tmp_path):
    module, _, calls = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "reject", "c" * 40])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert ["/bin/true"] not in calls


def test_restore_does_not_record_the_replaced_release(monkeypatch, tmp_path):
    module, _, _ = _patched(monkeypatch, tmp_path)
    state = tmp_path / "state"
    state.mkdir()
    served = "c" * 40
    target = "d" * 40
    (state / "deployed.json").write_text(json.dumps({"sha": served, "at": None}))
    (state / "deploy_history.json").write_text(json.dumps([{"sha": target, "at": None}]))
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "restore", target])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert _stamp(tmp_path)["sha"] == target
    history = json.loads((state / "deploy_history.json").read_text())
    assert all(entry["sha"] not in (target, served) for entry in history)


def test_rollback_skips_a_rejected_stamp(monkeypatch, tmp_path):
    module, _, _ = _patched(monkeypatch, tmp_path)
    state = tmp_path / "state"
    state.mkdir()
    rejected = "e" * 40
    previous = "d" * 40
    (state / "deployed.json").write_text(json.dumps({"sha": rejected, "at": None}))
    (state / "deploy_history.json").write_text(json.dumps([{"sha": previous, "at": None}]))
    (state / "rejected.json").write_text(json.dumps({"sha": rejected}))
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "rollback"])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    assert _stamp(tmp_path)["sha"] == previous


def test_ensure_serving_reports_evidence_after_a_reload(monkeypatch, tmp_path, capsys):
    module, sha, _ = _patched(monkeypatch, tmp_path)
    _recorded_history(tmp_path, "d" * 40, served="e" * 40)
    monkeypatch.setitem(module["main"].__globals__, "volume_state", lambda: ("/mnt/quest-data", "root:root"))
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "ensure_serving", sha])

    with pytest.raises(SystemExit) as finished:
        module["main"]()

    assert finished.value.code == 0
    payload = json.loads(capsys.readouterr().out.strip().splitlines()[-1])
    assert payload["reloaded"] is True
    assert payload["volume_mount"] == "/mnt/quest-data"
    assert payload["volume_owner"] == "root:root"
    assert payload["public_routes"]["https://quest.pixelthis.app/"]["status"] == 200


def test_sync_apk_directory_copies_artifacts_between_layouts(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"apk-content")
    (legacy_apk / "release.json").write_text('{"versionCode": 13}')

    module["sync_apk_directory"]()

    assert (server_apk / "diploma-quest-latest.apk").read_bytes() == b"apk-content"
    assert (server_apk / "release.json").read_text() == '{"versionCode": 13}'


def test_sync_apk_directory_copies_from_server_to_legacy_on_rollback(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"old-legacy")
    (legacy_apk / "release.json").write_text('{"versionCode": 13}')
    (server_apk / "diploma-quest-latest.apk").write_bytes(b"server-apk")
    (server_apk / "release.json").write_text('{"versionCode": 14}')
    # The flat publication is newer; pin the timestamps instead of relying on the
    # write order, which a coarse clock can collapse into a single tick.
    for path in (legacy_apk / "diploma-quest-latest.apk", legacy_apk / "release.json"):
        os.utime(path, (100.0, 100.0))
    for path in (server_apk / "diploma-quest-latest.apk", server_apk / "release.json"):
        os.utime(path, (200.0, 200.0))

    module["sync_apk_directory"]()

    assert (legacy_apk / "diploma-quest-latest.apk").read_bytes() == b"server-apk"
    assert (legacy_apk / "release.json").read_text() == '{"versionCode": 14}'


def test_sync_apk_directory_handles_missing_directories(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    # Should not raise any error when directories are absent
    module["sync_apk_directory"]()


def test_sync_apk_directory_cleans_up_and_fails_on_copy_error(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)
    (tmp_path / "server" / "package.json").write_text("{}")

    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"apk-content")

    def broken_copy(src, dst, **kwargs):
        Path(dst).write_bytes(b"partial")
        raise OSError("disk full")

    monkeypatch.setattr(module["sync_apk_directory"].__globals__["shutil"], "copyfile", broken_copy)

    with pytest.raises(SystemExit) as failure:
        module["sync_apk_directory"]()

    assert failure.value.code == 7
    assert not (server_apk / "diploma-quest-latest.apk").exists()
    assert list(server_apk.glob(".sync-*")) == []


def test_sync_apk_directory_removes_artifacts_pruned_by_publication(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    (server_apk / "diploma-quest-latest.apk").write_bytes(b"new")
    (server_apk / "diploma-quest-signed-new.apk").write_bytes(b"new")
    (legacy_apk / "diploma-quest-signed-old.apk").write_bytes(b"old")

    module["sync_apk_directory"]()

    assert not (legacy_apk / "diploma-quest-signed-old.apk").exists()
    assert (legacy_apk / "diploma-quest-signed-new.apk").read_bytes() == b"new"


def test_sync_apk_directory_never_copies_symlinks(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    secret = tmp_path / "secret.txt"
    secret.write_text("host secret")
    (server_apk / "diploma-quest-latest.apk").write_bytes(b"new")
    (server_apk / "evil.apk").symlink_to(secret)

    module["sync_apk_directory"]()

    assert not (legacy_apk / "evil.apk").exists()
    assert (legacy_apk / "diploma-quest-latest.apk").read_bytes() == b"new"


def test_sync_apk_directory_preserves_publication_times(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    (server_apk / "diploma-quest-latest.apk").write_bytes(b"new")
    older = server_apk / "diploma-quest-signed-older.apk"
    older.write_bytes(b"older")
    os.utime(older, (1000, 1000))
    newer = server_apk / "diploma-quest-signed-newer.apk"
    newer.write_bytes(b"newer")
    os.utime(newer, (2000, 2000))

    module["sync_apk_directory"]()

    assert int((legacy_apk / "diploma-quest-signed-older.apk").stat().st_mtime) == 1000
    assert int((legacy_apk / "diploma-quest-signed-newer.apk").stat().st_mtime) == 2000


def test_sync_apk_directory_prefers_a_complete_layout_over_a_partial_mirror(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"complete")
    (legacy_apk / "release.json").write_text('{"versionCode": 13}')
    (server_apk / "diploma-quest-latest.apk").write_bytes(b"partial")

    module["sync_apk_directory"]()

    assert (server_apk / "diploma-quest-latest.apk").read_bytes() == b"complete"
    assert (server_apk / "release.json").read_text() == '{"versionCode": 13}'


def test_sync_apk_directory_recovers_a_mirror_interrupted_before_its_manifest(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    # A legacy-to-flat mirror copied the installer and stopped, so the flat
    # layout keeps a stale manifest from an older publication while the
    # installers share a timestamp.
    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"new-apk")
    (legacy_apk / "release.json").write_text('{"versionCode": 14}')
    (server_apk / "diploma-quest-latest.apk").write_bytes(b"new-apk")
    (server_apk / "release.json").write_text('{"versionCode": 13}')
    latest = 200.0
    os.utime(legacy_apk / "diploma-quest-latest.apk", (latest, latest))
    os.utime(server_apk / "diploma-quest-latest.apk", (latest, latest))
    os.utime(legacy_apk / "release.json", (latest + 1, latest + 1))
    os.utime(server_apk / "release.json", (100.0, 100.0))

    module["sync_apk_directory"]()

    assert (server_apk / "release.json").read_text() == '{"versionCode": 14}'
    assert (legacy_apk / "release.json").read_text() == '{"versionCode": 14}'


def test_sync_apk_directory_keeps_a_republished_release_with_a_matching_manifest(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    # The flat layout republished release 14: the installer was rewritten with a
    # newer timestamp while its manifest still describes the bytes on disk.
    apk14 = b"release-fourteen"
    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"release-thirteen")
    (legacy_apk / "release.json").write_text('{"versionCode": 13}')
    (legacy_apk / "diploma-quest-signed-13.apk").write_bytes(b"release-thirteen")
    (server_apk / "diploma-quest-latest.apk").write_bytes(apk14)
    (server_apk / "release.json").write_text(
        '{"versionCode": 14, "sha256": "' + hashlib.sha256(apk14).hexdigest() + '"}')
    (server_apk / "diploma-quest-signed-14.apk").write_bytes(apk14)
    os.utime(legacy_apk / "diploma-quest-latest.apk", (100.0, 100.0))
    os.utime(legacy_apk / "release.json", (101.0, 101.0))
    os.utime(server_apk / "diploma-quest-latest.apk", (300.0, 300.0))
    os.utime(server_apk / "release.json", (200.0, 200.0))

    module["sync_apk_directory"]()

    # The republished release stays authoritative and its versioned download
    # survives; the older mirror is brought up to date instead.
    assert (server_apk / "diploma-quest-latest.apk").read_bytes() == apk14
    assert json.loads((server_apk / "release.json").read_text())["versionCode"] == 14
    assert (server_apk / "diploma-quest-signed-14.apk").exists()
    assert not (legacy_apk / "diploma-quest-signed-13.apk").exists()
    assert (legacy_apk / "diploma-quest-latest.apk").read_bytes() == apk14


def test_sync_apk_directory_replaces_a_stale_manifest_that_names_a_pruned_installer(tmp_path, monkeypatch):
    module = _module()
    monkeypatch.setitem(module["sync_apk_directory"].__globals__, "APP_DIR", str(tmp_path))
    legacy_apk = tmp_path / "diploma-quest-v3" / "public" / "apk"
    server_apk = tmp_path / "server" / "public" / "apk"
    legacy_apk.mkdir(parents=True)
    server_apk.mkdir(parents=True)

    # Publication of release 15 stopped after replacing the installer; the flat
    # layout keeps release 14's manifest, which is the same size and newer than
    # the complete mirror's, so only a content comparison exposes the mismatch.
    (legacy_apk / "diploma-quest-latest.apk").write_bytes(b"apk-13")
    (legacy_apk / "release.json").write_text('{"versionCode": 13}')
    (legacy_apk / "diploma-quest-signed-13.apk").write_bytes(b"apk-13")
    (server_apk / "diploma-quest-latest.apk").write_bytes(b"apk-15")
    (server_apk / "release.json").write_text('{"versionCode": 14}')
    (server_apk / "diploma-quest-signed-14.apk").write_bytes(b"apk-15")
    os.utime(legacy_apk / "diploma-quest-latest.apk", (100.0, 100.0))
    os.utime(legacy_apk / "release.json", (101.0, 101.0))
    os.utime(server_apk / "diploma-quest-latest.apk", (300.0, 300.0))
    os.utime(server_apk / "release.json", (200.0, 200.0))

    module["sync_apk_directory"]()

    # The complete mirror wins and the stale metadata is replaced, so pruning
    # leaves update metadata that names an installer that still exists.
    assert (server_apk / "diploma-quest-latest.apk").read_bytes() == b"apk-13"
    assert (server_apk / "release.json").read_text() == '{"versionCode": 13}'
    assert (server_apk / "diploma-quest-signed-13.apk").exists()
    assert not (server_apk / "diploma-quest-signed-14.apk").exists()
    assert (legacy_apk / "release.json").read_text() == '{"versionCode": 13}'
