"""Container hardening invariants for the production compose file (DIP-191).

The scanner parses every uploaded file, so it runs with the same posture as the API: an
immutable root filesystem, no capabilities beyond what its own entrypoint needs, and a
network only the API joins. These tests read the compose file the deploy actually uses, so
a later edit that loosens one of those properties fails here instead of on the host.
"""

import re
from pathlib import Path

import pytest
import yaml


REPO = Path(__file__).resolve().parents[2]
COMPOSE = REPO / "deployment/compose.yaml"
DIGEST = re.compile(r"@sha256:[0-9a-f]{64}$")
# The upstream entrypoint chowns then chmods /run/clamav (CHOWN + FOWNER), chowns the
# signature volume (CHOWN), and the daemons drop to the clamav user themselves (SETUID + SETGID).
ALLOWED_SCANNER_CAPS = {"CHOWN", "FOWNER", "SETGID", "SETUID"}


@pytest.fixture(scope="module")
def compose():
    return yaml.safe_load(COMPOSE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def scanner(compose):
    return compose["services"]["clamav"]


def _tmpfs_targets(service):
    targets = set()
    for entry in service.get("tmpfs", []) or []:
        if isinstance(entry, str):
            targets.add(entry.split(":", 1)[0])
        elif isinstance(entry, dict):
            targets.add(entry["target"])
    return targets


def test_every_service_image_is_pinned_by_digest(compose):
    unpinned = {
        name: service["image"]
        for name, service in compose["services"].items()
        if not DIGEST.search(service["image"])
    }
    assert unpinned == {}, "every image must pin a digest; Dependabot bumps them"


def test_the_scanner_filesystem_is_read_only_with_writable_runtime_paths(scanner):
    assert scanner.get("read_only") is True
    assert _tmpfs_targets(scanner) == {"/tmp", "/run", "/var/log/clamav"}


def test_the_scanner_drops_every_capability_it_does_not_need(scanner):
    assert scanner["cap_drop"] == ["ALL"]
    assert set(scanner.get("cap_add", [])) == ALLOWED_SCANNER_CAPS


def test_the_scanner_cannot_gain_privileges(scanner):
    assert "no-new-privileges:true" in scanner.get("security_opt", [])


@pytest.mark.parametrize("escape", ["privileged", "pid", "network_mode", "userns_mode"])
def test_no_service_uses_a_container_escape_hatch(compose, escape):
    offenders = {
        name: service[escape]
        for name, service in compose["services"].items()
        if escape in service
    }
    assert offenders == {}


def test_only_the_api_can_reach_the_scanner(compose):
    services = compose["services"]
    scanner_networks = set(services["clamav"]["networks"])
    assert scanner_networks == {"clamnet"}
    assert "clamnet" in compose["networks"]
    for name, service in services.items():
        if name in {"clamav", "api"}:
            continue
        assert "clamnet" not in set(service.get("networks", [])), (
            f"{name} must not join the scanner network"
        )
    assert "clamnet" in set(services["api"]["networks"])
    assert "ports" not in services["clamav"]
    assert services["clamav"]["expose"] == ["3310"]


def test_the_api_scans_through_the_service_name_it_joins(compose):
    configured = compose["services"]["api"]["environment"]["DQ_CLAMD_HOST"]
    default = re.search(r":-([^}]+)\}$", configured)
    assert default, f"DQ_CLAMD_HOST carries a default: {configured}"
    name = default.group(1)
    assert name in compose["services"], "the default scanner host names a compose service"
    assert "clamnet" in set(compose["services"][name]["networks"]), "the scanner is reachable on the API's network"
    assert compose["services"]["clamav"]["environment"]["CLAMAV_NO_MILTERD"] == "true"
