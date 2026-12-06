# Offline signing VM — build recipe and drill procedure

The production signing key never sits on this repository's hosts in plaintext.
Recovery proves out inside a disposable, network-isolated QEMU guest on the
operator's workstation: `~/offline-signing-vm/start.sh` on `chad@diploma`.
The VM decrypts the encrypted backup, signs a disposable APK with the
recovered key, and verifies the production certificate fingerprint. The
production key itself is not in the image; `/work` is tmpfs; every launch runs
from the pinned base image with `snapshot=on`, so guest writes are discarded.

This directory holds the reproducible build recipe so the image can be rebuilt
without improvisation: a fresh build lands every quarter (see the drill log in
`deployment/SIGNING_AND_RECOVERY.md`) or after a Debian/apksigner security
advisory. The recipe files are the single source of truth; the built image and
ISOs stay outside the repository (`.gitignore`d paths under
`offline-signing-vm/`, never committed).

## Layout

| File | Role |
|------|------|
| `user-data` | cloud-init seed: provisioning, hardening, autologin, poweroff |
| `meta-data` | NoCloud instance identity — bump `instance-id` per build |
| `recovery-check` | in-guest helper: sign + verify + fingerprint gate |
| `check-drift.py` | CI check: seed and recovery tools match this recipe and the pinned certificate |
| `build.sh` | one-command rebuild: download Debian, mint ISOs, provision, re-pin `SHA256SUMS` |

Invariants the build enforces:

- The certificate pin inside `recovery-check`/`certificate.sha256` equals
  `deployment/android-signing-identity.json` (`check-drift.py` fails otherwise).
- `apksigner.jar` comes from the same build-tools version the signed-release
  workflow pins (37.0.0 today); record the source next to the build.
- The base image is verified against the official Debian `SHA512SUMS` before
  boot, and the finished image is re-pinned in `SHA256SUMS` before first use.
- Guest has no network interface, no monitor, no guest agent; host and its
  administrators remain trusted (network isolation, not a physical boundary).

## Build

From the operator workstation (QEMU/KVM, `genisoimage`, `qemu-img`, `curl`):

```bash
bash deployment/signing-vm/build.sh ~/offline-signing-vm
```

It refuses to run from a dirty recipe tree, builds into
`~/offline-signing-vm/rebuild-<date>/`, provisions the guest once (cloud-init
ends in `poweroff`), rewrites `~/offline-signing-vm/offline-signing.qcow2` and
`SHA256SUMS`, and prints the new pin. Keep the previous image until the next
recovery drill passes against the new one. The build machine needs network;
the signing drills never do.

## Quarterly recovery drill

Run from the operator's own terminal, never from a recorded agent session —
the drill enters real key material:

1. Rebuild the image (`build.sh`) if it is older than ~90 days.
2. Prepare the encrypted backup as read-only media per the workstation README
   (`genisoimage` + `start.sh <encrypted-backup.iso>`).
3. In the guest: mount the media read-only, decrypt into `/work`, run
   `recovery-check /work/recovered-release.jks`. Expect
   `PASS: recovered private key signed the APK and matches the production
   certificate`.
4. `sudo poweroff`. Record date, backup identifier, tool versions and PASS/FAIL
   in the drill log in `deployment/SIGNING_AND_RECOVERY.md`.

Off-host redundancy (GCS + Secret Manager) is documented in
`~/.local/share/dq-signing-recovery/README.md` on the workstation; that file is
deliberately outside this repository.
