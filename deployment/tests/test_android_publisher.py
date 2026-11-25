import base64
import email.message
import hashlib
import io
import json
import pathlib
import runpy
import struct
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path, PosixPath
from typing import NoReturn, assert_never

import pytest
import yaml


def signed_apk(certificate: bytes, pad: bytes = b"") -> bytes:
    signed_data = struct.pack("<I", 0)
    signed_data += struct.pack("<I", 4 + len(certificate)) + struct.pack("<I", len(certificate)) + certificate
    signed_data += struct.pack("<I", 0)
    signer_body = struct.pack("<I", len(signed_data)) + signed_data
    signer_body += struct.pack("<I", 0) + struct.pack("<I", 0)
    signer = struct.pack("<I", len(signer_body)) + signer_body
    value = struct.pack("<I", len(signer)) + signer
    pair = struct.pack("<Q", 4 + len(value)) + struct.pack("<I", 0x7109871A) + value
    if pad:
        pair += struct.pack("<Q", 4 + len(pad)) + struct.pack("<I", 0x42726577) + pad
    size = len(pair) + 8 + 16
    block = struct.pack("<Q", size) + pair + struct.pack("<Q", size) + b"APK Sig Block 42"
    central_directory = b"PK\x01\x02" + b"\x00" * 40
    eocd = b"PK\x05\x06" + b"\x00" * 8 + struct.pack("<II", len(central_directory), len(block)) + b"\x00" * 2
    return block + central_directory + eocd


@pytest.mark.parametrize("both_sources", [True, False])
@pytest.mark.parametrize("staged", [True, False])
@pytest.mark.parametrize("wrong_certificate", [True, False])
@pytest.mark.parametrize("wrong_public_host", [True, False])
@pytest.mark.parametrize("automatic_selection", [True, False])
def test_public_origin_must_serve_candidate_before_latest_changes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    wrong_public_host: bool,
    automatic_selection: bool,
    wrong_certificate: bool,
    staged: bool,
    both_sources: bool,
) -> None:
    sha = "a" * 40
    signing_certificate = b"\x30\x03\x02\x01\x01"
    pin = hashlib.sha256(signing_certificate).hexdigest()
    apk = signed_apk(signing_certificate if not wrong_certificate else b"\x30\x03\x02\x01\x02")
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
    artifact_apk = signed_apk(signing_certificate, pad=b"artifact-copy")
    artifact_manifest = {**manifest, "apk_sha256": hashlib.sha256(artifact_apk).hexdigest()}
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as zipped:
        zipped.writestr("diploma-quest-release.apk", artifact_apk if both_sources else apk)
        zipped.writestr("release-manifest.json", json.dumps(artifact_manifest if both_sources else manifest))
    archive_bytes = archive.getvalue()
    run = {"id": 7, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    recovery_run = {**run, "id": 8, "head_sha": "c" * 40, "head_branch": "ops/recovery", "event": "workflow_dispatch"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"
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

    def public_bytes(command: list[str]) -> bytes:
        name = PosixPath(urllib.parse.urlparse(command[-1]).path).name
        if wrong_public_host:
            return before
        return (tmp_path / name).read_bytes()

    def publication_path(value: str) -> Path:
        if value in ("/opt/dq/app/repo/server/public/apk", "/opt/dq/app/repo/diploma-quest-v3/public/apk"):
            return tmp_path
        if value == "/var/lib/diploma-quest/release-candidates":
            return tmp_path / "release-candidates"
        return PosixPath(value)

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
    monkeypatch.setenv("EXPECTED_SHA", "" if automatic_selection else sha)
    monkeypatch.setenv("EXPECTED_RUN", "" if automatic_selection else "7")
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(urllib.request, "build_opener", lambda _handler: RedirectOpener())
        runtime.setattr(subprocess, "check_output", public_bytes)
        runtime.setattr(pathlib, "Path", publication_path)
        if wrong_public_host or wrong_certificate:
            with pytest.raises(SystemExit):
                runpy.run_path(str(script_file), run_name="__main__")
        else:
            runpy.run_path(str(script_file), run_name="__main__")

    published = (before if wrong_public_host or wrong_certificate else apk)
    assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == published
    if wrong_public_host or wrong_certificate:
        assert not (tmp_path / "release.json").exists()
    else:
        assert json.loads((tmp_path / "release.json").read_text())["sha256"] == digest
