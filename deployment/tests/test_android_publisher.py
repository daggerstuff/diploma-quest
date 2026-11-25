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
@pytest.mark.parametrize("wrong_certificate", [True, False])
@pytest.mark.parametrize("forgery", ["none", "certificate", "payload"])
@pytest.mark.parametrize("wrong_public_host", [True, False])
@pytest.mark.parametrize("automatic_selection", [True, False])
def test_public_origin_must_serve_candidate_before_latest_changes(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    wrong_public_host: bool,
    forgery: str,
    automatic_selection: bool,
    wrong_certificate: bool,
    staged: bool,
    both_sources: bool,
) -> None:
    sha = "a" * 40
    pin = PRODUCTION.pin
    if wrong_certificate:
        apk = signed_apk(FOREIGN)
    elif forgery == "certificate":
        apk = forged_apk(PRODUCTION, FOREIGN)
    elif forgery == "payload":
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
    artifact_apk = apk if forgery != "none" else signed_apk(PRODUCTION, pad=b"artifact-copy")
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
        api + "/contents/deployment/verify_apk_signature.py?ref=" + sha: {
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
    monkeypatch.setenv("GITHUB_SHA", sha)
    monkeypatch.delenv("GITHUB_EVENT_NAME", raising=False)
    monkeypatch.setenv("EXPECTED_SHA", "" if automatic_selection else sha)
    monkeypatch.setenv("EXPECTED_RUN", "" if automatic_selection else "7")
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(urllib.request, "build_opener", lambda _handler: RedirectOpener())
        runtime.setattr(subprocess, "check_output", public_bytes)
        runtime.setattr(pathlib, "Path", publication_path)
        if wrong_public_host or wrong_certificate or forgery != "none":
            with pytest.raises(SystemExit) as stopped:
                runpy.run_path(str(script_file), run_name="__main__")
            reason = str(stopped.value.code)
        else:
            runpy.run_path(str(script_file), run_name="__main__")
            reason = None

    if reason is not None:
        assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == before
        assert not (tmp_path / "release.json").exists()
        if forgery != "none":
            assert "does not prove the pinned production signer" in reason
        elif wrong_certificate:
            assert re.search("(?i)certificate", reason)
        else:
            assert re.search("(?i)public", reason)
    else:
        assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == apk
        assert json.loads((tmp_path / "release.json").read_text())["sha256"] == digest


def test_workflow_file_push_without_a_candidate_passes_with_a_notice(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    sha = "b" * 40
    run = {"id": 9, "head_sha": sha, "head_branch": "master", "event": "push", "conclusion": "success"}
    api = "https://api.github.com/repos/daggerstuff/diploma-quest"
    fixtures = {
        api + "/actions/workflows/signed-release.yml/runs?status=success&per_page=1": {"workflow_runs": [run]},
        api + "/actions/workflows/signed-release.yml/runs?branch=master&status=success&per_page=1": {"workflow_runs": [run]},
        api + "/actions/workflows/android-emulator-selfhosted.yml/runs?head_sha=" + sha + "&per_page=20": {"workflow_runs": [run]},
        api + "/actions/runs/9/artifacts": {"artifacts": []},
    }

    def response(request: urllib.request.Request | str, timeout: int) -> io.BytesIO:
        match request:
            case str():
                url = request
            case urllib.request.Request():
                url = request.full_url
            case unreachable:
                assert_never(unreachable)
        return io.BytesIO(json.dumps(fixtures[url]).encode())

    def publication_path(value: str) -> Path:
        if value == "/var/lib/diploma-quest/release-candidates":
            return tmp_path / "release-candidates"
        return PosixPath(value)

    before = b"previous installer"
    (tmp_path / "diploma-quest-latest.apk").write_bytes(before)
    workflow = Path(__file__).resolve().parents[2] / ".github/workflows/android-publish.yml"
    steps = yaml.safe_load(workflow.read_text())["jobs"]["publish"]["steps"]
    script = next(step["run"] for step in steps if "run" in step)
    code = script.split("python3 - <<'PY'\n", 1)[1].split("\nPY", 1)[0]
    script_file = tmp_path / "publisher.py"
    script_file.write_text(code)
    monkeypatch.setenv("GH_TOKEN", "test")
    monkeypatch.setenv("GITHUB_SHA", sha)
    monkeypatch.setenv("GITHUB_EVENT_NAME", "push")
    monkeypatch.setenv("EXPECTED_SHA", sha)
    monkeypatch.setenv("EXPECTED_RUN", "9")
    with monkeypatch.context() as runtime:
        runtime.setattr(urllib.request, "urlopen", response)
        runtime.setattr(pathlib, "Path", publication_path)
        with pytest.raises(SystemExit) as stopped:
            runpy.run_path(str(script_file), run_name="__main__")

    assert stopped.value.code == 0
    assert "::notice::" in capsys.readouterr().out
    assert (tmp_path / "diploma-quest-latest.apk").read_bytes() == before
    assert not (tmp_path / "release.json").exists()
