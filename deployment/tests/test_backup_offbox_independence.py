"""The two off-box backup legs must not depend on each other.

dq-backup.sh used to exit on the first off-box failure, so a daphne outage
(the host is key-only and source-IP pinned) stopped the R2 copy even though
its credentials were present. These tests extract the real push_daphne /
push_r2 functions and the dispatch from dq-backup.sh and run them with tool
stand-ins: a failing daphne leg must still reach the R2 leg, and the dispatch
must report which target failed.
"""

import hashlib
import os
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
BACKUP_SCRIPT = REPO / "deployment" / "gcp" / "dq-backup.sh"


def extract_legs():
    src = BACKUP_SCRIPT.read_text()
    functions = src[src.index('OFFBOX_USER="vivi"'):src.index("DAPHNE_RC=0")]
    dispatch = src[src.index("DAPHNE_RC=0"):src.index('if [ "$DAPHNE_RC" -ne 0 ]')]
    return functions, dispatch


def write_stub(bin_dir, name, body):
    path = bin_dir / name
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(0o755)


def test_daphne_failure_still_runs_r2(tmp_path):
    functions, dispatch = extract_legs()
    env_file = tmp_path / "backup-r2.env"
    env_file.write_text("DQ_R2_BUCKET=test-bucket\n")
    functions = functions.replace("/opt/dq/backup-r2.env", str(env_file))

    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    write_stub(bin_dir, "rsync", "exit 1\n")
    copied = tmp_path / "rclone-copyto"
    write_stub(
        bin_dir,
        "rclone",
        f"""case "$*" in
  *copyto*) : > "{copied}"; exit 0 ;;
  *" cat "*) cat "$FINAL" ;;
  *) exit 0 ;;
esac
""",
    )

    final = tmp_path / "dq-data-test.tar.gz"
    final.write_bytes(b"archive bytes")
    sha = hashlib.sha256(final.read_bytes()).hexdigest()
    log = tmp_path / "backup.log"
    functions = functions.replace("/var/log/dq-backup.log", str(log))
    script = f"""set -u
log() {{ echo "$*" >> "{log}"; }}
BACKUP_DIR="{tmp_path}"
TMP="{tmp_path}"
FINAL="{final}"
SHA="{sha}"
RETAIN_REMOTE=14
RETAIN_LOCAL=7
DAPHNE_ERROR=""
R2_ERROR=""
{functions}
{dispatch}
echo "daphne=$DAPHNE_RC r2=$R2_RC"
"""
    env = dict(os.environ)
    env["PATH"] = f"{bin_dir}:{env['PATH']}"
    env["FINAL"] = str(final)
    res = subprocess.run(["bash", "-c", script], capture_output=True, text=True,
                         timeout=60, env=env)

    assert res.returncode == 0, res.stderr
    assert "daphne=1 r2=0" in res.stdout
    assert copied.exists(), "the R2 leg must run even when the daphne leg fails"
    assert "offbox push failed" in log.read_text()


def test_r2_failure_still_runs_daphne(tmp_path):
    functions, dispatch = extract_legs()
    functions = functions.replace("/opt/dq/backup-r2.env", str(tmp_path / "absent.env"))

    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    pushed = tmp_path / "rsync-pushed"
    write_stub(bin_dir, "rsync", f': > "{pushed}"\n')
    write_stub(
        bin_dir,
        "ssh",
        """case "$*" in
  *sha256sum*) echo "$SHA" ;;
  *) exit 0 ;;
esac
""",
    )

    final = tmp_path / "dq-data-test.tar.gz"
    final.write_bytes(b"archive bytes")
    sha = hashlib.sha256(final.read_bytes()).hexdigest()
    log = tmp_path / "backup.log"
    functions = functions.replace("/var/log/dq-backup.log", str(log))
    script = f"""set -u
log() {{ echo "$*" >> "{log}"; }}
BACKUP_DIR="{tmp_path}"
TMP="{tmp_path}"
FINAL="{final}"
SHA="{sha}"
RETAIN_REMOTE=14
RETAIN_LOCAL=7
DAPHNE_ERROR=""
R2_ERROR=""
{functions}
{dispatch}
echo "daphne=$DAPHNE_RC r2=$R2_RC"
"""
    env = dict(os.environ)
    env["PATH"] = f"{bin_dir}:{env['PATH']}"
    env["FINAL"] = str(final)
    env["SHA"] = sha
    res = subprocess.run(["bash", "-c", script], capture_output=True, text=True,
                         timeout=60, env=env)

    assert res.returncode == 0, res.stderr
    assert "daphne=0 r2=1" in res.stdout
    assert pushed.exists(), "the daphne leg must run even when the R2 leg fails"
