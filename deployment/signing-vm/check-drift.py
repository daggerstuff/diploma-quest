"""Keep the offline signing VM recipe, the pinned certificate and the built image in sync.

Run from the repository root (CI) or against a built workstation image:

    python3 deployment/signing-vm/check-drift.py [--vm-dir ~/offline-signing-vm]

Without --vm-dir it checks only repository-internal consistency: the certificate
pin inside the recipe equals deployment/android-signing-identity.json, and the
recipe files (user-data, recovery-check) are internally consistent.

With --vm-dir it also checks that the built image tree matches this recipe:
same user-data, same recovery-check, same certificate pin, and SHA256SUMS
actually pinning the image on disk. Fails (exit 1) with a report on any drift.
"""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

RECIPE = Path(__file__).resolve().parent
PIN_LINE = re.compile(r'certificate SHA-256 digest|certificate.sha256', re.I)
HEX64 = re.compile(r'\b[0-9a-fA-F]{64}\b')


def die(msg: str) -> None:
    print(f'DRIFT: {msg}')
    sys.exit(1)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--vm-dir', type=Path, help='built image tree to compare against')
    args = parser.parse_args()

    identity = json.loads((RECIPE.parent / 'android-signing-identity.json').read_text())
    pin = identity['certificate_sha256'].lower()

    cert_file = RECIPE / 'certificate.sha256'
    cert_pin = cert_file.read_text().strip().lower()
    if cert_pin != pin:
        die(f'certificate.sha256 ({cert_pin}) does not match android-signing-identity.json ({pin})')

    check_text = (RECIPE / 'recovery-check').read_text()
    if not PIN_LINE.search(check_text):
        die('recovery-check lost its certificate comparison')
    for found in HEX64.findall(check_text):
        if found.lower() != pin:
            die(f'recovery-check references foreign fingerprint {found}')
    # recovery-check reads the pin from /opt/recovery/certificate.sha256 at drill time;
    # there must be exactly one fingerprint in it (the pinned one), checked above.

    user_data = (RECIPE / 'user-data').read_text()
    for required in ('openjdk-17-jre-headless', 'autologin recovery',
                     'HISTFILE=/dev/null', 'RECOVERY_TOOLS', 'BUILD_COMPLETE',
                     'cloud-init.disabled'):
        if required not in user_data:
            die(f'user-data no longer contains "{required}"')

    meta = (RECIPE / 'meta-data').read_text()
    if 'instance-id: dq-offline-signing-' not in meta:
        die('meta-data lost its dq-offline-signing instance-id')

    if args.vm_dir is None:
        print('OK: recipe pin, helpers and seed are internally consistent')
        return

    vm = args.vm_dir.expanduser().resolve()
    if not vm.is_dir():
        die(f'{vm} is not a directory')

    for name in ('user-data', 'recovery-check', 'certificate.sha256'):
        source = RECIPE / name
        built = vm / 'build' / name
        if not built.exists():
            die(f'built tree is missing {built}')
        if source.read_text() != built.read_text():
            die(f'{name} in the built tree differs from the recipe (rebuild the image)')

    sums = (vm / 'SHA256SUMS').read_text().strip().splitlines()
    entries = {}
    for line in sums:
        digest, name = line.split(maxsplit=1)
        entries[name.strip()] = digest
    image = vm / 'offline-signing.qcow2'
    if 'offline-signing.qcow2' not in entries:
        die('SHA256SUMS does not pin offline-signing.qcow2')
    if not image.exists():
        die(f'{image} is missing')
    actual = hashlib.sha256(image.read_bytes()).hexdigest()
    if actual != entries['offline-signing.qcow2']:
        die('SHA256SUMS does not match offline-signing.qcow2 on disk')
    print(f'OK: recipe, pin {pin[:12]}…, built tree and image checksum all agree')


if __name__ == '__main__':
    main()
