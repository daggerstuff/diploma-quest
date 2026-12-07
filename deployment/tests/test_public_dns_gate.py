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


def _gate(monkeypatch, answers, tunnel="inactive", probe_ok=True, resolver_rc=0, dig_missing=False,
          edge_headers="", instance: str | None = "0123456789abcdef", edge_instance_value=None,
          emits=True):
    """Run the DNS gate over fake resolver, metadata and unit answers.

    Only `run` is faked: the answers go through the real `resolved_addresses`, so the
    family split and the dedupe are the code under test rather than the fake.
    """
    module = runpy.run_path(str(OPS))
    dns = module["verify_public_dns"]
    probes = []

    def fake_run(cmd, cwd=None, timeout=180, extra_env=None):
        if cmd[0] == "curl":
            # -I is the edge probe; anything else is the metadata address lookup.
            if "-I" in cmd:
                return (0, edge_headers, "")
            return (0, VM + "\n", "")
        if cmd[0].endswith("systemctl"):
            return (0 if tunnel == "active" else 3, tunnel + "\n", "")
        if cmd[0] == "dig":
            assert cmd[1:4] == ["+short", "+time=5", "+tries=1"], cmd
            host, family = cmd[4], cmd[5]
            if dig_missing:
                raise FileNotFoundError(2, "No such file or directory", "dig")
            if resolver_rc != 0:
                return (resolver_rc, "", ";; communications error")
            found = answers.get((family, host), [])
            return (0, "".join(f"{a}\n" for a in found), "")
        raise AssertionError("unexpected command: %r" % (cmd,))

    def fake_probe(hostname, path, expected_types, redirect_to, deadline, pin=True):
        probes.append((hostname, path, pin))
        if pin or probe_ok:
            return True, "", {"status": 200, "type": "text/html"}
        return False, "curl: (22) HTTP 502", None

    monkeypatch.setitem(dns.__globals__, "run", fake_run)
    monkeypatch.setitem(dns.__globals__, "tunnel_active", module["tunnel_active"])
    monkeypatch.setitem(dns.__globals__, "public_probe", fake_probe)
    # The instance binding: the local id comes from the data volume, the edge one from the
    # header the public response carries. Default: the edge reaches this origin.
    monkeypatch.setitem(dns.__globals__, "origin_instance", lambda: instance)
    monkeypatch.setitem(dns.__globals__, "edge_instance",
                        lambda host: instance if edge_instance_value is None else edge_instance_value)
    # The snapshot check is file I/O; the tests that care about it pass emits= explicitly.
    monkeypatch.setitem(dns.__globals__, "emits_instance", lambda sha: emits)
    return dns, probes


def test_a_direct_record_passes_with_the_one_answer_this_vm_publishes(monkeypatch):
    dns, _ = _gate(monkeypatch, {("A", "quest.pixelthis.app"): [VM],
                                 ("A", "lock.pixelthis.app"): [VM]})

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"] == {"mode": "direct", "addresses": [VM]}
    assert result["tunnel"] is False


def test_a_stale_second_answer_fails_the_record(monkeypatch, capsys):
    dns, _ = _gate(monkeypatch, {
        ("A", "quest.pixelthis.app"): [VM, "203.0.113.9"],
        ("A", "lock.pixelthis.app"): [VM],
    })

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    printed = capsys.readouterr().out
    assert "carries an answer this VM does not serve" in printed
    assert "203.0.113.9" in printed


def test_an_ipv6_answer_fails_a_direct_record(monkeypatch):
    dns, _ = _gate(monkeypatch, {
        ("A", "quest.pixelthis.app"): [VM],
        ("AAAA", "quest.pixelthis.app"): ["2600:1900:4000:8::1"],
    })

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_mapped_ipv6_answer_is_not_a_clean_record(monkeypatch):
    """A `::ffff:` answer is not IPv6 the VM serves, and it is still an answer."""
    dns, _ = _gate(monkeypatch, {
        ("A", "quest.pixelthis.app"): [VM],
        ("AAAA", "quest.pixelthis.app"): ["::ffff:34.68.2.7"],
    })

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_record_with_no_answers_fails(monkeypatch):
    dns, _ = _gate(monkeypatch, {})

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_resolver_that_does_not_answer_fails_the_deploy(monkeypatch, capsys):
    """Silence is not agreement: a SERVFAIL or timeout must not read as "no record"."""
    dns, _ = _gate(monkeypatch, {}, resolver_rc=9)

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    assert "the resolver did not answer for this record" in capsys.readouterr().out


def test_a_host_without_dig_fails_the_deploy_instead_of_passing_blind(monkeypatch, capsys):
    dns, _ = _gate(monkeypatch, {("A", "quest.pixelthis.app"): [VM]}, dig_missing=True)

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7
    assert "the resolver did not answer for this record" in capsys.readouterr().out


def test_a_proxied_name_is_proven_by_its_own_public_route(monkeypatch):
    dns, probes = _gate(
        monkeypatch,
        {
            ("A", "quest.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
            ("A", "lock.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
        },
        tunnel="active",
    )

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"]["mode"] == "tunnel"
    assert result["hosts"]["lock.pixelthis.app"]["mode"] == "tunnel"
    # Every proof is a real-DNS request, and each host is proven on its own paths only.
    assert probes == [("lock.pixelthis.app", "/lock/", False),
                      ("quest.pixelthis.app", "/", False)]


def test_a_proxied_origin_is_proven_by_the_edge_itself(monkeypatch):
    # Orange-clouded A record, no tunnel: the answers are edge addresses, so the mode is
    # proven by the edge's own cf-ray header plus the unpinned route probes.
    dns, probes = _gate(
        monkeypatch,
        {
            ("A", "quest.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
            ("A", "lock.pixelthis.app"): ["104.21.5.9", "172.67.1.2"],
        },
        tunnel="inactive",
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\nserver: cloudflare\r\n",
    )

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"]["mode"] == "proxied"
    assert result["hosts"]["lock.pixelthis.app"]["mode"] == "proxied"
    assert result["hosts"]["quest.pixelthis.app"]["instance"] == "0123456789abcdef"
    assert probes == [("lock.pixelthis.app", "/lock/", False),
                      ("quest.pixelthis.app", "/", False)]


def test_the_edge_must_reach_this_origins_data_volume(monkeypatch):
    # Every route answers 200 through the edge, but the response names another instance:
    # the record points at a stale copy of the app, which must fail the deploy.
    dns, _ = _gate(
        monkeypatch,
        {("A", "quest.pixelthis.app"): ["104.21.5.9"],
         ("A", "lock.pixelthis.app"): ["104.21.5.9"]},
        tunnel="inactive",
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\n",
        edge_instance_value="ffffffffffffffff",
    )

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_rollback_to_a_release_without_the_header_still_deploys(monkeypatch):
    # Rolling back to a release that predates X-DQ-Instance: the edge is reached, the release
    # simply cannot prove it, so the binding is skipped for that snapshot rather than failing.
    dns, probes = _gate(
        monkeypatch,
        {("A", "quest.pixelthis.app"): ["104.21.5.9"],
         ("A", "lock.pixelthis.app"): ["104.21.5.9"]},
        tunnel="inactive",
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\n",
        emits=False,
    )

    result = dns(HOSTS, PATHS, 1000.0, "b" * 40)

    assert result["hosts"]["quest.pixelthis.app"]["mode"] == "proxied"
    assert result["hosts"]["quest.pixelthis.app"]["instance"] == "not emitted by this release"
    assert probes == [("lock.pixelthis.app", "/lock/", False),
                      ("quest.pixelthis.app", "/", False)]


def test_a_proxied_origin_without_an_instance_id_fails(monkeypatch):
    dns, _ = _gate(
        monkeypatch,
        {("A", "quest.pixelthis.app"): ["104.21.5.9"],
         ("A", "lock.pixelthis.app"): ["104.21.5.9"]},
        tunnel="inactive",
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\n",
        instance=None,
        edge_instance_value=None,
    )

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_proxied_origin_may_carry_cloudflares_synthetic_aaaa(monkeypatch):
    # Cloudflare publishes AAAA answers for a proxied hostname even when the origin is IPv4,
    # so an IPv6 answer must not be read as the stale-record signal it is for a direct record.
    dns, probes = _gate(
        monkeypatch,
        {
            ("A", "quest.pixelthis.app"): ["104.21.5.9"],
            ("AAAA", "quest.pixelthis.app"): ["2606:4700::6815:509"],
            ("A", "lock.pixelthis.app"): ["104.21.5.9"],
            ("AAAA", "lock.pixelthis.app"): ["2606:4700::6815:509"],
        },
        tunnel="inactive",
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\n",
    )

    result = dns(HOSTS, PATHS, 1000.0)

    assert result["hosts"]["quest.pixelthis.app"]["mode"] == "proxied"
    assert result["hosts"]["lock.pixelthis.app"]["mode"] == "proxied"
    assert probes == [("lock.pixelthis.app", "/lock/", False),
                      ("quest.pixelthis.app", "/", False)]


def test_a_proxied_origin_whose_edge_cannot_reach_it_fails(monkeypatch):
    dns, _ = _gate(
        monkeypatch,
        {("A", "quest.pixelthis.app"): ["104.21.5.9"]},
        tunnel="inactive",
        probe_ok=False,
        edge_headers="HTTP/2 200\r\ncf-ray: 8f2c1d4e9b7a1234-ORD\r\n",
    )

    with pytest.raises(SystemExit) as exc:
        dns(HOSTS, PATHS, 1000.0)

    assert exc.value.code == 7


def test_a_proxied_name_without_the_edge_header_still_fails(monkeypatch):
    dns, probes = _gate(
        monkeypatch,
        {("A", "quest.pixelthis.app"): ["104.21.5.9"]},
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
            ("A", "quest.pixelthis.app"): ["104.21.5.9"],
            ("A", "lock.pixelthis.app"): ["104.21.5.9"],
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
