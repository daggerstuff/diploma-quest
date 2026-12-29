# deployment

## OVERVIEW
Production ops surface: 57 tracked files of host provisioning, an allowlisted operator tool, fail-closed backups, signing material recovery, and a 11-suite Python test set that loads the real scripts at runtime. Earned a file: distinct ops domain with trust anchors and invariants that live nowhere else in the repo.

## STRUCTURE
- `gcp/` — current host (Google Cloud VM): `provision-host.sh`, `dq-ops.py`, `dq-backup.sh` + timer/service units, `sqlite_snapshot.mjs`, `tunnel-setup.sh`, runner registration
- `tests/` — pytest (11 modules, ~5.2k LOC) that loads `dq-ops.py`, `dq-backup.sh`, `sqlite_snapshot.mjs`, `verify_apk_signature.py` and the real workflow YAMLs at runtime
- `signing-vm/` — offline QEMU signing-VM recipe; `check-drift.py` pins the certificate against `android-signing-identity.json`
- `signing-recovery/` — GPG-encrypted key export; secrets enter only via env, never argv
- `android-runner/` — historical Azure setup; runners live on GCP now, do not operate it
- `*-request.txt` — append-only trigger ledgers; `compose.yaml`, `Caddyfile`, signing identity pin, ops runbooks

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Operator operations | `gcp/dq-ops.py` | only invoked as `sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py <op>`; fixed allowlist (deploy, restart, rollback, health, ensure_serving, backup_check, runner_check, recover, password-reset, mfa-reset, ...), no free-form execution; `deploy` refuses to land a commit while `DQ_PROXY_SECRET` is missing from the environment file, while rollback and recovery stay ungated; git decisions use the trust anchor `/opt/dq/state/trusted.git`, never the checkout's `.git` |
| Backups | `gcp/dq-backup.sh` + `gcp/sqlite_snapshot.mjs` | daily timer 03:15 UTC; stage with `VACUUM INTO` + `PRAGMA integrity_check`, SHA-256 compare both off-box copies; `verify-backup.py` is the quarterly restore drill |
| Workflow runner policy | `tests/test_workflow_runner_guard.py` | embeds a full Actions expression parser; fails if any PR job resolves to a self-hosted or production runner |
| Release provenance | `verify_apk_signature.py` + `tests/apk_fixture.py` | in-memory APK signer for signed/forged fixtures; publisher re-verifies bytes before publish |
| Staging for a security test | `STAGING.md` | the isolated VM, isolation checklist and teardown a tester needs before DIP-250 |
| Web topology | `compose.yaml` + `Caddyfile` | `api` + `clamav` + `caddy` images pinned by digest (Dependabot weekly), `DQ_SECURE_COOKIE=1`, `DQ_TRUST_PROXY=1`, loopback-only API behind Caddy; Caddy trusts static Cloudflare IP ranges for `CF-Connecting-IP` and stamps `X-DQ-Proxy-Secret` from `DQ_PROXY_SECRET`; the API requires that value **only when it is set**, so with the compose default (empty) `X-Forwarded-For` is still trusted from any peer until the deploy gate's requirement is met; `lock.pixelthis.app` is a Cloudflare Workers custom domain (`quest-to-the-cap`), not a Caddy vhost, so `DQ_LOCK_DOMAIN` is only the advertised wallpaper link / `dq-ops.py lock_host` name |
| Observability | `server/observability.mjs` + the Game Master's Operations panel | request counts and latency per minute, host CPU/memory/disk from `/proc` and `statfs`, a 40-entry 5xx ring with `X-DQ-Error-Id`, and `<data>/logs/app.log` (5 MB, one rotation) that the daily backup archives with the volume |

## CONVENTIONS
- Ops Python is stdlib + pytest + PyYAML only; shell is idempotent `set -euo pipefail` with fixed host paths (`/opt/dq/...`) and host identity `dq-<role>-gcp`; accounts `dq-runner` (docker group, narrow sudo) and `dq-android` (kvm group, no sudo). Production, staging and another-host deployments all use Ubuntu 26.04 LTS (`ubuntu-2604-lts-amd64`), the same `provision-host.sh` toolchain and the same compose/`.env.example` contract; staging differs only by being run-only (no operator helper, deploy path, runners or backups).
- `HELPER_VERSION` gates helper installs so they never downgrade; retired systemd units are masked, not just disabled.
- Time-dependent deploy code is tested with fake clocks (`Clock`/`FakeTime`) and a fake `sh`; test names are full sentences of the invariant.
- Runner registration tokens go via stdin, never argv: `gh api ... registration-token | sudo -n bash gcp/register-runner.sh`.

## ANTI-PATTERNS
- A failed deploy check must never leave the release recorded as served; recovery never serves a rejected release and falls back to last verified master.
- Never archive the live DB files or a busy-WAL checkpoint; never point backups at GCS while its billing is off.
- Do not point the tunnel at `http://127.0.0.1:80` for all traffic (Caddy redirects to HTTPS and the loop forms); `tunnel-setup.sh` touches only `quest.pixelthis.app`.
- Do not operate `android-runner/` (Azure, historical) and never copy `.runner`/`.credentials` files from a retired host.
- `password-reset` and `mfa-reset` print only a JSON summary; never commit or print passwords, TOTP secrets or code hashes. `mfa-reset` appends to `/opt/dq/state/mfa_resets.json` and skips tables an older database does not have yet.

## COMMANDS
```bash
python3 -m pytest deployment/tests/          # from repo root
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py status|health|deploy <40-hex-sha>
python3 deployment/verify-backup.py <archive.tar.gz>     # quarterly restore drill
node deployment/gcp/sqlite_snapshot.mjs --db PATH --out PATH
python3 deployment/signing-vm/check-drift.py            # CI cert-pin drift gate
```
