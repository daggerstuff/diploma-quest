"""Isolated restore drill for one Diploma Quest backup archive.

Locates the newest archive (default /opt/dq/backups/dq-data-*.tar.gz, overridable
with --archive or --dir), extracts it into a fresh temporary scratch directory with
path-traversal-safe extraction, opens the restored quest.sqlite read-only, runs
PRAGMA integrity_check and counts the stable users table. Prints one line naming
the archive path, its SHA-256, the integrity result and the row count; exits
nonzero with a clear line on any failure, so a corrupt or truncated archive cannot
keep the weekly gate green.

The production drill runs through the operator helper the runner is sudo-granted
for (sudo dq-ops.py restore_check), because /opt/dq/backups is root-only; this
script is the standalone form of the same drill, for CI and for operators on the
host. A deliberately truncated archive is accepted as input and must fail.
"""
import argparse
import hashlib
import sqlite3
import sys
import tarfile
import tempfile
import zlib
from pathlib import Path

DEFAULT_DIR = "/opt/dq/backups"
ARCHIVE_GLOB = "dq-data-*.tar.gz"
MAX_TOTAL_BYTES = 512 * 1024 * 1024

EXIT_NO_ARCHIVE = 2
EXIT_BAD_ARCHIVE = 3
EXIT_INTEGRITY = 4
EXIT_ROW_COUNT = 5


class DrillError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code
        self.message = message


def newest_archive(directory):
    candidates = [path for path in directory.glob(ARCHIVE_GLOB) if path.is_file()]
    if not candidates:
        return None
    return sorted(candidates, key=lambda path: (path.stat().st_mtime, path.name))[-1]


def sha256_of(path):
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def extract_safely(archive, root):
    """Extract into root, refusing traversal, symlinks, duplicates and oversize."""
    with tarfile.open(archive, "r:*") as source:
        members = source.getmembers()
        if sum(member.size for member in members) > MAX_TOTAL_BYTES:
            raise DrillError(EXIT_BAD_ARCHIVE,
                             "archive exceeds the 512 MiB restore drill limit")
        for member in members:
            target = (root / member.name).resolve()
            if not target.is_relative_to(root) or not (member.isfile() or member.isdir()):
                raise DrillError(EXIT_BAD_ARCHIVE,
                                 "unsafe archive member refused: " + member.name)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists():
                raise DrillError(EXIT_BAD_ARCHIVE,
                                 "duplicate archive member: " + member.name)
            with source.extractfile(member) as stream, target.open("xb") as output:
                while chunk := stream.read(1024 * 1024):
                    output.write(chunk)


def verify_database(database):
    """Return the users row count; raise DrillError on any verification failure."""
    uri = "file:" + database.as_posix() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as db:
        try:
            rows = db.execute("PRAGMA integrity_check").fetchall()
        except sqlite3.DatabaseError as err:
            raise DrillError(EXIT_INTEGRITY, "integrity check failed: " + str(err))
        if rows != [("ok",)]:
            detail = "; ".join(str(row[0]) for row in rows[:5])
            raise DrillError(EXIT_INTEGRITY, "integrity check failed: " + detail)
        try:
            return db.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        except sqlite3.OperationalError as err:
            raise DrillError(EXIT_ROW_COUNT, "users table missing: " + str(err))
        except sqlite3.DatabaseError as err:
            raise DrillError(EXIT_INTEGRITY, "integrity check failed: " + str(err))


def drill(archive):
    sha = sha256_of(archive)
    with tempfile.TemporaryDirectory(prefix="dq-restore-drill-") as scratch:
        root = Path(scratch)
        try:
            extract_safely(archive, root)
        except DrillError:
            raise
        except (tarfile.TarError, zlib.error, OSError, EOFError) as err:
            raise DrillError(EXIT_BAD_ARCHIVE,
                             "archive unreadable or truncated: " + str(err))
        databases = list(root.rglob("quest.sqlite"))
        if len(databases) != 1:
            raise DrillError(EXIT_BAD_ARCHIVE,
                             "expected exactly one quest.sqlite, found "
                             + str(len(databases)))
        count = verify_database(databases[0])
    print("restore-drill ok archive=%s sha256=%s integrity=ok users=%d"
          % (archive, sha, count))


def main(argv=None):
    parser = argparse.ArgumentParser(description="Isolated restore drill for one backup archive")
    parser.add_argument("--archive", help="exact archive path (default: newest dq-data-*.tar.gz in --dir)")
    parser.add_argument("--dir", default=DEFAULT_DIR,
                        help="directory to scan for dq-data-*.tar.gz (default: " + DEFAULT_DIR + ")")
    args = parser.parse_args(argv)

    if args.archive:
        archive = Path(args.archive)
        if not archive.is_file():
            archive = None
    else:
        archive = newest_archive(Path(args.dir))
    if archive is None:
        scope = args.archive if args.archive else str(Path(args.dir) / ARCHIVE_GLOB)
        print("restore-drill FAIL no archive found: " + scope, file=sys.stderr)
        return EXIT_NO_ARCHIVE

    try:
        drill(archive)
    except DrillError as err:
        print("restore-drill FAIL " + err.message + " archive=" + str(archive),
              file=sys.stderr)
        return err.code
    except (OSError, ValueError) as err:
        print("restore-drill FAIL archive unreadable: " + str(err)
              + " archive=" + str(archive), file=sys.stderr)
        return EXIT_BAD_ARCHIVE
    return 0


if __name__ == "__main__":
    sys.exit(main())
