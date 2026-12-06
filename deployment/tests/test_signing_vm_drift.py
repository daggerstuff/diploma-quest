"""Regression tests for the offline signing VM drift checker.

The drift checker guards three invariants: the recipe's certificate pin equals
deployment/android-signing-identity.json, every 64-hex fingerprint in
recovery-check is that pin, and the user-data seed still hardens the guest.
With --vm-dir it additionally proves the built image tree matches the recipe
and that SHA256SUMS pins the bytes on disk. These tests exercise the checker
against fixture trees so the guard itself cannot rot silently.
"""

import hashlib
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
CHECKER = ROOT / "deployment" / "signing-vm" / "check-drift.py"
RECIPE = CHECKER.parent
PIN = "2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685"


def run_checker(*args, cwd=ROOT):
    return subprocess.run([sys.executable, str(CHECKER), *args],
                          capture_output=True, text=True, cwd=cwd)


def build_vm_tree(tmp_path: Path) -> Path:
    vm = tmp_path / "vm"
    build = vm / "build"
    build.mkdir(parents=True)
    for name in ("user-data", "meta-data", "recovery-check", "certificate.sha256"):
        shutil.copy(RECIPE / name, build / name)
    image = vm / "offline-signing.qcow2"
    image.write_bytes(b"fake image bytes for checksum tests")
    (vm / "SHA256SUMS").write_text(
        f"{hashlib.sha256(image.read_bytes()).hexdigest()}  offline-signing.qcow2\n")
    return vm


def test_real_recipe_is_consistent():
    result = run_checker()
    assert result.returncode == 0, result.stdout + result.stderr
    assert "OK" in result.stdout


def test_foreign_pin_in_recipe_is_rejected(tmp_path):
    repo_copy = tmp_path / "repo"
    shutil.copytree(RECIPE, repo_copy / "signing-vm")
    shutil.copy(ROOT / "deployment" / "android-signing-identity.json",
                repo_copy / "identity.json")
    (repo_copy / "signing-vm" / "certificate.sha256").write_text("a" * 64)
    checker_copy = repo_copy / "signing-vm" / "check-drift.py"
    # The copied checker resolves RECIPE from its own location; repoint identity
    source = checker_copy.read_text()
    source = source.replace(
        "identity = json.loads((RECIPE.parent / 'android-signing-identity.json').read_text())",
        "identity = json.loads((RECIPE.parent / 'identity.json').read_text())")
    checker_copy.write_text(source)
    result = subprocess.run([sys.executable, str(checker_copy)],
                            capture_output=True, text=True)
    assert result.returncode == 1
    assert "android-signing-identity.json" in result.stdout


def test_vm_dir_mode_accepts_matching_tree(tmp_path):
    vm = build_vm_tree(tmp_path)
    result = run_checker("--vm-dir", str(vm))
    assert result.returncode == 0, result.stdout + result.stderr


def test_vm_dir_mode_rejects_tampered_image(tmp_path):
    vm = build_vm_tree(tmp_path)
    (vm / "offline-signing.qcow2").write_bytes(b"tampered")
    result = run_checker("--vm-dir", str(vm))
    assert result.returncode == 1
    assert "SHA256SUMS" in result.stdout


def test_vm_dir_mode_rejects_recipe_divergence(tmp_path):
    vm = build_vm_tree(tmp_path)
    (vm / "build" / "user-data").write_text("# drifted\n")
    result = run_checker("--vm-dir", str(vm))
    assert result.returncode == 1
    assert "differs from the recipe" in result.stdout


def test_vm_dir_mode_rejects_missing_pin(tmp_path):
    vm = build_vm_tree(tmp_path)
    (vm / "SHA256SUMS").write_text("")
    result = run_checker("--vm-dir", str(vm))
    assert result.returncode == 1
    assert "does not pin" in result.stdout
