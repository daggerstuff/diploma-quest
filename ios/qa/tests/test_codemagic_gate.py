import base64
import email.message
import importlib.util
import io
import subprocess
import urllib.error
from pathlib import Path

import pytest

GATE = Path(__file__).resolve().parents[1] / "codemagic_gate.py"


def _gate():
    """The gate module, loaded by path because ios/qa is a directory of scripts, not a package."""
    spec = importlib.util.spec_from_file_location("codemagic_gate", GATE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


SHA = "8e2386e" + "0" * 33


def _advancing_clock(step=60.0):
    """A clock that moves `step` seconds per read, for budgets longer than a written-out list."""
    now = [0.0]

    def read():
        seen = now[0]
        now[0] += step
        return seen

    return read


def test_a_running_build_is_pending_not_a_pass():
    gate = _gate()
    for status in ("queued", "preparing", "fetching", "building", "testing", "finishing", ""):
        state, reason = gate.verdict({"status": status, "commit": SHA}, SHA)
        assert state == "pending", status
        assert reason


def test_a_finished_build_of_the_commit_under_test_passes():
    gate = _gate()
    assert gate.verdict({"status": "finished", "commit": SHA}, SHA)[0] == "pass"
    # Codemagic may report a short SHA while the caller has the full one, and the reverse.
    assert gate.verdict({"status": "finished", "commit": SHA[:7]}, SHA)[0] == "pass"
    assert gate.verdict({"status": "finished", "commit": SHA}, SHA[:7])[0] == "pass"


@pytest.mark.parametrize("status", ["failed", "canceled", "cancelled", "timeout", "skipped", "stopped"])
def test_every_unsuccessful_terminal_status_fails(status):
    gate = _gate()
    state, reason = gate.verdict({"status": status, "commit": SHA}, SHA)
    assert state == "fail"
    assert status in reason


def test_a_green_build_of_another_commit_fails_the_gate():
    gate = _gate()
    other = "a" * 40
    state, reason = gate.verdict({"status": "finished", "commit": other}, SHA)
    assert state == "fail"
    # The message has to name both commits, or the reader cannot tell which build was green.
    assert other[:12] in reason and SHA[:12] in reason


def test_the_api_commit_object_is_read_as_its_hash():
    gate = _gate()
    # GET /builds/{id} answers `commit` as an object, not a SHA string; reading its repr failed
    # every finished build with "the build compiled {'authorAvat, ...".
    build = {"status": "finished", "commit": {"hash": SHA, "commitMessage": "m", "authorName": "n"}}
    assert gate.verdict(build, SHA)[0] == "pass"
    other = "d" * 40
    state, reason = gate.verdict({"status": "finished", "commit": {"hash": other}}, SHA)
    assert state == "fail"
    assert other[:12] in reason and SHA[:12] in reason
    assert "{" not in reason


def test_a_later_commit_counts_only_when_the_caller_vouches_for_it():
    gate = _gate()
    built = "b" * 40
    assert gate.verdict({"status": "finished", "commit": {"hash": built}}, SHA)[0] == "fail"
    state, reason = gate.verdict(
        {"status": "finished", "commit": {"hash": built}}, SHA, contains=lambda expected, commit: True
    )
    assert state == "pass"
    assert built[:12] in reason and SHA[:12] in reason
    # A failed build stays failed, whichever commit it compiled.
    assert gate.verdict(
        {"status": "failed", "commit": {"hash": built}}, SHA, contains=lambda expected, commit: True
    )[0] == "fail"


def test_the_fetch_authenticates_through_the_environment_not_argv(monkeypatch):
    gate = _gate()
    env = gate.auth_env("secret-token")
    expected = base64.b64encode(b"x-access-token:secret-token").decode()
    assert env["GIT_CONFIG_KEY_0"] == "http.extraheader"
    assert env["GIT_CONFIG_VALUE_0"] == "AUTHORIZATION: basic " + expected
    assert gate.auth_env("") == {}
    # The token must never reach argv, where ps and logs would show it.
    calls = []

    def _git(repo, arguments, env=None, timeout=120):
        calls.append((arguments, env))
        return subprocess.CompletedProcess(arguments, 0)

    monkeypatch.setattr(gate, "_git", _git)
    assert gate.fetch_branch(".", "master", "secret-token") is True
    arguments, passed_env = calls[0]
    assert not any("secret-token" in str(argument) for argument in arguments)
    assert passed_env["GIT_CONFIG_VALUE_0"].endswith(expected)


def _commit(repo, message):
    subprocess.run(["git", "-C", str(repo), "add", "-A"], check=True)
    subprocess.run(
        ["git", "-C", str(repo), "-c", "user.email=gate@example.com", "-c", "user.name=Gate",
         "commit", "-q", "-m", message],
        check=True,
    )
    return subprocess.run(
        ["git", "-C", str(repo), "rev-parse", "HEAD"], check=True, capture_output=True, text=True
    ).stdout.strip()


def test_ancestry_is_decided_by_git_and_unknown_commits_are_not_ancestors(tmp_path):
    gate = _gate()
    repo = tmp_path / "repo"
    repo.mkdir()
    subprocess.run(["git", "init", "-q", str(repo)], check=True)
    first_file = repo / "a.txt"
    first_file.write_text("first\n")
    first = _commit(repo, "first")
    first_file.write_text("second\n")
    second = _commit(repo, "second")
    assert gate.is_ancestor(repo, first, second) is True
    assert gate.is_ancestor(repo, second, first) is False
    # An unfetched commit must not vouch for a build, or a shallow clone would green the gate.
    assert gate.is_ancestor(repo, "f" * 40, second) is False


def _repo_at(tmp_path, name):
    path = tmp_path / name
    path.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "master", str(path)], check=True)
    return path


def test_a_tip_that_lands_after_checkout_is_fetched_before_judging(tmp_path):
    gate = _gate()
    remote = tmp_path / "remote.git"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "master", str(remote)], check=True)
    work = _repo_at(tmp_path, "work")
    subprocess.run(["git", "-C", str(work), "remote", "add", "origin", str(remote)], check=True)
    (work / "app.txt").write_text("a\n")
    tested = _commit(work, "the commit under test")
    subprocess.run(["git", "-C", str(work), "push", "-q", "-u", "origin", "master"], check=True)
    runner = tmp_path / "runner"
    subprocess.run(["git", "clone", "-q", str(remote), str(runner)], check=True)
    # The remote advances while Codemagic queues, in a path the iOS compile never reads.
    (work / "deployment.txt").write_text("b\n")
    later = _commit(work, "deployment only")
    subprocess.run(["git", "-C", str(work), "push", "-q", "origin", "master"], check=True)

    # The runner cannot judge a commit it never fetched, which is the rejection this fetch removes.
    assert gate.is_ancestor(runner, tested, later) is False
    assert gate.fetch_branch(runner, "master") is True
    assert gate.is_ancestor(runner, tested, later) is True
    assert gate.same_compile_inputs(runner, tested, later) is True


def test_a_later_commit_that_changes_compile_inputs_cannot_vouch(tmp_path):
    gate = _gate()
    repo = _repo_at(tmp_path, "repo")
    (repo / "ios").mkdir()
    (repo / "ios" / "App.swift").write_text("// a\n")
    tested = _commit(repo, "first")
    (repo / "ios" / "App.swift").write_text("// b\n")
    swift_change = _commit(repo, "ios change")
    (repo / "codemagic.yaml").write_text("workflows: {}\n")
    workflow_change = _commit(repo, "workflow change")
    (repo / "README.md").write_text("x\n")
    docs_change = _commit(repo, "docs only")

    assert gate.same_compile_inputs(repo, tested, swift_change) is False
    assert gate.same_compile_inputs(repo, tested, workflow_change) is False
    # A later commit that only touches something else is fine; the two above are its ancestors.
    assert gate.same_compile_inputs(repo, workflow_change, docs_change) is True
    # A commit git cannot read fails closed rather than vouching for itself.
    assert gate.same_compile_inputs(repo, tested, "f" * 40) is False


def test_a_move_out_of_the_compile_inputs_is_a_change(tmp_path):
    gate = _gate()
    repo = _repo_at(tmp_path, "repo")
    (repo / "ios").mkdir()
    (repo / "ios" / "App.swift").write_text("// a\n")
    (repo / "docs").mkdir()
    tested = _commit(repo, "first")
    # Rename detection would report only the destination, so a prefix test on --name-only missed
    # a file leaving ios/ entirely.
    (repo / "ios" / "App.swift").rename(repo / "docs" / "App.swift")
    moved = _commit(repo, "move the Swift file out of ios")
    assert gate.same_compile_inputs(repo, tested, moved) is False


def test_a_non_ascii_ios_path_is_a_change(tmp_path):
    gate = _gate()
    repo = _repo_at(tmp_path, "repo")
    (repo / "ios").mkdir()
    (repo / "ios" / "Cafe.swift").write_text("// a\n")
    tested = _commit(repo, "first")
    # Git quotes non-ASCII paths in --name-only output, so the quote hid the ios/ prefix.
    (repo / "ios" / "Caf\u00e9.swift").write_text("// b\n")
    accented = _commit(repo, "non-ascii ios path")
    assert gate.same_compile_inputs(repo, tested, accented) is False


def test_only_a_push_may_be_proven_by_a_later_commit(monkeypatch):
    gate = _gate()
    head, later = "b" * 40, "d" * 40
    monkeypatch.setattr(gate, "start_build", lambda *args: "build-6")
    monkeypatch.setattr(gate, "build_of", lambda *args: {"status": "finished", "commit": {"hash": later}})
    monkeypatch.setattr(gate, "is_ancestor", lambda *args: True)
    monkeypatch.setattr(gate, "same_compile_inputs", lambda *args: True)
    base = {"CODEMAGIC_API_TOKEN": "token", "GATE_SHA": head}
    # A pull request's head moving on does not prove the commit under test; the new head has its
    # own run, so this one fails instead of vouching for code it never compiled.
    assert gate.main([], environ={**base, "GITHUB_EVENT_NAME": "pull_request"}) == 1
    assert gate.main([], environ={**base, "GITHUB_EVENT_NAME": "push"}) == 0


def test_a_push_fetches_a_tip_the_checkout_never_saw(monkeypatch):
    gate = _gate()
    head, later = "b" * 40, "d" * 40
    known = {"value": False}
    fetched = []
    monkeypatch.setattr(gate, "start_build", lambda *args: "build-7")
    monkeypatch.setattr(gate, "build_of", lambda *args: {"status": "finished", "commit": {"hash": later}})
    monkeypatch.setattr(gate, "is_ancestor", lambda *args: known["value"])
    monkeypatch.setattr(gate, "same_compile_inputs", lambda *args: True)

    def fetch_branch(repo, branch, token=""):
        fetched.append((branch, token))
        known["value"] = True
        return True

    monkeypatch.setattr(gate, "fetch_branch", fetch_branch)
    base = {"CODEMAGIC_API_TOKEN": "token", "GATE_SHA": head, "GITHUB_TOKEN": "gh-token"}
    assert gate.main([], environ={**base, "GITHUB_EVENT_NAME": "push", "GITHUB_REF_NAME": "master"}) == 0
    # The branch the build compiled is refetched with the workflow's read-only token.
    assert fetched == [("master", "gh-token")]


def test_a_build_that_reports_no_commit_does_not_pass():
    gate = _gate()
    # Without a reported commit there is no evidence the build compiled the commit under test, and
    # an empty hash used to match every expected SHA.
    for build in ({"status": "finished"}, {"status": "finished", "commit": {}}, {"status": "finished", "commit": ""}):
        state, reason = gate.verdict(build, SHA)
        assert state == "fail", build
        assert SHA[:12] in reason
    # With no commit to check, an absent one is still not a failure.
    assert gate.verdict({"status": "finished"}, "")[0] == "pass"


def test_start_build_refuses_an_answer_without_a_build_id(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(gate, "call", lambda *args, **kwargs: {"error": "unknown workflow"})
    with pytest.raises(gate.GateError) as raised:
        gate.start_build("token", "app", "ios-simulator", "master")
    assert "buildId" in str(raised.value)


def test_wait_for_polls_until_the_build_finishes(monkeypatch):
    gate = _gate()
    answers = [{"status": "queued"}, {"status": "building"}, {"status": "finished", "commit": SHA}]
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: answers.pop(0))
    slept = []
    state, _, build = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=5, clock=lambda: 0.0, sleep=slept.append
    )
    assert state == "pass"
    assert build["status"] == "finished"
    assert slept == [5, 5]


def test_a_build_id_is_retried_until_the_api_knows_it(monkeypatch):
    gate = _gate()
    # POST /builds answered with an id and the first GETs answered 404 on the 2026-11-26 master
    # run, so a build that existed failed the gate before it ever ran.
    answers = [
        gate.GateError("GET /builds/b answered 404", 404),
        gate.GateError("GET /builds/b answered 404", 404),
        {"status": "finished", "commit": {"hash": SHA}},
    ]

    def build_of(token, build_id):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(gate, "build_of", build_of)
    slept = []
    state, _, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=5, clock=lambda: 0.0, sleep=slept.append
    )
    assert state == "pass"
    assert slept == [5, 5]


def test_an_authorization_error_is_not_retried(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(
        gate, "build_of", lambda *args: (_ for _ in ()).throw(gate.GateError("GET answered 401", 401))
    )
    # A bad token is not a build that is still registering; retrying it would hide the cause.
    with pytest.raises(gate.GateError):
        gate.wait_for("token", "build", SHA, timeout=600, interval=5, clock=lambda: 0.0, sleep=lambda _: None)


def test_call_keeps_the_http_status_so_a_404_can_be_retried(monkeypatch):
    gate = _gate()

    def urlopen(request, timeout=60):
        raise urllib.error.HTTPError(
            request.full_url, 404, "Not Found", email.message.Message(), io.BytesIO(b'{"error":"NOT_FOUND"}')
        )

    # The retry only works because call() preserves the status; a test that injects a classified
    # error would keep passing if that wiring disappeared.
    monkeypatch.setattr(gate.urllib.request, "urlopen", urlopen)
    with pytest.raises(gate.GateError) as raised:
        gate.call("GET", "/builds/x", "token")
    assert raised.value.status == 404
    assert "404" in str(raised.value)


def test_the_retry_sleep_is_clamped_to_the_deadline(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(
        gate, "build_of", lambda *args: (_ for _ in ()).throw(gate.GateError("GET answered 503", 503))
    )
    ticks = iter([0.0, 590.0, 590.0, 600.0])
    slept = []
    state, _, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=20, clock=lambda: next(ticks), sleep=slept.append
    )
    assert state == "fail"
    # 590s in with a 600s deadline, the poll waits the remaining 10s, not the whole interval.
    assert slept == [10.0]


def test_a_verdict_found_at_the_deadline_is_accepted(monkeypatch):
    gate = _gate()
    answers = [
        gate.GateError("GET answered 503", 503),
        {"status": "finished", "commit": {"hash": SHA}},
    ]

    def build_of(token, build_id):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(gate, "build_of", build_of)
    # One second before the deadline the poll waits that second, not the 20s interval, and the
    # build it finds there is a real verdict: the timeout bounds waiting, not reading.
    ticks = iter([0.0, 599.0, 599.0, 600.0])
    slept = []
    state, _, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=20, clock=lambda: next(ticks), sleep=slept.append
    )
    assert state == "pass"
    assert slept == [1.0]


def test_a_build_that_stays_unreadable_fails_at_the_deadline(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(
        gate, "build_of", lambda *args: (_ for _ in ()).throw(gate.GateError("GET answered 503", 503))
    )
    ticks = iter([0.0, 700.0])
    state, reason, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=5, clock=lambda: next(ticks), sleep=lambda _: None
    )
    assert state == "fail"
    assert "600" in reason


def test_a_build_still_running_at_the_deadline_fails(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "building"})
    ticks = iter([0.0, 10.0, 10.0, 700.0])
    state, reason, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=5, clock=lambda: next(ticks), sleep=lambda _: None
    )
    assert state == "fail"
    assert "600" in reason


def test_a_build_left_waiting_at_the_deadline_is_cancelled_and_names_the_queue(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "waiting"})
    ticks = iter([0.0, 700.0])
    cancelled = []
    state, reason, _ = gate.wait_for(
        "token",
        "build",
        SHA,
        timeout=600,
        interval=5,
        clock=lambda: next(ticks),
        sleep=lambda _: None,
        cancel=lambda: (cancelled.append(1), "cancelled")[1],
    )
    assert state == "fail"
    # The abandoned build must not keep a machine the next attempt needs.
    assert cancelled == [1]
    assert "never started" in reason
    assert "queue" in reason
    assert "600" in reason


def test_a_long_queue_wait_does_not_spend_the_build_budget(monkeypatch):
    gate = _gate()
    # 2026-12-01: attempt 3 of the #122 gate waited 38 minutes for the shared mac and then had two
    # minutes of a 40-minute budget left to compile a build that needs about twenty. Queue time says
    # nothing about the commit, so it must not be charged to the budget that bounds the compile.
    answers = [{"status": "waiting"}] * 3
    answers += [{"status": "building"}] * 2
    answers += [{"status": "finished", "commit": {"hash": SHA}}]
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: answers.pop(0))
    slept = []
    state, _, _ = gate.wait_for(
        "token",
        "build",
        SHA,
        timeout=2400,
        interval=20,
        clock=_advancing_clock(),
        sleep=slept.append,
        queue_timeout=5400,
    )
    assert state == "pass"


def test_the_build_budget_starts_when_the_machine_picks_the_build_up(monkeypatch):
    gate = _gate()
    # The longer queue budget must not become a longer compile budget: a build that never finishes
    # fails on `timeout`, counted from the poll that saw the machine take it.
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "building"})
    state, reason, _ = gate.wait_for(
        "token",
        "build",
        SHA,
        timeout=2400,
        interval=20,
        clock=_advancing_clock(),
        sleep=lambda _: None,
        queue_timeout=5400,
    )
    assert state == "fail"
    assert "did not finish" in reason
    assert "2400" in reason


def test_a_build_that_has_no_machine_yet_does_not_spend_the_compile_budget(monkeypatch):
    gate = _gate()
    # 2026-12-01 run 46736266133: the first poll read `initializing` and the 179 after it read
    # `queued`, yet the gate reported "the build did not finish within 3600 seconds". `initializing`
    # is a build record Codemagic has made and not yet given a machine, so reading it as a started
    # build charged an hour of queue time to the compile budget and named a starved account as a
    # compile failure of the commit under test.
    answers = [{"status": "initializing"}] + [{"status": "queued"}] * 30
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: answers.pop(0))
    state, reason, _ = gate.wait_for(
        "token",
        "build",
        SHA,
        timeout=2400,
        interval=20,
        clock=_advancing_clock(),
        sleep=lambda _: None,
        queue_timeout=600,
    )
    assert state == "fail"
    # The queue budget is the one that ran out, and its own message says so.
    assert "never started" in reason
    assert "600" in reason


def test_a_finished_build_is_never_cancelled(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "finished", "commit": {"hash": SHA}})
    cancelled = []
    state, _, _ = gate.wait_for(
        "token",
        "build",
        SHA,
        timeout=600,
        interval=5,
        clock=lambda: 0.0,
        sleep=lambda _: None,
        cancel=lambda: (cancelled.append(1), "cancelled")[1],
    )
    assert state == "pass"
    assert cancelled == []


def test_cancelling_a_build_that_already_ended_is_not_an_error(monkeypatch):
    gate = _gate()

    def urlopen(request, timeout=None):
        raise urllib.error.HTTPError(
            request.full_url, 409, "Conflict", email.message.Message(), io.BytesIO(b"build already ended")
        )

    monkeypatch.setattr(gate.urllib.request, "urlopen", urlopen)
    assert gate.cancel_build("token", "build") == "it had already ended"


def test_cancelling_a_build_posts_the_cancel_for_that_build(monkeypatch):
    gate = _gate()
    seen = []

    def urlopen(request, timeout=None):
        seen.append((request.get_method(), request.full_url, dict(request.header_items())))
        return io.BytesIO(b"{}")

    monkeypatch.setattr(gate.urllib.request, "urlopen", urlopen)
    assert gate.cancel_build("token", "abc123") == "cancelled"
    method, url, headers = seen[0]
    assert method == "POST"
    assert url == "https://api.codemagic.io/builds/abc123/cancel"
    assert "token" in [value for key, value in headers.items() if key.lower() == "x-auth-token"]


def test_the_gate_refuses_to_pass_without_a_token(capsys):
    gate = _gate()
    assert gate.main([], environ={}) == 2
    printed = capsys.readouterr().err
    assert "CODEMAGIC_API_TOKEN" in printed
    # A silent skip is the failure mode this gate exists to remove, so the message has to be an
    # error annotation rather than a warning.
    assert "::error::" in printed


def test_the_gate_reports_the_verdict_of_a_real_run(monkeypatch, capsys):
    gate = _gate()
    monkeypatch.setattr(gate, "start_build", lambda token, app, workflow, branch: "build-1")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "finished", "commit": SHA})
    environ = {"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA, "GITHUB_REF_NAME": "master"}
    assert gate.main([], environ=environ) == 0
    printed = capsys.readouterr().out
    assert "build-1" in printed
    assert "https://codemagic.io/app/" in printed


def test_the_gate_fails_when_the_build_fails(monkeypatch, capsys):
    gate = _gate()
    monkeypatch.setattr(gate, "start_build", lambda token, app, workflow, branch: "build-2")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "failed", "commit": SHA})
    environ = {"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA}
    assert gate.main([], environ=environ) == 1
    assert "::error::" in capsys.readouterr().err


def test_a_failed_build_names_the_step_it_died_in(monkeypatch, capsys):
    gate = _gate()
    build = {
        "status": "failed",
        "commit": SHA,
        "buildActions": [
            {"name": "Validate the generated project", "status": "success"},
            {"name": "Build and test without signing", "status": "failure"},
            {"name": "Verify bundled icon and privacy manifest", "status": "skipped"},
        ],
    }
    monkeypatch.setattr(gate, "start_build", lambda *args: "build-7")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: build)
    assert gate.main([], environ={"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA}) == 1
    printed = capsys.readouterr().out
    assert "build build-7: failed at Build and test without signing: failure" in printed
    assert "Validate the generated project" not in printed
    assert "Verify bundled icon" not in printed


def test_a_green_build_names_no_step(monkeypatch, capsys):
    gate = _gate()
    build = {
        "status": "finished",
        "commit": SHA,
        "buildActions": [{"name": "Build and test without signing", "status": "success"}],
    }
    monkeypatch.setattr(gate, "start_build", lambda *args: "build-8")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: build)
    assert gate.main([], environ={"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA}) == 0
    assert "Build and test without signing" not in capsys.readouterr().out


def test_a_build_that_names_no_actions_reports_none(monkeypatch, capsys):
    gate = _gate()
    monkeypatch.setattr(gate, "start_build", lambda *args: "build-9")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "failed", "commit": SHA})
    assert gate.main([], environ={"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA}) == 1
    captured = capsys.readouterr()
    assert "::error::" in captured.err
    assert "failed at " not in captured.out


def test_the_gate_fails_when_the_api_rejects_the_request(monkeypatch, capsys):
    gate = _gate()
    monkeypatch.setattr(
        gate, "start_build", lambda *args: (_ for _ in ()).throw(gate.GateError("POST /builds answered 401"))
    )
    assert gate.main([], environ={"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA}) == 1
    assert "401" in capsys.readouterr().err


def test_a_pull_request_is_matched_against_its_head_commit(monkeypatch):
    gate = _gate()
    head = "b" * 40
    merge = "c" * 40
    monkeypatch.setattr(gate, "start_build", lambda token, app, workflow, branch: "build-4")
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "finished", "commit": head})
    # On a pull request GITHUB_SHA is the merge commit, which the head branch Codemagic builds does
    # not contain, so the gate has to compare against GATE_SHA instead of failing every PR.
    environ = {"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": merge, "GATE_SHA": head}
    assert gate.main([], environ=environ) == 0
    assert gate.verdict({"status": "finished", "commit": head}, merge)[0] == "fail"


def test_the_branch_falls_back_through_the_github_environment(monkeypatch):
    gate = _gate()
    started = {}
    monkeypatch.setattr(
        gate,
        "start_build",
        lambda token, app, workflow, branch: started.setdefault("branch", branch) or "build-3",
    )
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "finished", "commit": SHA})
    environ = {"CODEMAGIC_API_TOKEN": "token", "GITHUB_SHA": SHA, "GITHUB_HEAD_REF": "feature/x"}
    assert gate.main([], environ=environ) == 0
    # A pull request has to be compiled from its head branch, not from the base it targets.
    assert started["branch"] == "feature/x"
