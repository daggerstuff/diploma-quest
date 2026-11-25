import runpy
from pathlib import Path

import pytest

OPS = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"


class Clock:
    def __init__(self, start=1000.0):
        self.now = start

    def time(self):
        self.now += 1.0
        return self.now


def _probe(monkeypatch, reply, start=1000.0):
    module = runpy.run_path(str(OPS))
    clock = Clock(start)
    calls = []

    class FakeTime:
        @staticmethod
        def time():
            return clock.time()

        @staticmethod
        def sleep(_seconds):
            return None

    def fake_sh(command, cwd=None, timeout=180):
        calls.append(command)
        out = reply(len(calls))
        return (0, out, "") if out is not None else (28, "", "timeout")

    probe = module["public_probe"]
    monkeypatch.setitem(probe.__globals__, "sh", fake_sh)
    monkeypatch.setitem(probe.__globals__, "time", FakeTime)
    return probe, calls


def test_countdown_routes_follow_the_served_commit(monkeypatch):
    paths_for = runpy.run_path(str(OPS))["public_paths_for"]
    served = {"value": "countdown"}
    probed = []

    def capability(args, timeout=180):
        probed.append(args)
        return (0, "", "") if served["value"] == "countdown" else (1, "", "missing")

    monkeypatch.setitem(paths_for.__globals__, "trusted_git", capability)

    capable = paths_for("a" * 40)
    served["value"] = "older"
    legacy = paths_for("a" * 40)

    assert probed[0] == ["cat-file", "-e", "a" * 40 + ":server/countdown.mjs"]
    assert not [entry for entry in legacy if entry[0] == "lock"]
    assert ("lock", "/api/countdown.png", ("image/png",), None) in capable
    assert ("lock", "/", ("text/html",), "/lock/") in capable
    assert {"quest", "lock"} == {entry[0] for entry in capable}


def test_baseline_routes_stay_mandatory_without_the_capability(monkeypatch):
    paths_for = runpy.run_path(str(OPS))["public_paths_for"]
    monkeypatch.setitem(paths_for.__globals__, "trusted_git",
                        lambda args, timeout=180: (1, "", "missing"))

    routes = {entry[1] for entry in paths_for("a" * 40)}

    assert {"/api/bootstrap", "/", "/apk/diploma-quest-latest.apk"} <= routes


def test_lock_root_probe_requires_the_redirect_landing(monkeypatch):
    landed = ("200\n"
              "text/html; charset=utf-8\n"
              "https://lock.pixelthis.app/lock/\n")
    probe, calls = _probe(monkeypatch, lambda n: landed)

    ok, detail, evidence = probe("lock.pixelthis.app", "/", ("text/html",), "/lock/", 1130.0)

    assert ok, detail
    assert evidence["url"] == "https://lock.pixelthis.app/lock/"
    assert "--resolve lock.pixelthis.app:443:127.0.0.1" in calls[0]
    assert calls[0].endswith("https://lock.pixelthis.app/")


def test_lock_root_probe_fails_when_the_redirect_stays_on_the_root(monkeypatch):
    stray = ("200\n"
             "text/html; charset=utf-8\n"
             "https://lock.pixelthis.app/\n")
    probe, calls = _probe(monkeypatch, lambda n: stray)

    ok, detail, _ = probe("lock.pixelthis.app", "/", ("text/html",), "/lock/", 1006.0)

    assert not ok
    assert "https://lock.pixelthis.app/" in detail
    assert len(calls) >= 2


def test_probe_rejects_the_wrong_content_type_on_the_lock_host(monkeypatch):
    html = "200\ntext/html; charset=utf-8\nhttps://lock.pixelthis.app/api/countdown\n"
    probe, _ = _probe(monkeypatch, lambda n: html)

    ok, detail, _ = probe("lock.pixelthis.app", "/api/countdown", ("application/json",), None, 1006.0)

    assert not ok
    assert "text/html" in detail


def test_probe_reports_the_transport_error(monkeypatch):
    probe, calls = _probe(monkeypatch, lambda n: None)

    ok, detail, _ = probe("quest.pixelthis.app", "/api/bootstrap", ("application/json",), None, 1006.0)

    assert not ok
    assert "timeout" in detail
    assert len(calls) >= 2


def test_quest_probe_pins_the_quest_host(monkeypatch):
    json_ok = '200\napplication/json\nhttps://quest.pixelthis.app/api/bootstrap\n'
    probe, calls = _probe(monkeypatch, lambda n: json_ok)

    ok, detail, _ = probe("quest.pixelthis.app", "/api/bootstrap", ("application/json",), None, 1010.0)

    assert ok, detail
    assert "--resolve quest.pixelthis.app:443:127.0.0.1" in calls[0]

def _hosts(monkeypatch, tmp_path, env_body, capability=True):
    # runpy hands back a copy of the namespace, so the patch goes through the function's own
    # globals - the same route the probe tests above use.
    module = runpy.run_path(str(OPS))
    env = tmp_path / "deployment.env"
    env.write_text(env_body)
    shared = module["public_hosts"].__globals__
    monkeypatch.setitem(shared, "ENV_FILE", str(env))
    monkeypatch.setitem(shared, "trusted_git",
                        lambda args, timeout=180: (0, "", "") if capability else (1, "", "missing"))
    return module["public_hosts"]("a" * 40)

def test_lock_host_follows_the_configured_domain(monkeypatch, tmp_path):
    hosts = _hosts(monkeypatch, tmp_path,
                   "DQ_DOMAIN=quest.pixelthis.app\nDQ_LOCK_DOMAIN=countdown.example.com\n")

    assert hosts == {"quest": "quest.pixelthis.app", "lock": "countdown.example.com"}

def test_lock_host_defaults_when_the_file_does_not_name_one(monkeypatch, tmp_path):
    hosts = _hosts(monkeypatch, tmp_path, "DQ_DOMAIN=quest.pixelthis.app\n")

    assert hosts["lock"] == "lock.pixelthis.app"

def test_lock_host_is_refused_when_it_is_not_a_hostname(monkeypatch, tmp_path):
    with pytest.raises(SystemExit) as exc:
        _hosts(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=lock.pixelthis.app/lock/\n")

    assert exc.value.code == 7

def test_lock_host_is_absent_for_a_release_without_the_countdown(monkeypatch, tmp_path):
    hosts = _hosts(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=countdown.example.com\n",
                   capability=False)

    assert hosts == {"quest": "quest.pixelthis.app"}
