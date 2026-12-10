import json
import runpy
import sys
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


def test_countdown_routes_are_not_gated_from_a_deploy(monkeypatch):
    surface = runpy.run_path(str(OPS))["public_surface"]
    read = []

    def tree(args, timeout=180):
        read.append(args)
        return (0, "server/countdown.mjs\n", "")

    monkeypatch.setitem(surface.__globals__, "trusted_git", tree)

    hosts, routes = surface("a" * 40)

    # lock.pixelthis.app is a Cloudflare Workers custom domain (#116): this VM holds no
    # certificate for it and its DNS does not point here, so gating it failed a correct
    # release on 2026-12-05. The public-health workflow probes that hostname instead.
    assert hosts == {"quest": "quest.pixelthis.app"}
    assert not [entry for entry in routes if entry[0] == "lock"]
    assert read == [["ls-tree", "-r", "--name-only", "a" * 40]]


def test_sideload_routes_follow_the_served_commit(monkeypatch):
    surface = runpy.run_path(str(OPS))["public_surface"]
    served = {"listing": "server/ios-release.mjs\nserver/public/ios.html\n"}
    read = []
    monkeypatch.setitem(surface.__globals__, "trusted_git",
                        lambda args, timeout=180: read.append(args) or (0, served["listing"], ""))

    hosts, routes = surface("a" * 40)

    # This is how master stayed ahead of production unnoticed: the guide, the AltStore source and
    # the release manifest all answered 404 on the deployed host while every probe above passed,
    # so they are gated the same way the countdown routes are.
    assert ("quest", "/ios", ("text/html",), None) in routes
    assert ("quest", "/altstore.json", ("application/json",), None) in routes
    assert ("quest", "/api/ios-release", ("application/json",), None) in routes
    # They answer on the quest host the baseline probes already pin, so no second vhost appears.
    assert hosts == {"quest": "quest.pixelthis.app"}
    assert len(read) == 1

    served["listing"] = "server/public/landing.html\n"
    older_hosts, legacy = surface("a" * 40)

    # A rollback to a release that predates the feature must still move its stamp.
    assert older_hosts == {"quest": "quest.pixelthis.app"}
    assert set(legacy) == set(surface.__globals__["PUBLIC_PATHS"])


def test_one_tree_read_answers_every_capability(monkeypatch):
    surface = runpy.run_path(str(OPS))["public_surface"]
    listing = "server/countdown.mjs\nserver/ios-release.mjs\n"
    read = []
    monkeypatch.setitem(surface.__globals__, "trusted_git",
                        lambda args, timeout=180: read.append(args) or (0, listing, ""))

    hosts, routes = surface("a" * 40)

    assert hosts == {"quest": "quest.pixelthis.app"}
    assert {"/ios", "/altstore.json", "/api/ios-release"} <= {entry[1] for entry in routes}
    assert not [entry for entry in routes if entry[0] == "lock"]
    # One listing, not one per capability: a rollback between two reads could hand the route list
    # a lock path whose hostname the gate never resolved.
    assert len(read) == 1


def test_a_failing_sideload_route_stops_the_deploy(monkeypatch, capsys):
    # Selecting the routes is not the gate: a release that carries them but answers one with a 404
    # is exactly the state master shipped in, so the failure has to reach the deploy.
    module = runpy.run_path(str(OPS))
    shared = module["verify_public_routes"].__globals__
    monkeypatch.setitem(shared, "public_surface", lambda sha: (
        {"quest": "quest.pixelthis.app"},
        tuple(module["PUBLIC_PATHS"]) + tuple(module["SIDELOAD_PATHS"])))
    probed = []

    def probe(host, path, types, redirect, deadline, pin=True):
        probed.append(path)
        return (False, "404 not found", {}) if path == "/altstore.json" else (True, "", {})

    monkeypatch.setitem(shared, "public_probe", probe)

    with pytest.raises(SystemExit) as exc:
        module["verify_public_routes"]("a" * 40)

    assert exc.value.code == 7
    assert probed[-1] == "/altstore.json"
    # The evidence names the path, because "public routing check failed" alone does not say which
    # of a dozen routes answered wrongly.
    assert "/altstore.json" in capsys.readouterr().out


def test_a_tree_without_the_lock_surface_never_reads_the_lock_name(monkeypatch):
    module = runpy.run_path(str(OPS))
    surface = module["public_surface"]
    monkeypatch.setitem(surface.__globals__, "trusted_git", lambda args, timeout=180: (0, "", ""))
    monkeypatch.setitem(surface.__globals__, "env_value",
                        lambda name: None if name == "DQ_DOMAIN"
                        else pytest.fail("read the lock domain with no lock surface"))

    hosts, paths = surface("a" * 40)

    assert hosts == {"quest": "quest.pixelthis.app"}
    assert paths == module["PUBLIC_PATHS"]


@pytest.mark.parametrize("status", [1, 124])
def test_an_unreadable_tree_stops_the_deploy_instead_of_dropping_routes(monkeypatch, capsys,
                                                                      status):
    # `cat-file -e` answered the same non-zero status for a missing path and an unreadable
    # repository, so a timeout or a missing object read as "this release predates the
    # countdown" and the lock routes left the gate unprobed.
    surface = runpy.run_path(str(OPS))["public_surface"]
    monkeypatch.setitem(surface.__globals__, "trusted_git",
                        lambda args, timeout=180: (status, "", "fatal: bad object"))

    with pytest.raises(SystemExit) as exc:
        surface("a" * 40)

    assert exc.value.code == 7
    assert "cannot read the target commit's tree" in capsys.readouterr().out


def test_a_route_without_a_hostname_stops_the_route_gate(monkeypatch, capsys, tmp_path):
    module = runpy.run_path(str(OPS))
    shared = module["verify_public_routes"].__globals__
    probed = []
    monkeypatch.setitem(shared, "public_surface", lambda sha: (
        {"quest": "quest.pixelthis.app"},
        tuple(module["PUBLIC_PATHS"]) + (("lock", "/lock/", ("text/html",), None),)))
    monkeypatch.setitem(shared, "public_probe",
                        lambda host, path, types, redirect, deadline, pin=True: (
                            probed.append(path) or True, "", {}))

    with pytest.raises(SystemExit) as exc:
        module["verify_public_routes"]("a" * 40)

    assert exc.value.code == 7
    assert "a selected route has no hostname" in capsys.readouterr().out
    # Every route ahead of the orphan was probed; the orphan itself was never sent to a name
    # the gate had not resolved.
    assert probed == [path for _host, path, _types, _redirect in module["PUBLIC_PATHS"]]


def test_baseline_routes_stay_mandatory_without_the_capability(monkeypatch):
    surface = runpy.run_path(str(OPS))["public_surface"]
    monkeypatch.setitem(surface.__globals__, "trusted_git", lambda args, timeout=180: (0, "", ""))

    hosts, routes = surface("a" * 40)

    assert hosts == {"quest": "quest.pixelthis.app"}
    assert {"/api/bootstrap", "/", "/apk/diploma-quest-latest.apk"} <= {entry[1] for entry in routes}


def test_an_unreadable_repository_stops_the_deploy(monkeypatch, capsys):
    # A timeout or a missing object is not "this release predates the countdown": answering
    # that way skipped the lock routes on a release that serves them, and the gate then passed
    # a deploy whose public surface it had never looked at.
    surface = runpy.run_path(str(OPS))["public_surface"]
    monkeypatch.setitem(surface.__globals__, "trusted_git",
                        lambda args, timeout=180: (124, "", "timeout after 60s"))

    with pytest.raises(SystemExit) as exc:
        surface("a" * 40)

    assert exc.value.code == 7
    assert "timeout after 60s" in capsys.readouterr().out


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
    shared = module["public_surface"].__globals__
    monkeypatch.setitem(shared, "ENV_FILE", str(env))
    monkeypatch.setitem(shared, "trusted_git",
                        lambda args, timeout=180: (0, "server/countdown.mjs\n" if capability else "", ""))
    return module["public_surface"]("a" * 40)

def _lock_host(monkeypatch, tmp_path, env_body):
    module = runpy.run_path(str(OPS))
    env = tmp_path / "deployment.env"
    env.write_text(env_body)
    monkeypatch.setitem(module["lock_host"].__globals__, "ENV_FILE", str(env))
    monkeypatch.delenv("DQ_LOCK_DOMAIN", raising=False)
    return module["lock_host"]

def test_lock_host_follows_the_configured_domain(monkeypatch, tmp_path):
    hosts, _ = _hosts(monkeypatch, tmp_path,
                      "DQ_DOMAIN=quest.pixelthis.app\nDQ_LOCK_DOMAIN=countdown.example.com\n")

    # The deploy gate no longer lists it, but the health workflow still asks for the name.
    assert hosts == {"quest": "quest.pixelthis.app"}
    assert _lock_host(monkeypatch, tmp_path,
                      "DQ_DOMAIN=quest.pixelthis.app\nDQ_LOCK_DOMAIN=countdown.example.com\n")() == "countdown.example.com"

def test_lock_host_defaults_when_the_file_does_not_name_one(monkeypatch, tmp_path):
    hosts, _ = _hosts(monkeypatch, tmp_path, "DQ_DOMAIN=quest.pixelthis.app\n")

    assert hosts == {"quest": "quest.pixelthis.app"}
    assert _lock_host(monkeypatch, tmp_path, "DQ_DOMAIN=quest.pixelthis.app\n")() == "lock.pixelthis.app"

def test_lock_host_is_refused_when_it_is_not_a_hostname(monkeypatch, tmp_path):
    with pytest.raises(SystemExit) as exc:
        _lock_host(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=lock.pixelthis.app/lock/\n")()

    assert exc.value.code == 7

def test_lock_host_is_absent_for_a_release_without_the_countdown(monkeypatch, tmp_path):
    hosts, routes = _hosts(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=countdown.example.com\n",
                           capability=False)

    assert hosts == {"quest": "quest.pixelthis.app"}
    assert not [entry for entry in routes if entry[0] == "lock"]


def _lock_host_op(monkeypatch, tmp_path, env_body):
    module = runpy.run_path(str(OPS))
    env = tmp_path / "deployment.env"
    env.write_text(env_body)
    monkeypatch.setitem(module["lock_host"].__globals__, "ENV_FILE", str(env))
    monkeypatch.delenv("DQ_LOCK_DOMAIN", raising=False)
    monkeypatch.setattr(sys, "argv", ["dq-ops.py", "lock_host"])
    return module["main"]

def test_the_lock_host_operation_answers_the_validated_name(monkeypatch, tmp_path, capsys):
    # The public health probe reads the name through this op, so it has to answer the value the
    # deploy gate pins rather than a name compiled into the probe.
    main = _lock_host_op(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=countdown.example.com\n")

    with pytest.raises(SystemExit) as exc:
        main()

    assert exc.value.code == 0
    assert json.loads(capsys.readouterr().out.strip()) == {
        "ok": True, "op": "lock_host", "lock_host": "countdown.example.com"}

def test_the_lock_host_operation_answers_the_default_when_none_is_configured(monkeypatch, tmp_path,
                                                                           capsys):
    main = _lock_host_op(monkeypatch, tmp_path, "DQ_DOMAIN=quest.pixelthis.app\n")

    with pytest.raises(SystemExit) as exc:
        main()

    assert exc.value.code == 0
    assert json.loads(capsys.readouterr().out.strip())["lock_host"] == "lock.pixelthis.app"

def test_the_lock_host_operation_refuses_a_name_that_is_not_a_hostname(monkeypatch, tmp_path,
                                                                       capsys):
    main = _lock_host_op(monkeypatch, tmp_path, "DQ_LOCK_DOMAIN=lock.pixelthis.app/lock/\n")

    with pytest.raises(SystemExit) as exc:
        main()

    assert exc.value.code == 7
    assert json.loads(capsys.readouterr().out.strip())["ok"] is False


def _env(monkeypatch, tmp_path, env_body):
    module = runpy.run_path(str(OPS))
    env = tmp_path / "deployment.env"
    env.write_text(env_body)
    value = module["env_value"]
    monkeypatch.setitem(value.__globals__, "ENV_FILE", str(env))
    monkeypatch.delenv("DQ_LOCK_DOMAIN", raising=False)
    return value


def test_a_trailing_comment_is_not_part_of_the_hostname(monkeypatch, tmp_path):
    # Compose ends an unquoted value at whitespace followed by `#`, so the note never
    # reaches Caddy. Reading it back as part of the name pinned --resolve at a host that
    # cannot exist and failed a deployment whose vhost was configured correctly.
    value = _env(monkeypatch, tmp_path,
                 "DQ_LOCK_DOMAIN=countdown.example.com # lock vhost\n")

    assert value("DQ_LOCK_DOMAIN") == "countdown.example.com"


def test_a_quoted_value_keeps_everything_inside_the_quotes(monkeypatch, tmp_path):
    value = _env(monkeypatch, tmp_path,
                 'DQ_LOCK_DOMAIN="countdown.example.com"  # note\n'
                 "DQ_PASSCODE=a#b\n")

    assert value("DQ_LOCK_DOMAIN") == "countdown.example.com"
    # A `#` with no whitespace before it is part of an unquoted value, not a comment.
    assert value("DQ_PASSCODE") == "a#b"


def _dns(monkeypatch, metadata, answers):
    module = runpy.run_path(str(OPS))
    calls = []

    def fake_run(cmd, cwd=None, timeout=180, extra_env=None):
        calls.append(cmd)
        if cmd[0] == "curl":
            return metadata
        if cmd[0].endswith("systemctl"):
            return (3, "inactive\n", "")
        assert cmd[0] == "dig" and cmd[-1] in ("A", "AAAA"), cmd
        host, family = cmd[-2], cmd[-1]
        # These cases are about the A answer; an AAAA answer is exercised in
        # test_public_dns_gate.py, where the family split is the code under test.
        answers_for = answers.get(host) if family == "A" else None
        if answers_for is None:
            return (0, "", "")
        return (0, "".join(f"{address}\n" for address in answers_for), "")

    verify = module["verify_public_dns"]
    monkeypatch.setitem(verify.__globals__, "run", fake_run)
    return verify, calls


def test_public_dns_gate_passes_when_every_name_answers_with_this_vm(monkeypatch):
    verify, _ = _dns(monkeypatch, (0, "203.0.113.10\n", ""), {
        "quest.pixelthis.app": ["203.0.113.10"],
        "lock.pixelthis.app": ["203.0.113.10"],
    })

    evidence = verify({"quest": "quest.pixelthis.app", "lock": "lock.pixelthis.app"}, [], 0.0)

    assert evidence["address"] == "203.0.113.10"
    assert evidence["hosts"]["lock.pixelthis.app"] == {"mode": "direct",
                                                     "addresses": ["203.0.113.10"]}
    assert evidence["tunnel"] is False
    assert "skipped" not in evidence


def test_public_dns_gate_refuses_a_second_answer_this_vm_does_not_serve(monkeypatch):
    # A record whose A set still carries an old host passes every loopback route probe and
    # sends half of the clients somewhere else, so the shape of the answer is gated too.
    verify, _ = _dns(monkeypatch, (0, "203.0.113.10\n", ""), {
        "lock.pixelthis.app": ["198.51.100.7", "203.0.113.10"],
    })

    with pytest.raises(SystemExit) as exc:
        verify({"lock": "lock.pixelthis.app"}, [], 0.0)

    assert exc.value.code == 7


def test_public_dns_gate_refuses_a_name_that_points_somewhere_else(monkeypatch):
    # A record still proxied by Cloudflare answers with its edge addresses: every loopback
    # route probe passes while no client ever reaches this host, so this is the gate that
    # has to refuse the deploy.
    verify, _ = _dns(monkeypatch, (0, "203.0.113.10\n", ""), {
        "quest.pixelthis.app": ["104.16.0.1", "104.16.0.2"],
    })

    with pytest.raises(SystemExit) as exc:
        verify({"quest": "quest.pixelthis.app"}, [], 0.0)

    assert exc.value.code == 7


def test_public_dns_gate_refuses_a_name_with_no_record(monkeypatch):
    verify, _ = _dns(monkeypatch, (0, "203.0.113.10\n", ""), {})

    with pytest.raises(SystemExit) as exc:
        verify({"quest": "quest.pixelthis.app"}, [], 0.0)

    assert exc.value.code == 7


def test_public_dns_gate_is_skipped_where_there_is_no_metadata_address(monkeypatch):
    # Off GCP there is no address of this instance to compare against, so the gate reports
    # the skip instead of failing on a fact it cannot see - and never resolves anything.
    verify, calls = _dns(monkeypatch, (7, "", "Could not resolve host"), {})

    evidence = verify({"quest": "quest.pixelthis.app"}, [], 0.0)

    assert evidence["skipped"]
    assert evidence["hosts"] == {}
    assert [cmd[0] for cmd in calls] == ["curl"]


def test_the_route_gate_records_the_dns_evidence(monkeypatch, tmp_path):
    module = runpy.run_path(str(OPS))
    shared = module["verify_public_routes"].__globals__
    env = tmp_path / "deployment.env"
    env.write_text("")
    checked = []
    probed = []
    monkeypatch.setitem(shared, "ENV_FILE", str(env))
    monkeypatch.setitem(shared, "trusted_git", lambda args, timeout=180: (0, "", ""))

    def fake_probe(host, path, types, redirect, deadline, pin=True):
        probed.append(path)
        return True, "", {"url": "https://" + host + path}

    monkeypatch.setitem(shared, "public_probe", fake_probe)
    monkeypatch.setitem(shared, "verify_public_dns",
                        lambda hosts, paths, deadline, sha="": checked.append(
                            (dict(hosts), list(paths))) or {
                            "address": "203.0.113.10", "hosts": {}})

    routes = module["verify_public_routes"]("a" * 40)

    hosts, paths = checked[0]
    assert hosts == {"quest": "quest.pixelthis.app"}
    # The DNS gate re-proves exactly the routes the pinned probe just validated, so it
    # must receive the same list rather than a guess of its own.
    assert [path for _host, path, _types, _redirect in paths] == probed
    assert routes["dns"]["address"] == "203.0.113.10"
    assert routes["https://quest.pixelthis.app/api/bootstrap"]["url"].endswith("/api/bootstrap")
