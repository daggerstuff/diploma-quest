"""Regression tests for the fail-closed SQLite backup snapshot (DIP-168).

The old dq-backup.sh ran PRAGMA wal_checkpoint(TRUNCATE), logged the result
and copied the volume, then deleted the copied -wal/-shm files. A held reader
made the checkpoint busy, the main file was missing the latest committed
transactions, and the WAL holding them was discarded: the archive looked
healthy and was silently stale. These tests run the real
deployment/gcp/sqlite_snapshot.mjs as a subprocess and pin:

1. a held reader makes the snapshot fail loudly (nonzero exit, a
   "checkpoint busy" line) instead of staging a stale copy - the regression
   that encodes the old bug;
2. with no held reader, the run exits 0, prints one JSON line, and the staged
   file is self-contained: PRAGMA integrity_check passes and the row count
   matches the source, including commits that were still in the WAL;
3. a corrupted staged copy fails the integrity check with a nonzero exit;
4. the volume staging in dq-backup.sh keeps the non-DB volume contents
   (evidence/ and any other files) while the archive's quest.sqlite bytes
   come only from the proven snapshot - the live database, its -wal/-shm and
   the in-volume stage itself never enter the archive.

No docker and no network: a temp WAL database stands in for the volume, and
the staging test runs the sh -c body extracted from the real dq-backup.sh
against local stand-ins for the /from and /to container mounts.
"""

import json
import os
import re
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SNAPSHOT = REPO / "deployment" / "gcp" / "sqlite_snapshot.mjs"
BACKUP_SCRIPT = REPO / "deployment" / "gcp" / "dq-backup.sh"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(NODE is None, reason="node is required to run sqlite_snapshot.mjs")


def make_wal_db(db_path):
    """Create a WAL-mode database with committed rows; return the connection."""
    con = sqlite3.connect(db_path)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, v TEXT)")
    con.executemany("INSERT INTO ledger (v) VALUES (?)", [(f"row{i}",) for i in range(10)])
    con.commit()
    return con


def run_snapshot(*args, retries="1"):
    env = dict(os.environ)
    env["DQ_SNAPSHOT_RETRIES"] = retries
    return subprocess.run(
        [NODE, str(SNAPSHOT), *args],
        capture_output=True,
        text=True,
        timeout=120,
        env=env,
    )


def test_held_reader_fails_loudly(tmp_path):
    """A held read transaction plus a later commit must abort the snapshot.

    This is the bug the old script swallowed: the checkpoint came back busy,
    the volume copy lacked the late commit, and the WAL holding it was
    deleted. The snapshot must instead exit nonzero and name the busy
    checkpoint.
    """
    db = tmp_path / "quest.sqlite"
    out = tmp_path / "snap.sqlite"
    con = make_wal_db(db)

    reader = sqlite3.connect(db)
    try:
        reader.execute("BEGIN")
        reader.execute("SELECT count(*) FROM ledger").fetchone()  # hold the WAL read lock
        assert reader.in_transaction

        # Committed after the reader's snapshot: exactly the frame the old
        # backup would have left behind in a discarded WAL.
        con.execute("INSERT INTO ledger (v) VALUES ('late-commit')")
        con.commit()

        res = run_snapshot("--db", str(db), "--out", str(out))
    finally:
        reader.rollback()
        reader.close()
        con.close()

    assert res.returncode != 0
    assert res.stdout == ""
    line = next(l for l in res.stderr.splitlines() if l.startswith("checkpoint busy:"))
    row = json.loads(line[len("checkpoint busy:"):])
    assert row["busy"] == 1
    # Nothing stale may be handed to the archiver.
    assert not out.exists()


def test_clean_snapshot_stages_consistent_copy(tmp_path):
    db = tmp_path / "quest.sqlite"
    out = tmp_path / "snap.sqlite"
    con = make_wal_db(db)
    try:
        # Keep the writer open: this commit sits in the WAL uncheckpointed,
        # the normal state of the live server, so the staged copy must
        # include it.
        con.execute("INSERT INTO ledger (v) VALUES ('late-commit')")
        con.commit()
        source_rows = con.execute("SELECT count(*) FROM ledger").fetchone()[0]

        res = run_snapshot("--db", str(db), "--out", str(out))
    finally:
        con.close()

    assert res.returncode == 0, res.stderr
    assert out.exists()
    payload = json.loads(res.stdout.strip().splitlines()[-1])
    assert payload["integrity"] == "ok"
    assert payload["checkpoint"]["busy"] == 0
    assert payload["staged"] == str(out)
    assert payload["bytes"] == out.stat().st_size

    # Independent proof: the staged file stands alone and matches the source.
    check = sqlite3.connect(f"file:{out}?mode=ro", uri=True)
    try:
        assert check.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
        assert check.execute("SELECT count(*) FROM ledger").fetchone()[0] == source_rows
    finally:
        check.close()


def test_corrupted_staged_copy_fails_integrity(tmp_path):
    db = tmp_path / "quest.sqlite"
    out = tmp_path / "snap.sqlite"
    con = make_wal_db(db)
    con.close()

    res = run_snapshot("--db", str(db), "--out", str(out))
    assert res.returncode == 0, res.stderr

    corrupt = tmp_path / "snap-corrupt.sqlite"
    shutil.copyfile(out, corrupt)
    data = bytearray(corrupt.read_bytes())
    del data[-16:]  # the header still declares the last page, which no longer fits
    corrupt.write_bytes(bytes(data))

    res = run_snapshot("--check", "--out", str(corrupt))
    assert res.returncode != 0
    assert (res.stderr + res.stdout).strip() != ""

    # The good staged copy still proves itself.
    res = run_snapshot("--check", "--out", str(out))
    assert res.returncode == 0, res.stderr
    payload = json.loads(res.stdout.strip().splitlines()[-1])
    assert payload["integrity"] == "ok"


def test_staging_keeps_evidence_and_only_snapshot_db_bytes(tmp_path):
    """The archive must carry the volume's non-DB contents, DB bytes included
    only from the proven snapshot.

    The volume-rest staging is a docker-agnostic sh one-liner inside
    dq-backup.sh; run that exact body against local stand-ins for the /from
    and /to mounts so the invariant is pinned without docker.
    """
    script = BACKUP_SCRIPT.read_text()
    body_matches = re.findall(r"sh -c '([^']*)'", script)
    assert len(body_matches) == 1, "expected exactly one sh -c staging body in dq-backup.sh"
    body = body_matches[0]
    assert "/from" in body and "/to" in body
    cp_lines = [line.strip().rstrip("\\").strip() for line in script.splitlines()
                if re.match(r"\s*cp /from/\S+ /to/\S+", line)]
    assert len(cp_lines) == 1, "expected exactly one snapshot cp staging command in dq-backup.sh"
    cp_cmd = cp_lines[0]
    assert cp_cmd == "cp /from/.backup-snapshot.sqlite /to/quest.sqlite"

    volume = tmp_path / "volume"
    volume.mkdir()
    staged = tmp_path / "staged"
    staged.mkdir()

    # The live database: a WAL database that is deliberately different from
    # the snapshot, plus the -wal/-shm files a running server has open.
    live = volume / "quest.sqlite"
    con = sqlite3.connect(live)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, v TEXT)")
    con.executemany("INSERT INTO ledger (v) VALUES (?)", [(f"live{i}",) for i in range(5)])
    con.commit()
    con.close()  # merges and removes the real wal/shm; the fakes model a live server
    (volume / "quest.sqlite-wal").write_bytes(b"live wal frames")
    (volume / "quest.sqlite-shm").write_bytes(b"live shm index")
    # A hot rollback journal: the third sidecar a database can have open. The
    # exclusion must cover the whole database family, or a journal copied next
    # to the snapshot would let a restore pair journal bytes with the wrong file.
    (volume / "quest.sqlite-journal").write_bytes(b"hot rollback journal")

    # Non-DB volume contents the archive must keep.
    evidence = volume / "evidence"
    evidence.mkdir()
    (evidence / "upload-1.pdf").write_bytes(b"%PDF-1.4 fake evidence attachment")
    (volume / "other.txt").write_bytes(b"notes at the volume root")

    # The proven snapshot, exactly where the backup script stages it: on the
    # volume, next to the live database. (Its source lives off the volume: in
    # production the snapshot is vacuumed from the live database itself.)
    source = tmp_path / "source.sqlite"
    con = sqlite3.connect(source)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, v TEXT)")
    con.executemany("INSERT INTO ledger (v) VALUES (?)", [(f"row{i}",) for i in range(10)])
    con.commit()
    con.close()
    snapshot = volume / ".backup-snapshot.sqlite"
    res = run_snapshot("--db", str(source), "--out", str(snapshot))
    assert res.returncode == 0, res.stderr
    assert snapshot.read_bytes() != live.read_bytes()

    def localize(command):
        return command.replace("/to", str(staged)).replace("/from", str(volume))

    commands = [localize(cp_cmd), localize(body)]
    for command in commands:
        assert str(staged) in command and str(volume) in command
        res = subprocess.run(["sh", "-c", command], capture_output=True, text=True, timeout=60)
        assert res.returncode == 0, res.stderr

    db = staged / "quest.sqlite"
    assert db.exists()
    # DB bytes come only from the VACUUM INTO snapshot, never the volume copy.
    assert db.read_bytes() == snapshot.read_bytes()
    # Non-DB volume contents survive the staging.
    assert (staged / "evidence" / "upload-1.pdf").read_bytes() == b"%PDF-1.4 fake evidence attachment"
    assert (staged / "other.txt").read_bytes() == b"notes at the volume root"
    # The whole database family (journal sidecar included) and the in-volume
    # stage never enter the archive.
    names = {p.name for p in staged.iterdir()}
    assert "quest.sqlite-journal" not in names
    assert names == {"quest.sqlite", "evidence", "other.txt"}
