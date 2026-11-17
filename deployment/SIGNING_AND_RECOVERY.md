# One-time operator setup

The four DQ_RELEASE_* secret names were introduced by this project’s release workflow. Earlier APKs used automatic debug signing. No production keystore was configured under these names; the secrets were not lost or deleted.

## Signing

Run `bash deployment/configure-android-signing.sh` on a trusted computer with Java/keytool, Python 3 and an authenticated GitHub CLI account authorized to set this repository’s secrets. It accepts an existing keystore or creates a new one interactively, checks the alias and requires confirmation of an encrypted offline backup. Passwords are entered through CLI prompts, never source code, chat or command-line password arguments.

Then dispatch **Signed release build**. The workflow compiles the release variant, signs only when all four secrets exist, verifies the signature and keeps the signed APK and provenance manifest as a private Actions artifact. A successful master push build with passing dedicated emulator verification triggers signed public publication. It does not publish an unsigned installer. The same production key must sign future updates. Switching from an existing debug signature to the production identity requires separate installation/upgrade acceptance.

## Actual production backup verification

The dq-runner account can invoke only `/usr/bin/python3 /opt/dq/bin/dq-ops.py *` via passwordless sudo. The helper source and backup archives remain unreadable to that account. Workflow approval does not change these operating-system permissions.

An administrator with archive read access can run:

```sh
sudo python3 deployment/verify-backup.py /opt/dq/backups/EXACT_ARCHIVE.tar.gz
```

### Quarterly restore drill (run at least every 90 days)

1. As an administrator (not the deploy runner), list archives: `sudo ls -lt /opt/dq/backups/` (or `gcloud storage ls -l gs://diploma-quest-backups-one-moon`).
2. Copy the newest archive to a scratch host or VM; do not extract on the production host.
3. Run `python3 deployment/verify-backup.py <archive.tar.gz>`. Expect `ok` for the SQLite integrity and foreign-key checks and for attachment hashes.
4. Record the archive name, date, and result in `docs/HANDOFF.md`. If verification fails, treat backups as untrusted and escalate immediately.
5. A full restore rehearsal (fresh VM + `docker compose up` against the restored volume) is recommended once a year; the archive check alone proves extractability and integrity, not service boot.

The verifier restores only into a private temporary directory, rejects unsafe archive entries, checks SQLite integrity/foreign keys and verifies attachment hashes. It never opens the live database or prints student records. The administrator can alternatively expose this through a narrowly scoped root-owned restore-check operation; broad archive access is unnecessary.

An actual archive check is still required. Passing synthetic tests or observing backup metadata does not establish production restore success, off-host readability or encryption.

## Setup completed November 11, 2026

All four repository secrets are configured. Signed release run [42969614664](https://github.com/daggerstuff/diploma-quest/actions/runs/42969614664) passed and uploaded Android 0.3.2 as a private artifact. The public identity fingerprint is recorded in `android-signing-identity.json`. Reuse this identity for subsequent releases; do not run fresh key generation as routine setup. An encrypted online keystore copy is preserved, but independent offline key/password recovery remains unconfirmed. The public latest endpoint now serves the production-signed APK. Signed build 43147345481 and publisher 43148509311 verified commit ad302c543bff63abc7988bbfb75d6b52d64437e6, pinned certificate 2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685, and public APK SHA-256 3695858954aa57b1a1d696d93e5f6047ead1a405aaa161e192c4d80ba1246581. The root refresh_apk helper is legacy debug-only and must not be used; the maintenance workflow no longer exposes it. The signed publisher owns the public update. Physical installation and transition from debug signing remain acceptance work.

The root-helper help capability probe exited with code 2 and did not advertise a restore-check command. An administrator-readable production archive or a narrow administrator-installed restore operation is still needed for the actual restore drill.
