import base64
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FIELDS = ('DQ_RELEASE_KEYSTORE_B64', 'DQ_RELEASE_KEY_ALIAS',
          'DQ_RELEASE_STORE_PASSWORD', 'DQ_RELEASE_KEY_PASSWORD')
TRANSPORT = 'C2F7B8FD4D9DC3F00FF44F1789A7404245797EBB'


def main() -> None:
    os.umask(0o077)
    values = {name: os.environ[name] for name in FIELDS}
    if not all(values.values()):
        raise SystemExit('Signing configuration is incomplete')
    base64.b64decode(values['DQ_RELEASE_KEYSTORE_B64'], validate=True)
    payload = json.dumps({'format': 1, 'signing': values}).encode()
    output = Path(os.environ['RUNNER_TEMP']) / 'dq-signing-backup.gpg'
    durable = (ROOT / 'durable-fingerprint.txt').read_text().strip()
    with tempfile.TemporaryDirectory(prefix='dq-recovery-', dir='/dev/shm') as temporary:
        env = {'PATH': os.environ['PATH'], 'GNUPGHOME': temporary, 'LANG': 'C.UTF-8'}
        subprocess.run(['gpg', '--batch', '--import', str(ROOT / 'transport-recipient.asc'),
                        str(ROOT / 'durable-recipient.asc')], env=env,
                       capture_output=True, check=True)
        subprocess.run(['gpg', '--batch', '--yes', '--trust-model', 'always',
                        '--recipient', TRANSPORT, '--recipient', durable,
                        '--encrypt', '--output', str(output)], input=payload,
                       env=env, capture_output=True, check=True)
    print('Encrypted signing backup SHA-256: ' + hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == '__main__':
    main()
