"""Drill tests for deployment/restore_drill.py.

Builds real archives in a temp directory: a good one (valid SQLite database with a
known users count), a corrupted one (database truncated inside the archive), a
deliberately truncated .tar.gz, and an archive carrying a path-traversal member.
The script is exercised as a subprocess, exactly as the operator would run it; no
network, no host state, no waits.
"""
import hashlib
import os
import sqlite3
import subprocess
import sys
import tarfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "restore_drill.py"
STAMP = "20261208T000000Z"


def _run_script(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *args],
                          capture_output=True, text=True, timeout=60)


def _make_db(path, users):
    db = sqlite3.connect(str(path))
    db.execute("CREATE TABLE users(id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,"
               "hash TEXT NOT NULL, role TEXT NOT NULL, created TEXT NOT NULL)")
    for index in range(users):
        db.execute("INSERT INTO users VALUES (?,?,?,?,?)",
                   ("u%d" % index, "user%d" % index, "hash", "player", "2026-01-01T00:00:00Z"))
    db.commit()
    db.close()


def _archive(backups, db_path, name, extra_members=()):
    archive = backups / name
    with tarfile.open(archive, "w:gz") as tar:
        for source, arcname in extra_members:
            tar.add(str(source), arcname=arcname)
        tar.add(str(db_path), arcname="./quest.sqlite")
    return archive


def _good_db(tmp_path, users=3, name="db.sqlite"):
    db_path = tmp_path / name
    _make_db(db_path, users)
    return db_path


def test_good_archive_passes_with_name_and_row_count(tmp_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    archive = _archive(backups, _good_db(tmp_path, users=3),
                       "dq-data-%s.tar.gz" % STAMP)
    finished = _run_script("--dir", str(backups))
    output = finished.stdout + finished.stderr
    assert finished.returncode == 0, output
    line = finished.stdout.strip().splitlines()[-1]
    assert "archive=" + str(archive) in line
    assert "sha256=" + hashlib.sha256(archive.read_bytes()).hexdigest() in line
    assert "integrity=ok" in line
    assert "users=3" in line


def test_newest_archive_is_selected(tmp_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    older = _archive(backups, _good_db(tmp_path, users=3, name="old.sqlite"),
                     "dq-data-20261201T000000Z.tar.gz")
    newer = _archive(backups, _good_db(tmp_path, users=5, name="new.sqlite"),
                     "dq-data-%s.tar.gz" % STAMP)
    os.utime(older, (1750000000, 1750000000))
    os.utime(newer, (1750003600, 1750003600))
    finished = _run_script("--dir", str(backups))
    output = finished.stdout + finished.stderr
    assert finished.returncode == 0, output
    line = finished.stdout.strip().splitlines()[-1]
    assert "archive=" + str(newer) in line
    assert "users=5" in line


def test_truncated_db_fails_with_integrity_error(tmp_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    data = _good_db(tmp_path, users=3).read_bytes()
    truncated = data[:len(data) - max(512, len(data) // 4)]
    assert 0 < len(truncated) < len(data)
    staging = tmp_path / "stage.sqlite"
    staging.write_bytes(truncated)
    archive = _archive(backups, staging, "dq-data-%s.tar.gz" % STAMP)
    finished = _run_script("--archive", str(archive))
    output = finished.stdout + finished.stderr
    assert finished.returncode != 0
    assert "integrity check failed" in output
    assert archive.name in output


def test_truncated_targz_fails(tmp_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    archive = _archive(backups, _good_db(tmp_path, users=3),
                       "dq-data-%s.tar.gz" % STAMP)
    data = archive.read_bytes()
    archive.write_bytes(data[:len(data) // 2])
    finished = _run_script("--archive", str(archive))
    output = finished.stdout + finished.stderr
    assert finished.returncode != 0
    assert "FAIL" in output
    assert archive.name in output


def test_path_traversal_member_is_refused(tmp_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    payload = tmp_path / "payload.txt"
    payload.write_text("boom")
    escape = tmp_path / "escape.txt"
    assert not escape.exists()
    archive = _archive(backups, _good_db(tmp_path, users=3),
                       "dq-data-%s.tar.gz" % STAMP,
                       extra_members=[(payload, "../escape.txt")])
    finished = _run_script("--archive", str(archive))
    output = finished.stdout + finished.stderr
    assert finished.returncode != 0
    assert "unsafe archive member" in output
    assert not escape.exists()
