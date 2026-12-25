"""Guard the Bitbucket Pipelines attestation file.

`bitbucket-pipelines.yml` sits outside `.github/workflows`, so neither
`scripts/check_docs_truth.py` nor `deployment/tests/test_workflow_runner_guard.py`
parses it. This test carries the invariants that keep the second CI line honest:
the runner image is digest-pinned, the custom pipeline runs the attestation script
from the checkout, and no secret or repository write is configured.
"""

from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
PIPELINE = REPO / "bitbucket-pipelines.yml"
SCRIPT = REPO / "scripts" / "attest_public_surface.py"


def _doc():
    return yaml.safe_load(PIPELINE.read_text(encoding="utf-8"))


def test_attestation_script_exists():
    assert SCRIPT.is_file()


def test_runner_image_is_digest_pinned():
    image = _doc()["image"]
    assert "@sha256:" in image, "the runner image must be pinned by digest"


def test_public_attestation_pipeline_runs_the_script():
    steps = _doc()["pipelines"]["custom"]["public-attestation"]
    scripts = [line for step in steps for line in step["step"]["script"]]
    assert any("scripts/attest_public_surface.py" in line for line in scripts)


def test_pipeline_holds_no_secrets():
    text = PIPELINE.read_text(encoding="utf-8")
    for marker in ("$", "BITBUCKET_", "SECRET", "TOKEN"):
        assert marker not in text, f"the attestation pipeline must not reference {marker!r}"


def test_attestation_script_has_no_write_operations():
    source = SCRIPT.read_text(encoding="utf-8")
    for marker in ("os.remove", "shutil.rmtree", "write_text", "write_bytes"):
        assert marker not in source, f"attestation script must stay read-only: {marker}"
