"""Guard the Bitbucket Pipelines attestation file.

`bitbucket-pipelines.yml` sits outside `.github/workflows`, so neither
`scripts/check_docs_truth.py` nor `deployment/tests/test_workflow_runner_guard.py`
parses it. This test carries the invariants that keep the second CI line honest:
the runner image is digest-pinned, the custom pipeline runs the attestation script
from the checkout, and no secret or repository write is configured.
"""

import re
from pathlib import Path

import yaml

REPO = Path(__file__).resolve().parents[2]
PIPELINE = REPO / "bitbucket-pipelines.yml"
SCRIPT = REPO / "scripts" / "attest_public_surface.py"
ALLOWED_TOP_LEVEL = {"image", "pipelines"}
ALLOWED_STEP_KEYS = {"name", "script", "clone"}
IMAGE_RE = re.compile(r"^[^@\s]+@sha256:([0-9a-f]{64})$")


def _doc():
    return yaml.safe_load(PIPELINE.read_text(encoding="utf-8"))


def test_attestation_script_exists():
    assert SCRIPT.is_file()


def test_runner_image_is_digest_pinned():
    image = _doc()["image"]
    assert IMAGE_RE.fullmatch(image), f"runner image must be <name>@sha256:<64 hex>, got {image!r}"


def test_public_attestation_pipeline_runs_the_script():
    steps = _doc()["pipelines"]["custom"]["public-attestation"]
    scripts = [line.strip() for step in steps for line in step["step"]["script"]]
    assert "python3 scripts/attest_public_surface.py" in scripts


def test_pipeline_holds_no_secrets():
    doc = _doc()
    assert set(doc) <= ALLOWED_TOP_LEVEL, f"unexpected top-level keys: {set(doc) - ALLOWED_TOP_LEVEL}"
    for step in doc["pipelines"]["custom"]["public-attestation"]:
        assert set(step["step"]) <= ALLOWED_STEP_KEYS, f"unexpected step keys: {set(step['step'])}"
    text = PIPELINE.read_text(encoding="utf-8")
    for marker in ("$", "BITBUCKET_", "SECRET", "TOKEN", "variables", "definitions"):
        assert marker not in text, f"the attestation pipeline must not reference {marker!r}"


def test_attestation_script_has_no_write_operations():
    source = SCRIPT.read_text(encoding="utf-8")
    for marker in ("os.remove", "shutil.rmtree", "write_text", "write_bytes"):
        assert marker not in source, f"attestation script must stay read-only: {marker}"
