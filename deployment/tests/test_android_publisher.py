import base64
import email.message
import hashlib
import io
import json
import pathlib
import re
import runpy
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PosixPath
from typing import NoReturn, assert_never

import pytest
import yaml

from apk_fixture import FOREIGN, PRODUCTION, forged_apk, signed_apk


@pytest.mark.parametrize("both_sources", [True, False])
@pytest.mark.parametrize("staged", [True, False])
@pytest.mark.parametrize("candidate_kind", ["valid", "foreign-signed", "certificate-forgery", "payload-tamper", "attestation-mismatch", "attestation-absent"])
@pytest.mark.parametrize("wrong_public_host", [True, False])
@pytest.mark.parametrize("automatic_selection", [True, False])
def test_public_origin_must_serve_candidate_before_latest_changes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    wrong_public_host: bool,
    candidate_kind: str,
    automatic_selection: bool,
    staged: bool,
    both_sources: bool,
) -> None:
    sha = "a" * 40
    trusted = "b" * 40
    pin = PRODUCTION.pin
    if candidate_kind == "foreign-signed":
        apk = signed_apk(FOREIGN)
    elif candidate_kind == "certificate-forgery":
        apk = forged_apk(PRODUCTION, FOREIGN)
    elif candidate_kind == "payload-tamper":
        apk = b"payload!" + signed_apk(PRODUCTION)[len(b"payload\n") :]
    else:
        apk = signed_apk(PRODUCTION)
    digest = hashlib.sha256(apk).hexdigest()
    before = b"previous installer"
    (tmp_path / "diploma-quest-latest.apk").write_bytes(before)
    manifest = {
        "commit": sha,
        "run_id": "7",
        "apk_sha256": digest,
        "certificate_sha256": pin,
        "version_code": 14,
        "version_name": "0.3.11",
    }
    artifact_apk = apk if candidate_kind != "valid" else signed_apk(PRODUCTION, pad=b"artifact-copy")
    artifact_manifest = {**manifest, "apk_sha256": hashlib.sha256(artifact_apk).hexdigest()}
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr("diploma-quest-release.apk", artifact_apk if both_sources else apk)
        zipped.writestr("release-manifest.json", json.dumps(artifact_manifest if both_sources else manifest))
    archive_bytes = archive.getvalue()
    run = {"id": 7, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    recovery_run = {**run, "id": 8, "head_sha": "c" * 40, "head_branch": "ops/recovery", "event": "workflow_dispatch"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"

    def predicate(run_id: int) -> dict:
        return {
            "runDetails": {"metadata": {"invocationId": f"https://github.com/daggerstuff/diploma-quest/actions/runs/{run_id}/attempts/1"}},
            "buildDefinition": {"externalParameters": {"workflow": {"repository": "https://github.com/daggerstuff/diploma-quest", "path": ".github/workflows/signed-release.yml"}}},
        }

    # The publisher verifies the attestation cryptographically through gh, then reads the run
    # binding from the verified predicate. A substituted candidate has no attestation at all
    # (gh exits nonzero) or one naming a different run.
    attested_run = 8 if candidate_kind == "attestation-mismatch" else 7
    fixtures = {
        api + "/actions/workflows/signed-release.yml/runs?status=success&per_page=1": {"workflow_runs": [recovery_run]},
        api + "/actions/workflows/signed-release.yml/runs?branch=master&status=success&per_page=1": {"workflow_runs": [run]},
        api + "/actions/workflows/android-emulator-selfhosted.yml/runs?head_sha=" + sha + "&per_page=20": {"workflow_runs": [run]},
        api + "/actions/runs/7/artifacts": {
            "artifacts": [] if (staged and not both_sources) else [{"name": "diploma-quest-production-signed", "expired": False, "archive_download_url": "https://api.github.com/artifact"}],
        },
        api + "/contents/deployment/android-signing-identity.json?ref=" + sha: {
            "content": base64.b64encode(json.dumps({"certificate_sha256": pin}).encode()).decode(),
        },
        api + "/contents/deployment/verify_apk_signature.py?ref=" + trusted: {
            "content": base64.b64encode(
                (Path(__file__).resolve().parents[2] / "deployment/verify_apk_signature.py").read_bytes()
            ).decode(),
        },
    }

    def response(request: urllib.request.Request | str, timeout: int) -> io.BytesIO:
        match request:
            case str():
                url = request
            case urllib.request.Request():
                url = request.full_url
            case unreachable:
                assert_never(unreachable)
        if url == "https://artifact.example/archive.zip":
            return io.BytesIO(archive_bytes)
        return io.BytesIO(json.dumps(fixtures[url]).encode())

    class RedirectOpener:
        def open(self, request: urllib.request.Request, timeout: int) -> NoReturn:
            headers = email.message.Message()
            headers['Location'] = 'https://artifact.example/archive.zip'
            raise urllib.error.HTTPError(
                request.full_url, 302, "redirect", headers, None,
            )

    def public_bytes(command: list[str], **_kwargs: object) -> bytes | str:
        if command[0] == "gh":
            if command[1] == "--version":
                return "gh version 2.106.0 (2026-11-25)\n"
            if candidate_kind == "attestation-absent":
                raise subprocess.CalledProcessError(1, "gh")
            verified = [{"verificationResult": {"statement": {"predicate": predicate(attested_run)}}}]
            return json.dumps(verified).encode()
        name = PosixPath(urllib.parse.urlparse(command[-1]).path).name
        if wrong_public_host:
            return before
        return (tmp_path / name).read_bytes()

    production = PosixPath("/opt/dq/app/repo")
    apk_directories = (
        str(production / "server/public/apk"),
        str(production / "diploma-quest-v3/public/apk"),
    )

    def publication_path(value: str) -> Path:
        # The publisher probes production paths to choose a layout, so the mapping covers
        # all of them: remapping only the two APK directories left the .mjs markers
        # resolving to the real tree, which raised PermissionError wherever /opt/dq is
        # present but unreadable - as on the self-hosted runner, whose build user cannot
        # stat the deployed checkout.
        candidate = PosixPath(value)
        if value in apk_directories:
            return tmp_path
        if candidate.is_relative_to(production):
            return tmp_path / candidate.relative_to(production)
        if value == "/var/lib/diploma-quest/release-candidates":
            return tmp_path / "release-candidates"
        return candidate

    if staged or both_sources:
        candidate = tmp_path / "release-candidates" / sha / "7"
        candidate.mkdir(parents=True)
        (candidate / "diploma-quest-release.apk").write_bytes(apk)
        (candidate / "release-manifest.json").write_text(json.dumps(manifest))

    workflow = Path(__file__).resolve().parents[2] / ".github/workflows/android-publish.yml"
    steps = yaml.safe_load(workflow.read_text())["jobs"]["publish"]["steps"]
    script = next(step["run"] for step in steps if "run" in step)
    code = script.split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "publisher.py"
    script_file.write_text(code)
    monkeypatch.setenv("GH_TOKEN", "test")
    monkeypatch.setenv("GITHUB_SHA", trusted)
    monkeypatch.delenv("GITHUB_EVENT_NAME", raising=False)
    monkeypatch.setenv("EXPECTED_SHA", "" if automatic_selection else sha)
    monkeypatch.setenv("EXPECTED_RUN", "" if automatic_selection else "7")
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(urllib.request, "build_opener", lambda _handler: RedirectOpener())
        runtime.setattr(subprocess, "check_output", public_bytes)
        runtime.setattr(pathlib, "Path", publication_path)
        if wrong_public_host or candidate_kind != "valid":
            with pytest.raises(SystemExit) as stopped:
                runpy.run_path(str(script_file), run_name="__main__")
            reason = str(stopped.value.code)
        else:
            runpy.run_path(str(script_file), run_name="__main__")
            reason = None

    if reason is not None:
        assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == before
        assert not (tmp_path / "release.json").exists()
        if candidate_kind in ("certificate-forgery", "payload-tamper"):
            assert "does not prove the pinned production signer" in reason
        elif candidate_kind in ("attestation-mismatch", "attestation-absent"):
            assert "build provenance attestation" in reason
        elif candidate_kind == "foreign-signed":
            assert re.search("(?i)certificate|signature|signer", reason)
        else:
            assert re.search("(?i)public", reason)
    else:
        assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == apk
        assert json.loads((tmp_path / "release.json").read_text())["sha256"] == digest


def test_a_publisher_only_push_notices_instead_of_publishing() -> None:
    """A workflow-file push has no signed candidate, so it must say so and publish nothing."""
    workflows = Path(__file__).resolve().parents[2] / ".github/workflows"
    publisher = yaml.safe_load((workflows / "android-publish.yml").read_text())
    release = yaml.safe_load((workflows / "signed-release.yml").read_text())

    # The publisher follows its own file, so such a push reaches it at all ...
    assert publisher[True]["push"]["paths"] == [".github/workflows/android-publish.yml"]
    # ... and the signed release does not, so that push builds no candidate to publish.
    assert ".github/workflows/android-publish.yml" not in release[True]["push"]["paths"]

    job = publisher["jobs"]["publish"]
    assert "github.event_name == 'push'" in job["if"]
    publishing, noticing = job["steps"]
    assert publishing["if"] == "github.event_name != 'push'"
    assert noticing["if"] == "github.event_name == 'push'"
    assert "::notice::" in noticing["run"]
    # The notice step must stay after the publisher, which the other test finds by first run step.
    assert "verify_bytes" in publishing["run"]


@pytest.mark.parametrize(
    ("changed_files", "expect_promises_publish"),
    [
        ([".github/workflows/android-publish.yml", "README.md"], False),
        ([".github/workflows/android-publish.yml", "android/app/build.gradle.kts"], True),
        ([".github/workflows/android-publish.yml"], False),
    ],
)
def test_push_notice_only_promises_publication_when_signed_release_triggers(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    changed_files: list[str],
    expect_promises_publish: bool,
) -> None:
    """Unrelated changes alongside android-publish.yml must not claim Signed release build will run."""
    workflows = Path(__file__).resolve().parents[2] / ".github/workflows"
    publisher = yaml.safe_load((workflows / "android-publish.yml").read_text())
    noticing = publisher["jobs"]["publish"]["steps"][1]
    code = noticing["run"].split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "notice.py"
    script_file.write_text(code)

    api = "https://api.github.com/repos/daggerstuff/diploma-quest"
    release_yml = (workflows / "signed-release.yml").read_bytes()
    fixtures = {
        f"{api}/compare/1111...2222": {"files": [{"filename": name} for name in changed_files]},
        f"{api}/contents/.github/workflows/signed-release.yml?ref=2222": {
            "content": base64.b64encode(release_yml).decode(),
        },
    }

    def response(request: urllib.request.Request | str, timeout: int) -> io.BytesIO:
        url = request if isinstance(request, str) else request.full_url
        return io.BytesIO(json.dumps(fixtures[url]).encode())

    monkeypatch.setenv("GH_TOKEN", "test")
    monkeypatch.setenv("RANGE_BEFORE", "1111")
    monkeypatch.setenv("RANGE_AFTER", "2222")
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runpy.run_path(str(script_file), run_name="__main__")

    output = capsys.readouterr().out
    assert "::notice::" in output
    if expect_promises_publish:
        assert "Signed release build run publishes that commit" in output
    else:
        assert "Signed release build run publishes" not in output
        assert "nothing was published" in output


