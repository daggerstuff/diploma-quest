"""Operator-only isolated restore check. Never opens or changes the live database."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import tarfile
import tempfile


def verify(archive):
    archive = Path(archive).resolve(strict=True)
    with tempfile.TemporaryDirectory(prefix='dq-restore-check-') as destination:
        root = Path(destination)
        with tarfile.open(archive, 'r:*') as source:
            members = source.getmembers()
            if sum(m.size for m in members) > 512 * 1024 * 1024:
                raise ValueError('Archive exceeds 512 MiB restore-check limit')
            for member in members:
                target = (root / member.name).resolve()
                if not target.is_relative_to(root) or not (member.isfile() or member.isdir()):
                    raise ValueError('Unsafe archive member')
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                else:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    if target.exists():
                        raise ValueError('Duplicate archive member')
                    with source.extractfile(member) as stream, target.open('xb') as output:
                        while chunk := stream.read(1024 * 1024):
                            output.write(chunk)
        databases = list(root.rglob('quest.sqlite'))
        if len(databases) != 1:
            raise ValueError('Expected exactly one quest.sqlite')
        database = databases[0]
        with sqlite3.connect(database.as_uri() + '?mode=ro', uri=True) as db:
            if db.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise ValueError('SQLite integrity check failed')
            if db.execute('PRAGMA foreign_key_check').fetchone():
                raise ValueError('Foreign-key check failed')
            tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            required = {'users', 'players', 'sessions', 'ledger', 'evidence'}
            if not required.issubset(tables):
                raise ValueError('Required application tables are missing')
            count = 0
            for filename, expected in db.execute('SELECT filename,sha256 FROM evidence WHERE filename IS NOT NULL'):
                if not filename or Path(filename).name != filename or not expected:
                    raise ValueError('Invalid evidence attachment metadata')
                proof = database.parent / 'evidence' / filename
                if not proof.is_file() or hashlib.sha256(proof.read_bytes()).hexdigest() != expected:
                    raise ValueError('Missing or corrupt evidence attachment')
                count += 1
        return {'ok': True, 'sqlite_integrity': True, 'foreign_keys_valid': True,
                'evidence_files_verified': count, 'isolated_restore': True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', help='Exact archive path; requires existing read permission')
    arguments = parser.parse_args()
    print(json.dumps(verify(arguments.archive)))
