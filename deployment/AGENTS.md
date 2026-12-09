# deployment

## OVERVIEW
Host-independent deployment and ops artifacts for `quest.pixelthis.app` on Google Cloud (`diploma-quest-vm`). Authoritative host and provisioning docs: `gcp/README.md`. Earned a file: distinct ops domain with its own configs, signing material, publisher gates, and 12 pytest gates.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| Production shape | `compose.yaml` + `Caddyfile` | Caddy does ACME HTTP-01 TLS, api :3000 (`node:24-bookworm-slim`), data in the `deployment_quest-data` volume, never the checkout |
| Host provisioning/ops | `gcp/` | `provision-host.sh`, `dq-ops.py` (deploy/backup/health), systemd backup timer, `register-runner.sh`, `cloudflared-dq.service` |
| Signing identity + recovery | `android-signing-identity.json` + `SIGNING_AND_RECOVERY.md` + `signing-recovery/` + `signing-vm/` | pinned cert the publisher verifies; off-host recovery copies and drills |
| Public APK gates | `apk_contract.py` + `verify_apk_signature.py` + `upgrade-baseline.json` | publisher verifies manifest (commit/run id/SHA-256) and pinned cert before replacing `/apk/diploma-quest-latest.apk` |
| Deploy triggers | `*-request.txt` (5 files) | append-only history ledgers; editing the file on master IS the workflow trigger |
| Ops test gates | `tests/` | 12 pytest files: publisher, apk contract, backup integrity, DNS gate, restore drill, workflow runner guard |
| iOS sideload | `compose.yaml` ipa mount + `docs/IOS_SIDELOAD.md` | `altstore.json` advertises a build only while `server/public/ipa/release.json` and its archive agree |
| Lock surface | `Caddyfile` second site block | `lock.pixelthis.app` proxies to the same api; `DQ_LOCK_DOMAIN` + countdown env; DNS must be a direct A record (no IPv6, no Cloudflare proxy) |

## CONVENTIONS
- `DQ_SECURE_COOKIE=1` in production; production data is the named Docker volume, never the git checkout.
- Request files are append-only ledgers: append a dated line and push master to fire the workflow.
- Release candidates stage on the runner host at `/var/lib/diploma-quest/release-candidates/<commit>/<run>/`; the publisher reads the staged copy first, the uploaded artifact is fallback. Staged snapshots are runner-writable, so they are diagnostic hints — gating decisions still need the Actions log or an uploaded artifact.
- The emulator runner has one slot: `integration`/`web-check`/`ui-smoke` sitting QUEUED means the slot is busy (a master push holds it ~30 min), not a broken workflow.

## ANTI-PATTERNS
- NEVER invoke the legacy root `refresh_apk` helper: it published debug builds and is gone for good.
- NEVER commit APKs or unsigned IPAs (`server/public/apk/`, `server/public/ipa/` are untracked); a deploy must never revert the public installer to a committed copy.
- NEVER regenerate the production signing key as routine setup; reuse the configured `DQ_RELEASE_*` identity.
- NEVER truncate or rewrite `*-request.txt` history; append only.
- NEVER re-run or bypass required checks to move a job to the front of the emulator queue.

## COMMANDS
```bash
# deploy/health: append a line to deployment/<name>-request.txt and push master
uv run --no-project --with pytest==9.2.0 --with pyyaml==6.0.3 --with cryptography==49.0.0 pytest -p no:cacheprovider deployment/tests -q
```

## NOTES
- After moving the runners to a new host, recreate the one-time host dirs: `/var/lib/diploma-quest/release-candidates` (owner `dq-android`, 0755) and `ci-diagnostics` (14-day prune of staged instrumentation reports).
- Upgrade-test baselines pin in `upgrade-baseline.json` and live at `/opt/dq/state/upgrade-baselines/<version_code>.apk`, outside the publisher's two-version retention.
- `dq-ops deploy` probes the lock host routes itself (redirect to `/lock/`, HTML, countdown JSON and PNG) and gates DNS per hostname before a release counts as green.
