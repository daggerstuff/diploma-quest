import json
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

CHECKOUT = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"
TIP = "f" * 40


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
              forged_master=True, ls_ok=True, fetch_ok=True, health_exit=0):
    """Fake run() for a recovery whose checkout HEAD is `head`.

    ls-remote advertises `tip` as the canonical master. reachable answers the
    ancestry check against that advertised tip; forged_master answers it against
    the runner-writable origin/master, so a trust check that fell back to the
    local ref would pass exactly where the trusted tip refuses.
    """

    def host_run(command, cwd=None, timeout=180):
        calls.append(command)
        if command[:1] == ["/usr/bin/git"] and "ls-remote" in command:
            if not ls_ok:
                return 1, "", "could not read from remote"
            return 0, tip + "\trefs/heads/master\n", ""
        if command[:1] == ["/usr/bin/git"] and "fetch" in command:
            return (0 if fetch_ok else 1), "", ("" if fetch_ok else "could not read from remote")
        if command[:1] == ["/usr/bin/git"] and "cat-file" in command:
            return 0, "", ""
        if command[:1] == ["/usr/bin/git"] and "merge-base" in command:
            carried = reachable if command[-1] == tip else forged_master
            return (0 if carried else 1), "", ""
        if command[:1] == ["/usr/bin/git"] and "show" in command:
            ref = command[-1].split(":", 1)[0]
            body = head_body if ref == head else master_body if ref == tip else None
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
        _host_run([], head="a" * 40, tip=TIP, head_body="", master_body="",
                  health_exit=health_exit),
    )
    monkeypatch.setitem(recovery.__globals__, "install_operator_helper",
                        lambda sha, tip, fatal=True: False)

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
        _host_run(calls, head=head, tip=TIP, head_body=head_body, master_body=master_body),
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
    helper, and still repairs ownership and starts the stack.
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
                  reachable=False, forged_master=True),
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["ok"] is True
    assert result["helper_changed"] is False
    assert "trusted master tip" in result["helper_install_error"]
    assert target.read_text() == before
    assert not any("show" in call for call in calls)
    # The forged local ref would have carried the checkout; it is never asked.
    assert not any("origin/master" in call for call in calls)
    compose_step = next(step for step in result["steps"] if step["unit"] == "compose")
    assert compose_step["rc"] == 0


def test_recovery_installs_nothing_when_the_canonical_remote_is_unreachable(
    monkeypatch, tmp_path, capsys
):
    """An ls-remote failure refuses the install; no local ref is consulted."""
    target = _installed_helper(tmp_path)
    before = target.read_text()
    module = runpy.run_path(str(target))
    recovery = module["do_recover"]
    calls = []

    _recover(
        monkeypatch,
        recovery,
        _host_run(calls, head="c" * 40, tip=TIP, head_body="", master_body="",
                  ls_ok=False),
    )

    with pytest.raises(SystemExit) as finished:
        recovery()

    result = json.loads(capsys.readouterr().out)
    assert finished.value.code == 0
    assert result["helper_changed"] is False
    assert result["helper_fetch_error"] == "could not read from remote"
    assert result["helper_install_error"] == "could not read from remote"
    assert target.read_text() == before
    git_calls = [call for call in calls if call[0] == "/usr/bin/git"]
    assert len(git_calls) == 1 and "ls-remote" in git_calls[0]
    compose_step = next(step for step in result["steps"] if step["unit"] == "compose")
    assert compose_step["rc"] == 0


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
                   capture_output=True, text=True)


def _git_out(*args, cwd):
    return subprocess.run(["git", *args], cwd=str(cwd), check=True,
                           capture_output=True, text=True).stdout.strip()


def _plant_marker_hook(directory, marker):
    directory.mkdir(parents=True, exist_ok=True)
    hook = directory / "reference-transaction"
    hook.write_text("#!/bin/sh\ntouch " + json.dumps(str(marker)) + "\n")
    hook.chmod(0o755)
    return hook


def test_trusted_master_fetch_ignores_forged_refs_and_runner_hooks(
    monkeypatch, tmp_path
):
    """Prove the trust anchor end to end against a real git checkout.

    The canonical remote is a local bare repository named by trusted.json; the
    checkout forges origin/master and plants a reference-transaction hook in every
    channel the runner controls: the default hooks directory, core.hooksPath from
    the repo config, and hooksPath from a global config under a fake HOME. The
    trusted fetch must never run a hook, and both the forged tip and a commit
    reachable only from the forged ref are refused.
    """
    marker = tmp_path / "hook-ran"
    canonical = tmp_path / "canonical.git"
    _run_git("init", "--bare", "-b", "master", str(canonical))
    upstream = tmp_path / "upstream"
    _run_git("init", "-b", "master", str(upstream))
    helper = upstream / "deployment" / "gcp" / "dq-ops.py"
    helper.parent.mkdir(parents=True)
    version = runpy.run_path(str(CHECKOUT))["HELPER_VERSION"]
    helper.write_text(f"HELPER_VERSION = {version}\n# canonical master helper\n")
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
        cwd=str(checkout), capture_output=True, text=True)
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
    for name, value in (("APP_DIR", str(checkout)),
                        ("TRUSTED_CONFIG_FILE", str(trusted)),
                        ("__file__", str(target))):
        monkeypatch.setitem(globals_, name, value)

    fetched_tip, fetch_error = module["fetch_trusted_master"]()
    assert fetch_error is None
    assert fetched_tip == tip
    # The fetch really updated a ref, so an enabled hook would have run.
    assert _git_out("rev-parse", "refs/remotes/dq-ops/trusted-master",
                    cwd=checkout) == tip
    assert not marker.exists()

    # The forged ref vouches for both candidates; only the trusted tip decides.
    vouched = subprocess.run(
        ["git", "merge-base", "--is-ancestor", only_from_forged,
         "refs/remotes/origin/master"],
        cwd=str(checkout), capture_output=True)
    assert vouched.returncode == 0

    install = module["install_operator_helper"]
    refused = module["HelperRefused"]
    for candidate in (forged_tip, only_from_forged):
        with pytest.raises(refused) as rejection:
            install(candidate, fetched_tip, fatal=False)
        assert "trusted master tip" in str(rejection.value)
    assert target.read_text() == "# installed helper\n"
    assert not marker.exists()
