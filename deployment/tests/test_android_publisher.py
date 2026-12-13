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
@pytest.mark.parametrize("candidate_kind", ["valid", "foreign-signed", "certificate-forgery", "payload-tamper", "manifest-signature-invalid"])
@pytest.mark.parametrize("local_route_wrong", [True, False])
@pytest.mark.parametrize("automatic_selection", [True, False])
def test_host_local_route_must_serve_candidate_before_latest_changes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    local_route_wrong: bool,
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
        zipped.writestr("release-manifest.bundle.json", b"{}")
    archive_bytes = archive.getvalue()
    run = {"id": 7, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    # A newer run that has not succeeded must be skipped by the publisher's own filter.
    newer_failed = {**run, "id": 9, "head_sha": "d" * 40, "conclusion": "failure"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"

    fixtures = {
        api + "/actions/workflows/signed-release.yml/runs?branch=master&per_page=20": {"workflow_runs": [newer_failed, run]},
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
        if command[0] == "cosign":
            # A substituted manifest cannot carry a valid keyless signature, so cosign
            # verify-blob exits nonzero; the real signature check happens inside cosign.
            if candidate_kind == "manifest-signature-invalid":
                raise subprocess.CalledProcessError(1, "cosign", stderr=b"signature verification failed")
            return b""
        if "%{http_code}" in command:
            return b"403" if local_route_wrong else b"200"
        name = PosixPath(urllib.parse.urlparse(command[-1]).path).name
        if local_route_wrong:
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
        (candidate / "release-manifest.bundle.json").write_bytes(b"{}")

    workflow = Path(__file__).resolve().parents[2] / ".github/workflows/android-publish.yml"
    steps = yaml.safe_load(workflow.read_text())["jobs"]["publish"]["steps"]
    resolving = next(step for step in steps if step.get("name") == "Resolve candidate commit")
    publishing = next(step for step in steps if step.get("name") == "Validate signed artifact and atomically publish")
    script = publishing["run"]
    code = script.split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "publisher.py"
    script_file.write_text(code)
    resolve_code = resolving["run"].split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    resolve_file = tmp_path / "resolver.py"
    resolve_file.write_text(resolve_code)
    # The bytes the publish step will take. The staged directory exists whenever `staged or
    # both_sources` and the publisher prefers it, and the artifact copy is the same `apk`
    # otherwise - so it is `apk` in every case; the padded artifact copy must never win.
    expected_apk = apk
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
        # Run the job's first step for real, then hand its outputs to the publisher the way
        # $GITHUB_OUTPUT would: on automatic selection the resolve step queries the API.
        resolve_output = tmp_path / "resolve-output.txt"
        runtime.setenv("GITHUB_OUTPUT", str(resolve_output))
        runpy.run_path(str(resolve_file), run_name="__main__")
        resolved = dict(line.split("=", 1) for line in resolve_output.read_text().splitlines())
        runtime.setenv("EXPECTED_SHA", resolved["sha"])
        runtime.setenv("EXPECTED_RUN", resolved["run_id"])
        runtime.setenv("EXPECTED_APK_SHA256", hashlib.sha256(expected_apk).hexdigest())
        if local_route_wrong or candidate_kind != "valid":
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
        elif candidate_kind == "manifest-signature-invalid":
            assert "manifest signature does not verify" in reason
        elif candidate_kind == "foreign-signed":
            assert re.search("(?i)certificate|signature|signer", reason)
        else:
            assert re.search("(?i)public", reason)
    else:
        assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == apk
        assert json.loads((tmp_path / "release.json").read_text())["sha256"] == digest


def test_publish_refuses_candidate_that_changed_after_the_gate(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A byte swap between the contract gate and publication must fail before any write."""
    sha = "a" * 40
    trusted = "b" * 40
    pin = PRODUCTION.pin
    apk = signed_apk(PRODUCTION)
    before = b"previous installer"
    (tmp_path / "diploma-quest-latest.apk").write_bytes(before)
    manifest = {
        "commit": sha,
        "run_id": "7",
        "apk_sha256": hashlib.sha256(apk).hexdigest(),
        "certificate_sha256": pin,
        "version_code": 14,
        "version_name": "0.3.11",
    }
    run = {"id": 7, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"
    fixtures = {
        api + "/actions/workflows/signed-release.yml/runs?branch=master&per_page=20": {"workflow_runs": [run]},
        api + "/actions/workflows/android-emulator-selfhosted.yml/runs?head_sha=" + sha + "&per_page=20": {"workflow_runs": [run]},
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
        url = request.full_url if isinstance(request, urllib.request.Request) else request
        return io.BytesIO(json.dumps(fixtures[url]).encode())

    def public_bytes(command: list[str], **_kwargs: object) -> bytes | str:
        raise AssertionError("publication must not fetch a served route: " + str(command))

    production = PosixPath("/opt/dq/app/repo")
    apk_directories = (
        str(production / "server/public/apk"),
        str(production / "diploma-quest-v3/public/apk"),
    )

    def publication_path(value: str) -> Path:
        candidate = PosixPath(value)
        if value in apk_directories:
            return tmp_path
        if candidate.is_relative_to(production):
            return tmp_path / candidate.relative_to(production)
        if value == "/var/lib/diploma-quest/release-candidates":
            return tmp_path / "release-candidates"
        return candidate

    staged = tmp_path / "release-candidates" / sha / "7"
    staged.mkdir(parents=True)
    (staged / "diploma-quest-release.apk").write_bytes(apk)
    (staged / "release-manifest.json").write_text(json.dumps(manifest))
    (staged / "release-manifest.bundle.json").write_bytes(b"{}")

    workflow = Path(__file__).resolve().parents[2] / ".github/workflows/android-publish.yml"
    steps = yaml.safe_load(workflow.read_text())["jobs"]["publish"]["steps"]
    publishing = next(step for step in steps if step.get("name") == "Validate signed artifact and atomically publish")
    code = publishing["run"].split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "publisher.py"
    script_file.write_text(code)
    monkeypatch.setenv("GH_TOKEN", "test")
    monkeypatch.setenv("GITHUB_SHA", trusted)
    monkeypatch.delenv("GITHUB_EVENT_NAME", raising=False)
    monkeypatch.setenv("EXPECTED_SHA", sha)
    monkeypatch.setenv("EXPECTED_RUN", "7")
    # The gate saw different bytes: the publisher must refuse before writing anything.
    monkeypatch.setenv("EXPECTED_APK_SHA256", hashlib.sha256(b"swapped bytes").hexdigest())
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(subprocess, "check_output", public_bytes)
        runtime.setattr(pathlib, "Path", publication_path)
        with pytest.raises(SystemExit) as stopped:
            runpy.run_path(str(script_file), run_name="__main__")
    reason = str(stopped.value.code)
    assert "contract gate" in reason
    assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == before
    assert not (tmp_path / "release.json").exists()
    assert not (tmp_path / ("diploma-quest-signed-" + sha[:12] + ".apk")).exists()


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
    installer, noticing = job["steps"][0], job["steps"][-1]
    publishing = next(step for step in job["steps"] if step.get("name") == "Validate signed artifact and atomically publish")
    assert installer["if"] == "github.event_name != 'push'"
    assert "cosign-installer" in installer["uses"]
    assert publishing["if"] == "github.event_name != 'push'"
    assert noticing["if"] == "github.event_name == 'push'"
    assert "::notice::" in noticing["run"]
    # The notice step must stay after the publisher, which the other test finds by name.
    assert "verify_bytes" in publishing["run"]
    assert job["steps"].index(noticing) > job["steps"].index(publishing)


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
    noticing = next(step for step in publisher["jobs"]["publish"]["steps"] if step.get("if") == "github.event_name == 'push'")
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


def _run_publisher_with_public_probe(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    public_status: str,
    public_body: bytes,
) -> tuple[str | None, Path, bytes, bytes]:
    sha = "a" * 40
    trusted = "b" * 40
    pin = PRODUCTION.pin
    apk = signed_apk(PRODUCTION)
    before = b"previous installer"
    (tmp_path / "diploma-quest-latest.apk").write_bytes(before)
    digest = hashlib.sha256(apk).hexdigest()
    manifest = {
        "commit": sha,
        "run_id": "7",
        "apk_sha256": digest,
        "certificate_sha256": pin,
        "version_code": 14,
        "version_name": "0.3.11",
    }
    run = {"id": 7, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"
    fixtures = {
        api + "/actions/workflows/signed-release.yml/runs?branch=master&per_page=20": {"workflow_runs": [run]},
        api + "/actions/workflows/android-emulator-selfhosted.yml/runs?head_sha=" + sha + "&per_page=20": {"workflow_runs": [run]},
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
        url = request.full_url if isinstance(request, urllib.request.Request) else request
        return io.BytesIO(json.dumps(fixtures[url]).encode())

    def served(command: list[str], **_kwargs: object) -> bytes | str:
        if command[0] == "cosign":
            return b""
        if "%{http_code}" in command:
            return public_status.encode()
        name = PosixPath(urllib.parse.urlparse(command[-1]).path).name
        if "quest.pixelthis.app" in command[-1]:
            return public_body
        return (tmp_path / name).read_bytes()

    production = PosixPath("/opt/dq/app/repo")
    apk_directories = (
        str(production / "server/public/apk"),
        str(production / "diploma-quest-v3/public/apk"),
    )

    def publication_path(value: str) -> Path:
        candidate = PosixPath(value)
        if value in apk_directories:
            return tmp_path
        if candidate.is_relative_to(production):
            return tmp_path / candidate.relative_to(production)
        if value == "/var/lib/diploma-quest/release-candidates":
            return tmp_path / "release-candidates"
        return candidate

    staged = tmp_path / "release-candidates" / sha / "7"
    staged.mkdir(parents=True)
    (staged / "diploma-quest-release.apk").write_bytes(apk)
    (staged / "release-manifest.json").write_text(json.dumps(manifest))
    (staged / "release-manifest.bundle.json").write_bytes(b"{}")

    workflow = Path(__file__).resolve().parents[2] / ".github/workflows/android-publish.yml"
    steps = yaml.safe_load(workflow.read_text())["jobs"]["publish"]["steps"]
    publishing = next(step for step in steps if step.get("name") == "Validate signed artifact and atomically publish")
    code = publishing["run"].split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "publisher.py"
    script_file.write_text(code)
    monkeypatch.setenv("GH_TOKEN", "test")
    monkeypatch.setenv("GITHUB_SHA", trusted)
    monkeypatch.delenv("GITHUB_EVENT_NAME", raising=False)
    monkeypatch.setenv("EXPECTED_SHA", sha)
    monkeypatch.setenv("EXPECTED_RUN", "7")
    monkeypatch.setenv("EXPECTED_APK_SHA256", digest)
    output = tmp_path / "publish-output.txt"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(subprocess, "check_output", served)
        runtime.setattr(pathlib, "Path", publication_path)
        try:
            runpy.run_path(str(script_file), run_name="__main__")
            reason = None
        except SystemExit as stopped:
            reason = str(stopped.code)
    return reason, output, apk, before


def test_public_challenge_alerts_without_blocking_publication(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    reason, output, apk, _before = _run_publisher_with_public_probe(tmp_path, monkeypatch, "403", b"")
    assert reason is None
    assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == apk
    assert "public_status=403" in output.read_text()


def test_public_byte_mismatch_fails_after_local_publication(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    reason, _output, apk, _before = _run_publisher_with_public_probe(
        tmp_path, monkeypatch, "200", b"stale edge bytes"
    )
    assert reason is not None and "Public APK does not match" in reason
    assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == apk


