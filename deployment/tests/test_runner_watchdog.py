import json
import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "check-runners.py"


def runner(name, status, labels):
    return {"name": name, "status": status, "labels": [{"name": label} for label in labels]}


def check(runners):
    return subprocess.run(
        [sys.executable, str(SCRIPT)],
        input=json.dumps({"runners": runners}),
        capture_output=True,
        text=True,
        timeout=30,
    )


def test_both_release_labels_online_passes():
    result = check([
        runner("dq-android-01", "online", ["self-hosted", "diploma-quest-android"]),
        runner("dq-deploy-gcp", "online", ["self-hosted", "diploma-quest-deploy"]),
    ])
    assert result.returncode == 0


def test_offline_deploy_runner_fails():
    result = check([
        runner("dq-android-01", "online", ["self-hosted", "diploma-quest-android"]),
        runner("dq-deploy-gcp", "offline", ["self-hosted", "diploma-quest-deploy"]),
    ])
    assert result.returncode == 1
    assert "diploma-quest-deploy" in result.stderr


def test_a_spare_android_runner_covers_an_offline_primary():
    result = check([
        runner("dq-android-01", "offline", ["self-hosted", "diploma-quest-android"]),
        runner("dq-android-jerry", "online", ["self-hosted", "diploma-quest-android"]),
        runner("dq-deploy-gcp", "online", ["self-hosted", "diploma-quest-deploy"]),
    ])
    assert result.returncode == 0


def test_both_labels_offline_fails():
    result = check([
        runner("dq-android-01", "offline", ["self-hosted", "diploma-quest-android"]),
        runner("dq-deploy-gcp", "offline", ["self-hosted", "diploma-quest-deploy"]),
    ])
    assert result.returncode == 1


def test_missing_label_fails():
    result = check([
        runner("dq-android-01", "online", ["self-hosted", "diploma-quest-android"]),
    ])
    assert result.returncode == 1
