import runpy
from pathlib import Path

import pytest

OPS = Path(__file__).resolve().parents[1] / "gcp/dq-ops.py"
VM = "34.68.2.7"
HOSTS = {"quest": "quest.pixelthis.app", "lock": "lock.pixelthis.app"}
PATHS = [
    ("quest", "/", ("text/html",), None),
    ("lock", "/lock/", ("text/html",), None),
]


def _gate(monkeypatch, answers, tunnel="inactive", probe_ok=True):
    """Run the DNS gate over fake resolver, metadata and unit answers.

    Only `run` is faked: the addresses go through the real `resolved_addresses`, so the
    IPv4/IPv6 split and the dedupe are the code under test rather than the fake.
    """
    module = runpy.run_path(str(OPS))
    dns = module["verify_public_dns"]
    probes = []

    def fake_run(cmd, cwd=None, timeout=180, extra_env=None):
        if cmd[0] == "curl":
            return (0, VM + "\n", "")
        if cmd[0].endswith("systemctl"):
            return (0 if tunnel == "active" else 3, tunnel + "\n", "")
        if cmd[0] == "getent":
            query, host = cmd[1], cmd[2]
            found = answers.get((query, host), [])
            if not found:
                return (2, "", "Name or service not known")
            return (0, "".join(f"{a}  STREAM {host}\n" for a in found), "")
        raise AssertionError("unexpected command: %r" % (cmd,))

    def fake_probe(hostname, path, expected_types, redirect_to, deadline, pin=True):
        probes.append((hostname, path, pin))
        if pin or probe_ok:
            return True, "", {"status": 200, "type": "text/html"}
        return False, "curl: (22) HTTP 502", None

    monkeypatch.setitem(dns.__globals__, "run", fake_run)
    monkeypatch.setitem(dns.__globals__, "tunnel_active", module["tunnel_active"])
    monkeypatch.setitem(dns.__globals__, "public_probe", fake_probe)
    return dns, probes


def test_a_direct_record_passes_with_the_one_answer_this_vm_publishes(monkeypatch):
    dns, _ = _gate(monkeypatch, {("ahostsv4", "quest.pixelthis.app"): [VM],
                                 ("ahostsv4", "lock.pixelthis.app"): [VM]})

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"] == {"mode": "direct", "addresses": [VM]}
    assert result["tunnel"] is False


def test_a_stale_second_answer_fails_the_record(monkeypatch, capsys):
    dns, _ = _gate(monkeypatch, {
        ("ahostsv4", "quest.pixelthis.app"): [VM, "203.0.113.9"],
        ("ahostsv4", "lock.pixelthis.app"): [VM],
    })

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    printed = capsys.readouterr().out
    assert "carries an answer this VM does not serve" in printed
    assert "203.0.113.9" in printed


def test_an_ipv6_answer_fails_a_direct_record(monkeypatch):
    dns, _ = _gate(monkeypatch, {
        ("ahostsv4", "quest.pixelthis.app"): [VM],
        ("ahostsv6", "quest.pixelthis.app"): ["2600:1900:4000:8::1"],
    })

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_record_with_no_answers_fails(monkeypatch):
    dns, _ = _gate(monkeypatch, {})

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_proxied_name_is_proven_by_its_own_public_route(monkeypatch):
    dns, probes = _gate(
        monkeypatch,
        {
            ("ahostsv4", "quest.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
            ("ahostsv4", "lock.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
        },
        tunnel="active",
    )

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"]["mode"] == "tunnel"
    assert result["hosts"]["lock.pixelthis.app"]["mode"] == "tunnel"
    # Every proof is a real-DNS request, and each host is proven on its own paths only.
    assert probes == [("lock.pixelthis.app", "/lock/", False),
                      ("quest.pixelthis.app", "/", False)]


def test_a_proxied_name_with_the_tunnel_stopped_fails(monkeypatch):
    dns, probes = _gate(
        monkeypatch,
        {("ahostsv4", "quest.pixelthis.app"): ["104.21.5.9"]},
        tunnel="inactive",
    )

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    assert probes == []


def test_a_tunnel_serving_another_origin_fails(monkeypatch):
    dns, probes = _gate(
        monkeypatch,
        {
            ("ahostsv4", "quest.pixelthis.app"): ["104.21.5.9"],
            ("ahostsv4", "lock.pixelthis.app"): ["104.21.5.9"],
        },
        tunnel="active",
        probe_ok=False,
    )

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    assert probes == [("lock.pixelthis.app", "/lock/", False)]


def test_tunnel_active_reads_the_unit_state_not_the_exit_status_alone(monkeypatch):
    module = runpy.run_path(str(OPS))
    state = {"rc": 0, "stdout": "active\n"}

    def fake_run(cmd, cwd=None, timeout=180, extra_env=None):
        assert cmd[-1] == module["TUNNEL_UNIT"]
        return state["rc"], state["stdout"], ""

    tunnel_active = module["tunnel_active"]
    monkeypatch.setitem(tunnel_active.__globals__, "run", fake_run)

    assert tunnel_active() is True
    state.update(rc=3, stdout="inactive\n")
    assert tunnel_active() is False
    # systemd answers `is-active` for a unit that is still starting, which is not a proof
    # that the public path works yet.
    state.update(rc=0, stdout="activating\n")
    assert tunnel_active() is False
