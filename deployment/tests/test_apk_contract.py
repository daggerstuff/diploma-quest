"""The publish gate must fail when the shipped APK cannot satisfy the server's registration fields."""

import importlib.util
import subprocess
import sys
import zipfile
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[2]
MODULE_PATH = REPO / "deployment" / "apk_contract.py"
WORKFLOW = REPO / ".github" / "workflows" / "android-publish.yml"

_spec = importlib.util.spec_from_file_location("apk_contract", MODULE_PATH)
assert _spec is not None and _spec.loader is not None
apk_contract = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(apk_contract)

RESOLVE_STEP = "Resolve candidate commit"
CHECKOUT_STEP = "Check out the publisher"
CONTRACT_STEP = "Check APK registration contract"
PUBLISH_STEP = "Validate signed artifact and atomically publish"


def _required_fields() -> list[str]:
    return apk_contract.required_registration_fields((REPO / "server" / "server.mjs").read_text(encoding="utf-8"))


def _write_apk(path: Path, strings: list[str]) -> Path:
    """A minimal APK: one classes.dex entry whose DEX string runs are exactly `strings`."""
    payload = b"dex\n035\x00"
    for string in strings:
        payload += b"\x00" + string.encode("ascii") + b"\x00"
    with zipfile.ZipFile(path, "w") as apk:
        apk.writestr("classes.dex", payload)
    return path


def _run_checker(apk: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(REPO / "deployment" / "apk_contract.py"), "--apk", str(apk), "--server", str(REPO / "server" / "server.mjs")],
        capture_output=True,
        text=True,
    )


def test_live_source_derives_exactly_the_validation_preamble() -> None:
    """Derived from the live server source: required means the handler throws before the tx body.

    name is read inside the transaction body with a default (String(b.name||'Player One')), so
    it must not be required. If the handler ever starts throwing on a new field, this exact
    list changes and the review is forced.
    """
    assert _required_fields() == ["username", "password", "invite", "acceptPolicy"]


def test_transaction_body_reads_are_not_required() -> None:
    server = (
        "if(req.method==='POST'&&pathname==='/api/register'){"
        "const b=JSON.parse(await read(req));"
        "if(typeof b.username!=='string')throw 400;"
        "if(b.acceptPolicy!==true)throw 403;"
        "return tx(()=>{const n=String(b.nickname||'x');return{n}});"
        "}"
    )

    assert apk_contract.required_registration_fields(server) == ["username", "acceptPolicy"]


def test_comments_are_not_scanned_as_code() -> None:
    """A // or /* */ inside the branch is documentation, not a field reference.

    The 'a//b' literal proves string-awareness: a // inside a string is not a comment, so the
    b.token and b.invite reads after it must still be collected.
    """
    server = (
        "if(req.method==='POST'&&pathname==='/api/register'){"
        "\n// b.ghost is client-side only"
        "\n/* b.phantom too */"
        "\nconst b=await body(req);"
        "\nif(b.token!=='a//b')throw 400;"
        "\nif(b.invite)throw 409;"
        "\nreturn tx(()=>1);"
        "\n}"
    )

    assert apk_contract.required_registration_fields(server) == ["token", "invite"]


def test_substring_is_not_field_membership(tmp_path: Path) -> None:
    """The APK strings are a set: 'username' must not satisfy a required 'name' field."""
    apk = _write_apk(tmp_path / "substring.apk", ["username", "password", "invite", "acceptPolicy"])

    assert apk_contract.missing_fields(str(apk), ["name"]) == ["name"]
    assert apk_contract.missing_fields(str(apk), ["username"]) == []


def test_fixture_apk_without_accept_policy_fails_and_names_it(tmp_path: Path) -> None:
    apk = _write_apk(tmp_path / "no-policy.apk", [field for field in _required_fields() if field != "acceptPolicy"])

    result = _run_checker(apk)

    assert result.returncode == 1
    assert "missing registration field: acceptPolicy" in result.stdout
    for field in _required_fields():
        if field != "acceptPolicy":
            assert "missing registration field: " + field not in result.stdout


def test_fixture_apk_with_accept_policy_passes(tmp_path: Path) -> None:
    apk = _write_apk(tmp_path / "with-policy.apk", _required_fields())

    result = _run_checker(apk)

    assert result.returncode == 0
    assert result.stdout.startswith("contract ok: ")
    for field in _required_fields():
        assert field in result.stdout


def test_publish_workflow_checks_contract_before_publication() -> None:
    """The job must resolve the candidate, check out the publisher, gate the bytes, then publish.

    The gate runs the checker and server source from the publisher's own ref - the current
    server that will serve the APK - so a release built before the gate existed can still be
    checked, and the contract never regresses to whatever the candidate commit shipped. The
    gate reports the checked digest through $GITHUB_OUTPUT and the publish step re-checks it
    before its first write, so a byte swap between the two steps fails the job.
    """
    job = yaml.safe_load(WORKFLOW.read_text())["jobs"]["publish"]
    steps = job["steps"]
    named = {step["name"]: index for index, step in enumerate(steps) if "name" in step}

    for step_name in (RESOLVE_STEP, CHECKOUT_STEP, CONTRACT_STEP, PUBLISH_STEP):
        assert step_name in named
    # The contract step needs both inputs: the resolved candidate (APK bytes) and the
    # publisher checkout (checker + server source). Publication must stay last.
    assert named[RESOLVE_STEP] < named[CONTRACT_STEP] < named[PUBLISH_STEP]
    assert named[CHECKOUT_STEP] < named[CONTRACT_STEP]

    checkout = steps[named[CHECKOUT_STEP]]
    assert checkout["uses"].startswith("actions/checkout@")
    assert checkout["with"]["persist-credentials"] is False
    # No ref: the checkout is the publisher's own ref (master at publish time), not the
    # candidate commit - a pre-gate release has no checker file, and the contract is the
    # current server's. Only the APK bytes come from the candidate.
    assert "ref" not in checkout.get("with", {})

    contract = steps[named[CONTRACT_STEP]]
    assert contract["if"] == "github.event_name != 'push'"
    assert contract["env"]["CANDIDATE_SHA"] == "${{ steps.resolve.outputs.sha }}"
    assert contract["env"]["CANDIDATE_RUN"] == "${{ steps.resolve.outputs.run_id }}"
    assert "--server" in contract["run"] and "apk_contract" in contract["run"]
    assert "GITHUB_OUTPUT" in contract["run"] and "apk_sha256" in contract["run"]

    publishing = steps[named[PUBLISH_STEP]]
    assert publishing["env"]["EXPECTED_APK_SHA256"] == "${{ steps.contract.outputs.apk_sha256 }}"
    script = publishing["run"]
    digest_check = script.index("EXPECTED_APK_SHA256")
    first_write = script.index("atomic_write('")
    assert 0 < digest_check < first_write


def test_oversized_dex_entry_is_refused_before_reading(tmp_path: Path) -> None:
    apk = tmp_path / "bomb.apk"
    with zipfile.ZipFile(apk, "w", zipfile.ZIP_DEFLATED) as zipped:
        zipped.writestr("classes.dex", b"\x00" * (apk_contract._MAX_DEX_BYTES + 1))
    try:
        apk_contract.apk_strings(str(apk))
    except ValueError as exc:
        assert "dex entry too large" in str(exc)
    else:
        raise AssertionError("an oversized dex entry must be refused")
