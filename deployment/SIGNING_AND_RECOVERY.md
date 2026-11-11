# One-time operator setup

The four DQ_RELEASE_* secret names were introduced by this project’s release workflow. Earlier APKs used automatic debug signing. No production keystore was configured under these names; the secrets were not lost or deleted.

## Signing

Run `bash deployment/configure-android-signing.sh` on a trusted computer with Java/keytool, Python 3 and an authenticated GitHub CLI account authorized to set this repository’s secrets. It accepts an existing keystore or creates a new one interactively, checks the alias and requires confirmation of an encrypted offline backup. Passwords are entered through CLI prompts, never source code, chat or command-line password arguments.

Then dispatch **Signed release build**. The workflow compiles the release variant, signs only when all four secrets exist, verifies the signature and keeps the signed APK as a private Actions artifact. It does not publish an unsigned installer. The same production key must sign future updates. Switching from an existing debug signature to the production identity requires separate installation/upgrade acceptance.

## Actual production backup verification

The dq-runner account can invoke only `/usr/bin/python3 /opt/dq/bin/dq-ops.py *` via passwordless sudo. The helper source and backup archives remain unreadable to that account. Workflow approval does not change these operating-system permissions.

An administrator with archive read access can run:

```sh
sudo python3 deployment/verify-backup.py /opt/dq/backups/EXACT_ARCHIVE.tar.gz
```

The verifier restores only into a private temporary directory, rejects unsafe archive entries, checks SQLite integrity/foreign keys and verifies attachment hashes. It never opens the live database or prints student records. The administrator can alternatively expose this through a narrowly scoped root-owned restore-check operation; broad archive access is unnecessary.

An actual archive check is still required. Passing synthetic tests or observing backup metadata does not establish production restore success, off-host readability or encryption.
