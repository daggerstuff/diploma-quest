import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

CHECKOUT = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"
TIP = "f" * 40
# The snapshot script the mocked trusted store carries next to dq-backup.sh. It must be
# valid ES module source: the installer syntax-checks the staged copy with node.
SNAPSHOT_BODY = "\n// snapshot\nconsole.log(\"snapshot\");\n"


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


def _host_run(calls, *, head, tip, head_body, master_body, reachable=True,
              fetch_ok=True, cached_tip=False, health_exit=0):
    """Fake run() for a recovery whose checkout HEAD is `head`.

    The trusted fetch advertises `tip` as the canonical master and every
    verification read answers from that store: the checkout's own refs are never
    consulted, so a forged origin/master cannot vouch for anything. When the
    fetch fails, the trusted store still answers rev-parse only if cached_tip
    says an earlier fetch left a verified master behind.
    """

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append(command)
        is_git = command[:1] == ["/usr/bin/git"]
        trusted = is_git and "-C" not in command
        if is_git and "init" in command:
            return 0, "", ""
        if trusted and "fetch" in command:
            return (0 if fetch_ok else 1), "", ("" if fetch_ok else "could not read from remote")
        if trusted and "rev-parse" in command:
            if fetch_ok or cached_tip:
                return 0, tip + "\n", ""
            return 1, "", "unknown revision"
        if trusted and "cat-file" in command:
            return 0, "", ""
        if trusted and "merge-base" in command:
            return (0 if reachable else 1), "", ""
        if trusted and "show" in command:
            ref, path = command[-1].split(":", 1)
            if path == "deployment/gcp/dq-backup.sh":
                return 0, "#!/bin/bash\necho backup\n", ""
            if path == "deployment/gcp/sqlite_snapshot.mjs":
                return 0, SNAPSHOT_BODY, ""
            body = head_body if ref == head else master_body if ref == tip else None
            return (0, body, "") if body is not None else (1, "", "bad object")
        if is_git and "rev-parse" in command:
            return 0, head + "\n", ""
        if command[0] == sys.executable and "-c" in command:
            finished = subprocess.run(command, capture_output=True, text=True)
            return finished.returncode, finished.stdout, finished.stderr
        if command[0] == "/bin/tar":
            # Stand in for the archive extraction: the snapshot only needs the
            # Compose file for the mocked compose call to find plausible.
            compose_file = Path(command[-1]) / "deployment" / "compose.yaml"
            compose_file.parent.mkdir(parents=True, exist_ok=True)
            compose_file.write_text("services: {}\n")
            return 0, "", ""
        if command[0] == "/usr/bin/docker":
            return health_exit, "", ""
        return 0, "disabled", ""

    return host_run


def _recover(monkeypatch, recovery, host_run, tmp_path, mount_leaf="server"):
    inner = host_run
    serve_root = tmp_path / "serve"
    state_dir = tmp_path / "state"

    def wrapped(command, cwd=None, timeout=180, extra_env=None):
        # Recovery verifies the API container is actually mounted to the
        # verified snapshot's app tree, so answer docker inspect with the
        # mount the stamped snapshot implies.
        if (command[:2] == ["/usr/bin/docker", "inspect"]
                and any("Mounts" in part for part in command)):
            stamp_path = state_dir / "serve.json"
            sha = (json.loads(stamp_path.read_text()).get("sha")
                   if stamp_path.exists() else None)
            source = (str(serve_root / sha / mount_leaf) if sha
                      else str(tmp_path / "checkout" / mount_leaf))
            return 0, json.dumps([{"Type": "bind", "Source": source,
                                   "Destination": "/app"}]), ""
        return inner(command, cwd=cwd, timeout=timeout, extra_env=extra_env)

    monkeypatch.setitem(recovery.__globals__, "run", wrapped)
    monkeypatch.setitem(recovery.__globals__, "compose", lambda *args, timeout=180: (0, "", ""))
    monkeypatch.setitem(recovery.__globals__, "runner_units", list)
    state = tmp_path / "state"
    state.mkdir(exist_ok=True)
    trusted = tmp_path / "trusted.git"
    trusted.mkdir(exist_ok=True)
    monkeypatch.setitem(recovery.__globals__, "STATE_DIR", str(state))
    monkeypatch.setitem(recovery.__globals__, "TRUSTED_GIT_DIR", str(trusted))
    monkeypatch.setitem(recovery.__globals__, "SERVE_DIR", str(tmp_path / "serve"))
    monkeypatch.setitem(recovery.__globals__, "BACKUP_SCRIPT",
                        str(tmp_path / "bin" / "dq-backup.sh"))
    monkeypatch.setitem(recovery.__globals__, "SNAPSHOT_SCRIPT",
                        str(tmp_path / "bin" / "sqlite_snapshot.mjs"))


@pytest.mark.parametrize("health_exit", [0, 1])
def test_recovery_exit_status_reports_bootstrap_failure(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    health_exit: int,
) -> None:
    recovery = runpy.run_path(str(CHECKOUT))["do_recover"]
    _recover(
        monkeypatch,
        recovery,
        _host_run([], head="a" * 40, tip=TIP, head_body="", master_body="",
                  health_exit=health_exit),
        tmp_path,
    )
    monkeypatch.setitem(recovery.__globals__, "install_operator_helper",
                        lambda sha, tip, fatal=True: False)

    with pytest.raises(SystemExit) as stopped:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert stopped.value.code == health_exit
    assert result["ok"] == (health_exit == 0)
    assert result["health_ok"] == (health_exit == 0)


def test_recovery_accepts_the_legacy_app_mount(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    """Pre-restructure snapshots mount diploma-quest-v3, not server."""
    recovery = runpy.run_path(str(CHECKOUT))["do_recover"]
    _recover(
        monkeypatch,
        recovery,
        _host_run([], head="a" * 40, tip=TIP, head_body="", master_body=""),
        tmp_path,
        mount_leaf="diploma-quest-v3",
    )
    monkeypatch.setitem(recovery.__globals__, "install_operator_helper",
                        lambda sha, tip, fatal=True: False)

    with pytest.raises(SystemExit) as stopped:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert stopped.value.code == 0
    assert result["ok"] is True


@pytest.mark.parametrize("mount_leaf", ["server", "diploma-quest-v3"])
def test_recovery_rejects_a_mount_outside_the_snapshot(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
    mount_leaf: str,
) -> None:
    """A container mounted outside the verified snapshot must fail recovery.

    Both layouts are covered: an implementation that accepted either leaf by
    basename alone would still admit a mount from the runner checkout.
    """
    recovery = runpy.run_path(str(CHECKOUT))["do_recover"]
    _recover(
        monkeypatch,
        recovery,
        _host_run([], head="a" * 40, tip=TIP, head_body="", master_body=""),
        tmp_path,
        mount_leaf=mount_leaf,
    )
    previous = recovery.__globals__["run"]

    def checkout_mount(command, cwd=None, timeout=180, extra_env=None):
        if (command[:2] == ["/usr/bin/docker", "inspect"]
                and any("Mounts" in part for part in command)):
            return 0, json.dumps([{"Type": "bind",
                                   "Source": str(tmp_path / "checkout" / mount_leaf),
                                   "Destination": "/app"}]), ""
        return previous(command, cwd=cwd, timeout=timeout, extra_env=extra_env)

    monkeypatch.setitem(recovery.__globals__, "run", checkout_mount)
    monkeypatch.setitem(recovery.__globals__, "install_operator_helper",
                        lambda sha, tip, fatal=True: False)

    with pytest.raises(SystemExit) as stopped:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert stopped.value.code == 9
    assert result["ok"] is False
    assert "not mounted to the verified serve snapshot" in result["error"]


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
        _host_run(calls, head=head, tip=TIP, head_body=head_body, master_body=master_body),
        tmp_path,
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_changed"] is True
    assert result["helper_fetch_error"] is None
    assert result["helper_install_error"] is None
    assert target.read_text() == master_body
    git_calls = [call for call in calls if call[0] == "/usr/bin/git"]
    fetch = next(i for i, call in enumerate(git_calls) if "fetch" in call)
    show = next(i for i, call in enumerate(git_calls) if "show" in call)
    assert fetch < show


def test_recovery_skips_the_helper_when_the_trusted_tip_refuses_the_checkout(
    monkeypatch, tmp_path, capsys
):
    """A forged origin/master vouches for the checkout; only the trusted tip decides.

    The checkout HEAD carries a helper the runner wrote itself, and the local
    origin/master would answer every ancestry question in its favour. The trusted
    master tip refuses it: recovery reports the refusal, keeps the installed
    helper, and still repairs ownership and starts the stack from the trusted
    tip's snapshot.
    """
    target = _installed_helper(tmp_path)
    before = target.read_text()
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    body = f"HELPER_VERSION = {module['HELPER_VERSION']}\n# runner-controlled helper\n"
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="b" * 40, tip=TIP, head_body=body, master_body=body,
                  reachable=False),
        tmp_path,
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["ok"] is True
    assert result["helper_changed"] is False
    assert "trusted master tip" in result["helper_install_error"]
    assert result["serve_sha"] == TIP
    assert target.read_text() == before
    assert not any("show" in call for call in calls)
    # The forged local ref would have carried the checkout; it is never asked.
    assert not any("origin/master" in call for call in calls)
    compose_step = next(step for step in result["steps"] if step["unit"] == "compose")
    assert compose_step["rc"] == 0


def test_recovery_serves_the_existing_snapshot_when_the_remote_is_unreachable(
    monkeypatch, tmp_path, capsys
):
    """An ls-remote failure refuses the install; a verified snapshot still serves.

    With no way to verify a new commit, recovery falls back to the snapshot an
    earlier deploy already verified instead of composing the runner's checkout.
    """
    target = _installed_helper(tmp_path)
    before = target.read_text()
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, tip=TIP, head_body="", master_body="",
                  fetch_ok=False),
        tmp_path,
    )
    serve_sha = "e" * 40
    state = tmp_path / "state"
    (state / "deployed.json").write_text(json.dumps({"sha": serve_sha}))
    compose_yaml = tmp_path / "serve" / serve_sha / "deployment" / "compose.yaml"
    compose_yaml.parent.mkdir(parents=True)
    compose_yaml.write_text("services: {}\n")

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_changed"] is False
    assert result["helper_fetch_error"] == "could not read from remote"
    assert result["helper_install_error"] == "could not read from remote"
    assert result["serve_sha"] == serve_sha
    assert target.read_text() == before
    git_calls = [call for call in calls if call[0] == "/usr/bin/git"]
    assert any("fetch" in call for call in git_calls)
    compose_step = next(step for step in result["steps"] if step["unit"] == "compose")
    assert compose_step["rc"] == 0


def test_recovery_refuses_to_compose_without_any_verified_commit(
    monkeypatch, tmp_path, capsys
):
    """No fetched tip and no earlier snapshot means no safe Compose source."""
    target = _installed_helper(tmp_path)
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, tip=TIP, head_body="", master_body="",
                  fetch_ok=False),
        tmp_path,
    )
    monkeypatch.setitem(
        recovery.__globals__, "compose",
        lambda *args, timeout=180: pytest.fail("recovery must not compose"))

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 9
    assert result["ok"] is False
    assert "no trusted commit" in result["error"]


def test_recovery_never_serves_the_rejected_release(
    monkeypatch, tmp_path, capsys
):
    """A stamp naming a rejected release yields to the recorded previous one."""
    target = _installed_helper(tmp_path)
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []
    rejected = "d" * 40
    previous = "e" * 40

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, tip=TIP, head_body="", master_body=""),
        tmp_path,
    )
    state = tmp_path / "state"
    (state / "deployed.json").write_text(json.dumps({"sha": rejected}))
    (state / "rejected.json").write_text(json.dumps({"sha": rejected}))
    (state / "deploy_history.json").write_text(json.dumps([{"sha": previous}]))

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["serve_sha"] == previous


def test_recovery_uses_the_last_verified_master_when_the_remote_is_down(
    monkeypatch, tmp_path, capsys
):
    """An unreachable remote still verifies against the trusted store's cache."""
    target = _installed_helper(tmp_path)
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, tip=TIP, head_body="", master_body="",
                  fetch_ok=False, cached_tip=True),
        tmp_path,
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_fetch_error"] == "could not read from remote"
    # The cached tip still authenticates candidates, so the checkout's commit
    # serves instead of recovery stopping for want of a fresh fetch.
    assert result["serve_sha"] == "c" * 40


def test_deploy_refuses_a_commit_reachable_only_from_the_forged_ref(
    monkeypatch, capsys
):
    """A release named for deploy is refused when only the local ref carries it."""
    module = runpy.run_path(str(CHECKOUT))
    deploy = module["do_deploy"]
    calls = []

    # run_path hands back a copy of the namespace; patch the live globals.
    globals_ = deploy.__globals__
    monkeypatch.setitem(globals_, "run", _host_run(calls, head="b" * 40, tip=TIP,
                                                    head_body="", master_body="",
                                                    reachable=False))
    monkeypatch.setitem(globals_, "compose", lambda *args, timeout=180: (0, "", ""))
    monkeypatch.setitem(globals_, "restore_volume_owner", lambda: None)
    monkeypatch.setitem(globals_, "BACKUP_SCRIPT", "/bin/true")
    monkeypatch.setitem(globals_, "STATE_DIR", "/tmp/dq-ops-test-state")

    with pytest.raises(SystemExit) as refused:
        deploy("b" * 40)

    result = json.loads(capsys.readouterr().out)
    assert refused.value.code == 3
    assert result["ok"] is False
    assert result["sha"] == "b" * 40
    assert "trusted master tip" in result["error"]
    # The forged local origin/master would have carried the candidate; it is
    # never asked, and the deploy stops before touching the checkout.
    assert not any("origin/master" in call for call in calls)
    assert not any("reset" in call for call in calls)
    assert not any("show" in call for call in calls)


def _run_git(*args, cwd=None):
    subprocess.run(["git", *args], cwd=str(cwd) if cwd else None, check=True,
                   capture_output=True, text=True, env=_git_env())


def _git_out(*args, cwd=None):
    return subprocess.run(["git", *args], cwd=str(cwd) if cwd else None, check=True,
                          capture_output=True, text=True,
                          env=_git_env()).stdout.strip()


def _git_env():
    """A subprocess environment with inherited GIT_* variables removed.

    A GIT_DIR or GIT_WORK_TREE leaking in from a surrounding hook would point
    these commands at the caller's repository instead of the temporary one the
    test selected with cwd. The trace2 event target is pinned to /dev/null: a
    developer machine may run a trace2 listener (git-ai) in the global config
    that spawns background git fast-imports in any repo it sees, which would
    fire the planted reference-transaction hook after the test unlinks the
    marker and make the assertions flaky.
    """
    env = {key: value for key, value in os.environ.items()
           if not key.startswith("GIT_")}
    env["GIT_TRACE2_EVENT"] = "/dev/null"
    return env


def _plant_marker_hook(directory, marker):
    directory.mkdir(parents=True, exist_ok=True)
    hook = directory / "reference-transaction"
    hook.write_text("#!/bin/sh\ntouch " + json.dumps(str(marker)) + "\n")
    hook.chmod(0o755)
    return hook


def _trusted_fixture(tmp_path, monkeypatch):
    """A canonical remote, a runner checkout that forges refs, and patched globals.

    Returns (module, tip, checkout, target): the module under test with its
    trust-anchor paths pointed at tmp_path, the canonical master tip, the
    forged checkout, and the installed-helper target.
    """
    canonical = tmp_path / "canonical.git"
    _run_git("init", "--bare", "-b", "master", str(canonical))
    upstream = tmp_path / "upstream"
    _run_git("init", "-b", "master", str(upstream))
    version = runpy.run_path(str(CHECKOUT))["HELPER_VERSION"]
    helper = upstream / "deployment" / "gcp" / "dq-ops.py"
    helper.parent.mkdir(parents=True)
    helper_body = f"HELPER_VERSION = {version}\n# canonical master helper\n"
    helper.write_text(helper_body)
    (upstream / "deployment" / "gcp" / "dq-backup.sh").write_text(
        "#!/bin/bash\necho backup\n")
    (upstream / "deployment" / "gcp" / "sqlite_snapshot.mjs").write_text(SNAPSHOT_BODY)
    compose = upstream / "deployment" / "compose.yaml"
    compose.write_text("services: {}\n")
    _run_git("add", "deployment", cwd=upstream)
    _run_git("-c", "user.name=ops", "-c", "user.email=ops@localhost",
             "commit", "-m", "canonical helper", cwd=upstream)
    _run_git("push", str(canonical), "master", cwd=upstream)
    tip = _git_out("rev-parse", "master", cwd=upstream)

    checkout = tmp_path / "checkout"
    _run_git("clone", str(canonical), str(checkout))
    forged = checkout / "deployment" / "gcp" / "dq-ops.py"
    forged.write_text(f"HELPER_VERSION = {version}\n# runner-controlled helper\n")
    _run_git("add", "deployment", cwd=checkout)
    _run_git("-c", "user.name=runner", "-c", "user.email=runner@localhost",
             "commit", "-m", "runner-controlled helper", cwd=checkout)
    only_from_forged = _git_out("rev-parse", "HEAD", cwd=checkout)
    _run_git("-c", "user.name=runner", "-c", "user.email=runner@localhost",
             "commit", "--allow-empty", "-m", "forged master tip", cwd=checkout)
    forged_tip = _git_out("rev-parse", "HEAD", cwd=checkout)
    _run_git("update-ref", "refs/remotes/origin/master", forged_tip, cwd=checkout)

    marker = tmp_path / "hook-ran"
    _plant_marker_hook(checkout / ".git" / "hooks", marker)
    alternate = _plant_marker_hook(tmp_path / "alternate-hooks", marker)
    global_hooks = _plant_marker_hook(tmp_path / "global-hooks", marker)
    _run_git("config", "core.hooksPath", str(alternate.parent), cwd=checkout)
    fake_home = tmp_path / "home"
    fake_home.mkdir()
    (fake_home / ".gitconfig").write_text(
        "[core]\n\thooksPath = " + str(global_hooks.parent) + "\n")
    monkeypatch.setenv("HOME", str(fake_home))

    # A hook channel that works: an unhardened fetch of the same ref update runs
    # the planted reference-transaction hook.
    control = subprocess.run(
        ["git", "fetch", str(canonical),
         "+refs/heads/master:refs/remotes/dq-ops/control"],
        cwd=str(checkout), capture_output=True, text=True, env=_git_env())
    assert control.returncode == 0, control.stderr
    assert marker.exists()

    marker.unlink()
    trusted = tmp_path / "trusted.json"
    trusted.write_text(json.dumps({"repo_url": str(canonical)}))
    target = tmp_path / "installed" / "dq-ops.py"
    target.parent.mkdir()
    target.write_text("# installed helper\n")
    module = runpy.run_path(str(CHECKOUT))
    # run_path hands back a copy of the namespace; patch the live globals.
    globals_ = module["fetch_trusted_master"].__globals__
    trusted_git_dir = tmp_path / "trusted.git"
    for name, value in (("APP_DIR", str(checkout)),
                        ("TRUSTED_CONFIG_FILE", str(trusted)),
                        ("TRUSTED_GIT_DIR", str(trusted_git_dir)),
                        ("STATE_DIR", str(tmp_path / "state")),
                        ("SERVE_DIR", str(tmp_path / "serve")),
                        ("BACKUP_SCRIPT", str(tmp_path / "installed" / "dq-backup.sh")),
                        ("SNAPSHOT_SCRIPT", str(tmp_path / "installed" / "sqlite_snapshot.mjs")),
                        ("__file__", str(target))):
        monkeypatch.setitem(globals_, name, value)
    return module, tip, checkout, target, forged_tip, only_from_forged, marker


def test_trusted_master_fetch_ignores_forged_refs_and_runner_hooks(
    monkeypatch, tmp_path
):
    """Prove the trust anchor end to end against a real git checkout.

    The canonical remote is a local bare repository named by trusted.json; the
    checkout forges origin/master and plants a reference-transaction hook in every
    channel the runner controls: the default hooks directory, core.hooksPath from
    the repo config, and hooksPath from a global config under a fake HOME. The
    trusted fetch must never run a hook, and both the forged tip and a commit
    reachable only from the forged ref are refused while the genuine tip
    installs.
    """
    module, tip, checkout, target, forged_tip, only_from_forged, marker = (
        _trusted_fixture(tmp_path, monkeypatch))

    fetched_tip, fetch_error = module["fetch_trusted_master"]()
    assert fetch_error is None
    assert fetched_tip == tip
    # The fetch really updated the trusted store's master ref.
    trusted_git_dir = tmp_path / "trusted.git"
    assert _git_out("--git-dir", str(trusted_git_dir), "rev-parse",
                    "refs/heads/master") == tip
    assert not marker.exists()

    # The forged ref vouches for both candidates; only the trusted tip decides.
    vouched = subprocess.run(
        ["git", "merge-base", "--is-ancestor", only_from_forged,
         "refs/remotes/origin/master"],
        cwd=str(checkout), capture_output=True, env=_git_env())
    assert vouched.returncode == 0

    install = module["install_operator_helper"]
    refused = module["HelperRefused"]
    for candidate in (forged_tip, only_from_forged):
        with pytest.raises(refused) as rejection:
            install(candidate, fetched_tip, fatal=False)
        assert "trusted" in str(rejection.value)
    assert target.read_text() == "# installed helper\n"
    assert not marker.exists()

    # The accepted commit installs its helper through the same real object store.
    assert install(tip, fetched_tip, fatal=False) is True
    assert target.read_text() == (
        f"HELPER_VERSION = {module['HELPER_VERSION']}\n# canonical master helper\n")
    assert not marker.exists()


def test_recovery_serves_the_verified_snapshot_with_real_git(
    monkeypatch, tmp_path, capsys
):
    """Recovery fetches, verifies, snapshots, and reports with real git.

    The checkout sits on a runner-forged tip the trusted master refuses, so the
    helper stays put; recovery still serves the canonical tip's snapshot, which
    the test reads back off the filesystem.
    """
    module, tip, checkout, target, forged_tip, _, marker = (
        _trusted_fixture(tmp_path, monkeypatch))
    recovery = module["do_recover"]
    serve_dir = tmp_path / "serve"
    calls = []

    def host_run(command, cwd=None, timeout=180, extra_env=None):
        calls.append((command, cwd))
        if command[0] in ("/usr/bin/git", "/bin/tar", sys.executable):
            finished = subprocess.run(command, cwd=cwd, capture_output=True,
                                      text=True, env=_git_env())
            return finished.returncode, finished.stdout, finished.stderr
        if (command[:2] == ["/usr/bin/docker", "inspect"]
                and any("Mounts" in part for part in command)):
            return 0, json.dumps([{"Type": "bind",
                                   "Source": str(serve_dir / tip / "server"),
                                   "Destination": "/app"}]), ""
        if command[0] == "/usr/bin/docker":
            return 0, "", ""
        if command[0] in ("/bin/chown", "/usr/bin/systemctl"):
            return 0, "disabled", ""
        return 0, "", ""

    monkeypatch.setitem(recovery.__globals__, "run", host_run)
    monkeypatch.setitem(recovery.__globals__, "runner_units", list)

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["serve_sha"] == tip
    assert result["serve_root"] == str(serve_dir / tip)
    assert "trusted object store" in result["helper_install_error"]
    assert target.read_text() == "# installed helper\n"
    served_helper = serve_dir / tip / "deployment" / "gcp" / "dq-ops.py"
    assert served_helper.read_text() == (
        f"HELPER_VERSION = {module['HELPER_VERSION']}\n# canonical master helper\n")
    assert (serve_dir / tip / "deployment" / "compose.yaml").read_text() == "services: {}\n"
    # Compose ran against the verified snapshot's own compose file, in a
    # directory still named deployment so the quest-data volume is unchanged.
    compose_up = next(call for call in calls
                      if call[0][:2] == ["/usr/bin/docker", "compose"]
                      and "up" in call[0])
    command, cwd = compose_up
    assert command[command.index("-f") + 1] == str(
        serve_dir / tip / "deployment" / "compose.yaml")
    assert cwd == str(serve_dir / tip / "deployment")
    assert not marker.exists()
