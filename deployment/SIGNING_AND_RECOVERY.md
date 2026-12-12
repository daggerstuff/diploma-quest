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
4. Record the archive name, date, host and result in the drill log below. If verification fails, treat backups as untrusted and escalate immediately.
5. A full restore rehearsal (fresh VM + `docker compose up` against the restored volume) is recommended once a year; the archive check alone proves extractability and integrity, not service boot.

### Drill log

Every archive check and restore rehearsal is recorded here, with the archive it read. The
service-boot rows are the drills `docs/PILOT_READINESS.md` reports; that document does not name the
archive, so those rows do not either. The integrity check below names its archive because the
verification section of this file does.

| Date | Archive | Host | Result |
|------|---------|------|--------|
| 2026-11-18 | `dq-data-20261118T031908Z.tar.gz` | GCP, isolated restore check | PASS — SQLite integrity and foreign keys valid, every attachment hash matched (zero attachments in the archive), live database neither opened nor changed; proves integrity, not a service boot |
| 2026-11-18 | not recorded | isolated container | PASS — same account, ledger, evidence metadata, claims, funds and notes restored, survived a restart |
| 2026-11-18 | not recorded | fresh VM, no network, no service account | PASS — same data restored and survived a restart; original-password login and a full RTO measurement were not part of the drill |

The verifier restores only into a private temporary directory, rejects unsafe archive entries, checks SQLite integrity/foreign keys and verifies attachment hashes. It never opens the live database or prints student records. The administrator can alternatively expose this through a narrowly scoped root-owned restore-check operation; broad archive access is unnecessary.

An actual archive check is still required. Passing synthetic tests or observing backup metadata does not establish production restore success, off-host readability or encryption.

## Setup completed November 11, 2026

All four repository secrets are configured. Signed release run [42969614664](https://github.com/daggerstuff/diploma-quest/actions/runs/42969614664) passed and uploaded Android 0.3.2 as a private artifact. The public identity fingerprint is recorded in `android-signing-identity.json`. Reuse this identity for subsequent releases; do not run fresh key generation as routine setup. An encrypted online keystore copy is preserved, but independent offline key/password recovery remains unconfirmed. The public latest endpoint now serves the production-signed APK. Signed build 43147345481 and publisher 43148509311 verified commit ad302c543bff63abc7988bbfb75d6b52d64437e6, pinned certificate 2954553998aac4ffcb4a97a4836bf3e1f70c2337cbd4a3504e68b3617a6e3685, and public APK SHA-256 3695858954aa57b1a1d696d93e5f6047ead1a405aaa161e192c4d80ba1246581. The root refresh_apk helper is legacy debug-only and must not be used; the maintenance workflow no longer exposes it. The signed publisher owns the public update. Physical installation and transition from debug signing remain acceptance work.

## Verification on November 18, 2026

The old restore-capability failure came from the retired Azure runner. The GCP
operator helper advertises `restore_check`; the capability workflow passed in
[run 44345595370](https://github.com/daggerstuff/diploma-quest/actions/runs/44345595370).
The actual production archive `dq-data-20261118T031908Z.tar.gz` passed an isolated
restore check on GCP: SQLite integrity and foreign keys were valid, and all
attachment hashes matched (zero attachments in that archive). The live database
was not opened or changed. This proves archive restoration/integrity, not a
fresh-VM service recovery or independent offline signing-key recovery.

The signed publisher and public installer acceptance subsequently passed in
[44345972455](https://github.com/daggerstuff/diploma-quest/actions/runs/44345972455)
and [44346021122](https://github.com/daggerstuff/diploma-quest/actions/runs/44346021122).
The public installer is from `06a48e37673f0e3285e0b56add96c56476992a02`, with
SHA-256 `83f1ae7b1eaf12d553b345d2bd8ae73f08b7bb007387b8be86ce13dda7ebd592`.

## Offline signing-key recovery VM

The signing key's offline recovery path is a disposable, network-isolated QEMU
guest on the operator workstation (`~/offline-signing-vm`, launcher `start.sh`).
It booted only loopback during the November 18 drill; `/work` is tmpfs and all
guest writes go into a discarded snapshot. The build recipe, drift checker and
one-command rebuild live in `deployment/signing-vm/` (see its README) so the
image is reproducible instead of a one-off: a fresh build is due quarterly or
after a Debian or apksigner security advisory, and the built image is re-pinned
in the workstation's `SHA256SUMS` before use.

### Recovery-key drill log

| Date | Backup | Image build | Result |
|------|--------|-------------|--------|
| 2026-11-18 | `dq-signing-backup.gpg` via read-only ISO | Nov 18 (kernel 6.1.0-56, apksigner from build-tools 34-era jar) | PASS — real production key decrypted, signed a disposable APK, fingerprint matched the pin; a wrong disposable key was correctly rejected |
| 2026-12-06 | — | Rebuild drill, no key material: fresh Debian 12 base (kernel 6.1.0-57, `17.0.21.1+2-1~deb12u1`), apksigner from build-tools 37.0.0 matching CI, current public APK | Image built and sealed (SHA-256 `ad90ead649c90552ca5f25ac727df46b289f97b790a89869049a2ee7676850b8`); sealed-image boot with `-nic none` verified |
| 2026-12-07 | `dq-signing-backup.gpg` (SHA-256 `1bbba6d3…`, the 20261118 GCS copy) via read-only ISO | Dec 6 rebuild | PASS — real-key drill against the rebuilt image, operator-authorized and console-driven: recovery key imported to a tmpfs keyring, backup decrypted, and `verify-recovered.py` reported every check true (`recovered_production_private_key_can_sign`, passwords worked, APK signature valid, `production_certificate_matches`, loopback-only networking) |

The Dec 7 drill also validated the driver mechanics now kept at
`~/offline-signing-vm/drill-drive.sh` on the workstation (serial-console driver;
passphrase enters the guest as the payload of a single self-contained command
into tmpfs and never as a logged argument). The old Nov 18 image is superseded
and can be deleted from `rebuild-v3/offline-signing.prev.qcow2`.

The real-key drill (decrypt the GCS backup, sign, verify the fingerprint,
poweroff) runs only from the operator's own terminal — never from a recorded
agent session — because it enters real key material. Record its result here
after each run.

## Cross-version baseline

`upgrade-baseline.json` pins the independently downloaded and signature-verified
production version 14 (0.4.0, commit `9e67162`). The former version 5 Actions artifact
is no longer available. The baseline SHA-256 is
`236d55d6de0a8e8e6bb5f296fcf20df9d9f750528b1922b5ed7db46e76def972`;
its certificate matches `android-signing-identity.json`.

The durable local copy is `/opt/dq/state/upgrade-baselines/14.apk`, owned by
`root:dq-android` with mode 0640 inside a 0750 directory. The off-host copy is
`r2://diploma-quest-backups/android-upgrade/baseline-v14.apk`; a read-back hash check
matched the pin. The previous version 13 baseline remains at
`/opt/dq/state/upgrade-baselines/13.apk` and
`r2://diploma-quest-backups/android-upgrade/baseline-v13.apk`; the version 12 baseline is at
`/opt/dq/state/upgrade-baselines/12.apk` and
`gs://diploma-quest-backups-one-moon/android-upgrade/baseline-v12.apk`. An administrator
can restore the pinned object into the local baseline directory after host recovery.
Keep it outside `public/apk`, whose old versioned APKs are pruned by publication.
Preservation fails explicitly if that local copy is missing; it never falls back
to a mutable installer or an old public URL that publication may have removed.

The Preserve signed upgrade baseline workflow validates the hash, package,
version and production certificate before archiving the APK and manifest.
Upgrade acceptance selects its latest successful trusted master run and rejects
an expired artifact or mismatching manifest. It still requires a strictly newer
candidate version and verifies both APK certificates, the preserved application
UID, saved synthetic server origin and launch after replacement.

An actual isolated-emulator 12-to-13 upgrade passed those checks on November 18.
An actual isolated-emulator 13-to-14 upgrade passed the same checks on December 11
(run 48838130646): `{"baseline_version": 13, "installed_version": 14,
"production_certificate_verified": true, "application_uid_preserved": true,
"saved_origin_preserved": true, "launch_after_upgrade": true,
"candidate_apk_sha256": "236d55d6de0a8e8e6bb5f296fcf20df9d9f750528b1922b5ed7db46e76def972"}`.
An actual isolated-emulator 14-to-15 upgrade passed the same checks on December 12
(run 48973903553): `{"baseline_version": 14, "installed_version": 15,
"production_certificate_verified": true, "application_uid_preserved": true,
"saved_origin_preserved": true, "launch_after_upgrade": true,
"candidate_apk_sha256": "739938d6f93efdc4f590587f6a33b9d3de15e777bcf8d7e3bf7952fe327c6e4d"}`.
Physical-device upgrade acceptance remains separate.

## APK signature verification

The publisher proves the signed APK itself, not only the certificate that the APK and
the manifest claim. `deployment/verify_apk_signature.py` parses the APK Signing Block,
recomputes the v2 content digest over the payload, the central directory and the
end-of-central-directory record, and verifies the v2 signature over the signed data
with the public key inside the signer certificate. That certificate's fingerprint must
equal the pin in `android-signing-identity.json`. The publishing workflow reads the
verifier from the commit the run is trusted by, not from the working tree, so a staged
candidate cannot ship a weakened copy of the check next to itself.

A pinned certificate on its own was never proof. The signing block, the certificate and
the payload are separate parts of one ZIP, and the staging directory belongs to the
build account: an APK signed by a foreign key but carrying the production certificate
in its v2 block, paired with a manifest rewritten to the pin, published an installer the
production key never signed. Such a candidate now fails in one of two distinct ways,
and both stop the publication: if any payload byte changed after signing, the content
digest no longer covers the archive on disk, and the digest check rejects it; if the
bytes are intact but the enclosed signature was made by a foreign key, the signature no
longer verifies against the pinned certificate's public key, and the signature check
rejects it. A certificate chain is accepted, with the first (signing) certificate
subject to the pin.

Scope: APK Signature Scheme **v2 only** (every `minSdk 24` build emits it), SHA-256 and
SHA-512 content digests, RSA PKCS#1 v1.5 signer keys. An APK signed only with v1 or v3,
or with an ECDSA/DSA key, is rejected instead of being accepted unproven. The module is
standard library only because `apksigner` belongs to the same build account it guards,
so it cannot be redirected by a tool replaced on that account. It is not a substitute
for Android's own installer verification on the device.

Check an APK by hand:

```bash
python3 deployment/verify_apk_signature.py <file.apk> <pinned-certificate-sha256>
```

It prints `ACCEPT signer_certificate_sha256=…` and exits 0, or `REJECT <reason>` and
exits 1.

Operations regression tests can be run without adding project dependencies:

```bash
uv run --no-project --with pytest==9.2.0 --with pyyaml==6.0.3 --with cryptography==49.0.0 pytest deployment/tests -q
```

The APK fixtures mint their own RSA keys and certificates through `cryptography`, which
is only a test dependency: the verifier and the publisher stay standard library only.
