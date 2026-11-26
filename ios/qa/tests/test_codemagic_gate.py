import importlib.util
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


def test_a_build_without_a_reported_commit_is_accepted():
    gate = _gate()
    assert gate.verdict({"status": "finished"}, SHA)[0] == "pass"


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


def test_a_build_still_running_at_the_deadline_fails(monkeypatch):
    gate = _gate()
    monkeypatch.setattr(gate, "build_of", lambda token, build_id: {"status": "building"})
    ticks = iter([0.0, 10.0, 700.0])
    state, reason, _ = gate.wait_for(
        "token", "build", SHA, timeout=600, interval=5, clock=lambda: next(ticks), sleep=lambda _: None
    )
    assert state == "fail"
    assert "600" in reason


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
