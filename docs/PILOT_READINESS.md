# Pilot readiness: security, privacy, deployment and operations

Linear: DIP-24. Reviewed 2026-11-20 against master `7fad364` (deployed
`0770958`, 2026-11-17T09:59:46Z).

Verdict: the personal deployment is defensible for the one player it serves.
The pilot gate for **outside learners is not passed**. The blockers are listed
in [Remaining blockers](#remaining-blockers); everything else below is the
evidence that the control exists today.

Owner intent, recorded 2026-12-05: outside learners are the eventual plan, but
not now. That keeps every blocker below live as the gate for that future rather
than a to-do list being worked today, and it means nothing in this document has
been waived.

This review changed two things: the API gained per-user and per-address rate
limiting (`server/server.mjs`, `tests/rate-limit.test.mjs`), and
`deployment/compose.yaml` now sets `DQ_TRUST_PROXY=1` so those limits key on the
real client address behind Caddy. No deployment was performed and no spending
was approved by this review.

## Readiness checklist

| Area | State | Evidence |
| --- | --- | --- |
| Transport and headers | PASS | Caddy TLS + HSTS/nosniff/DENY/referrer; `deployment/Caddyfile` |
| Session and password handling | PASS | scrypt hashes, hashed sessions, `HttpOnly; SameSite=Strict; Secure`; `server.mjs` `auth`/`setCookie` |
| CSRF / cross-site writes | PASS | Origin-vs-Host and `Sec-Fetch-Site` check on every non-GET API call |
| Auth brute-force throttle | PASS | 30 attempts per endpoint per address per 15 minutes |
| General API rate limiting | PASS (new) | 240 requests/min per signed-in user, 60/min per address before sign-in; `tests/rate-limit.test.mjs` |
| Role separation | PASS | master-only evidence/admin routes, player-only mutations; `tests/integration.test.mjs` |
| Single-player invariant | PASS | second registration returns 409; master resolves the sole player; integration test |
| Evidence file handling | PASS with gaps | magic-byte check, 5 MB cap, PDF active-content rejection, per-learner quota, SHA-256 on review and download, `0600`, outside the web root, master-only download |
| Upload content scanning | PASS | PDFs with JavaScript, launch, embedded-file, rich-media or additional actions are refused (`tests/evidence-hardening.test.mjs`), and every evidence upload is scanned by the clamd sidecar before anything is written (`tests/antivirus.test.mjs`); an unreachable scanner refuses the upload |
| Per-learner storage quota | PASS | `DQ_EVIDENCE_QUOTA_BYTES` (default 100 MB) checked before every write; sizes in `evidence_bytes` (a separate table, so a code-only rollback still inserts) |
| Secrets in repository | PASS | tracked-file scan for private keys/API tokens found only the scanner's own pattern |
| Off-host backup | PASS | nightly 03:15 UTC to two providers - rsync over SSH to the daphne host (key-only, source-IP pinned on the target, checksum verified there) and Cloudflare R2 (`diploma-quest-backups`, read back and compared to the local SHA-256) - 7 local / 14 per off-box target; last verified run 2026-12-06T05:32:57Z. GCS was the target until its project's billing was disabled - see blocker 11 |
| Restore drill | PASS | isolated container and fresh-VM restores 2026-11-18; the drill log in `deployment/SIGNING_AND_RECOVERY.md` records each run. The weekly `restore-capability.yml` job restores the newest archive through `dq-ops.py restore_check`, checks its integrity and a row count, and opens or closes one issue per outcome |
| Signing-key recovery | PASS | encrypted export + passphrase in Secret Manager; recovery drill 2026-11-18 |
| Account export / deletion | PASS | `GET /api/export` (zip: manifest + evidence bytes) and `DELETE /api/account` (password + typed word) in Profile & Settings; `tests/account-data.test.mjs` |
| Privacy notice / consent | PASS | `/privacy` and `/terms` (version 1, `docs/PRIVACY.md`); registration refused without acceptance, stored in `policy_acceptance` with its version; `tests/policy.test.mjs` |
| Alerting and error tracking | PASS | `dq-watchdog` (every 15 min, on the host), `dq-uptime` (every 6 h, from outside; a Cloudflare challenge counts as edge-up, not a failure) and `dq-runner-watchdog` (every 15 min, hosted) open and close one GitHub issue per area; GitHub emails the owner |
| Multi-learner support | GAP | schema and registration are single-player by design |
| Penetration test | GAP | none |

## Threat model

Assets:

- Learner personal data: username, nickname, avatar, free-text birthday wish,
  study notes, quiz questions and scores, activity and ledger history.
- School evidence: PDF/PNG/JPEG portal exports or screenshots that may contain a
  student identifier, course names and grades.
- The Game Master account, which can inspect evidence and move money.
- Session cookies and the model provider key (`STUDY_API_KEY`).
- Android signing identity and its recovery material.

Actors and top risks:

| Risk | Control today | Residual |
| --- | --- | --- |
| Credential stuffing / brute force | scrypt, 30 attempts per address per 15 min per auth endpoint; optional TOTP second factor with single-use recovery codes, a five-attempt sign-in challenge and replay refusal | the second factor is opt-in per account; a learner who loses both the phone and the recovery codes needs the operator's `mfa-reset` |
| Session theft | hashed server-side sessions, 7-day expiry, `HttpOnly`, `SameSite=Strict`, `Secure` in production | no device binding or rotation on privilege change; one role per account |
| CSRF | Origin/Host comparison and `Sec-Fetch-Site` on writes, strict cookie | non-browser clients that omit `Origin` pass the header check but still need the session cookie |
| Economy abuse (XP/coins/rewards) | server recomputes every reward, daily caps, one player, funded-week ceiling, arcade wallet separated from redeemable coins | client can still automate legitimate actions up to the caps |
| Evidence exfiltration | evidence lives outside the web root, random filenames, master-only download with `default-src 'none'; sandbox` | a compromised master session exposes everything; no per-file access log |
| Malicious upload | magic-byte allowlist, 5 MB cap, 8 MiB proxy cap, integrity hash, active-content and structure checks in `pdf-guard.mjs`, clamd scan of every upload | signatures lag new malware; a crafted file is only ever downloaded, never rendered by the app |
| Denial of service | per-user and per-address rate limits, Caddy body cap, container limits, and the edge: 50 requests/10 s per IP on `/api/*`, scanner-path blocks, empty-User-Agent block, Bot Fight Mode, DDoS mitigation, TLS strict | single VM, SQLite single-writer, in-process counters reset on restart |
| Model data leakage | key stays server-side, one provider endpoint, 20 questions/learner/day | module context and the learner's question are sent to Cloudflare Workers AI; no DPA recorded here; the learner can type personal data into the prompt |
| Supply chain | pinned image digests, no npm dependencies, Dependabot for the compose pins | GitHub Actions are not digest-pinned in every workflow; the Bitbucket attestation job pins its runner image by digest |
| Operator error | backup before deploy, deploy-history rollback, protected master | no staged environment; the production VM also hosts both CI runners |

## Secrets review

- No secrets are tracked. A scan of every tracked file for private-key blocks,
  `sk-` tokens, AWS access keys and Slack tokens returned only the pattern
  literal inside `scripts/git/smart-commit-push.sh`, which is the pre-commit
  scanner itself.
- Production secrets live in `/opt/dq/secrets/` (runner-only) and reach the API
  as compose environment variables: `STUDY_API_URL`, `STUDY_API_KEY`,
  `STUDY_MODEL`. `DQ_SECURE_COOKIE=1` and `DQ_TRUST_PROXY=1` are non-secret.
- Signing material never sits in the repository. GitHub Actions secrets hold the
  Android key and passwords; the encrypted recovery export and the
  passphrase-protected recovery key are in
  `gs://diploma-quest-backups-one-moon/signing-recovery/20261118/`, and the
  passphrase is in Secret Manager (the production service account gets 403).
- Rotation is manual. A leaked key is replaced by editing
  `/opt/dq/secrets/deployment.env` and restarting the stack; there is no
  scheduled rotation.

## Data inventory and retention

| Table | Contents | Sensitivity | Retention today |
| --- | --- | --- | --- |
| `users` | username, scrypt hash, role, created | personal | indefinite |
| `players` | nickname, avatar | personal | indefinite |
| `sessions` | hashed token, expiry | credential | 7 days, swept hourly |
| `invites` | hashed invite, expiry | credential | 72 hours, swept hourly |
| `activity`, `ledger` | XP/coin history, refs | behavioural | indefinite |
| `weekly_funds`, `claims`, `milestone_claims`, `mystery_claims`, `birthday_gift_claims`, `birthday_wishes`, `course_xp` | economy and credit state | financial/behavioural | indefinite |
| `evidence` + `data/evidence/` | course rows and attached portal files | school record, potentially PII | indefinite |
| `evidence_audits` | automated audit verdicts per evidence file | school record | indefinite |
| `official` | accepted course credits | school record | indefinite |
| `school_snapshots` | pasted USCI course schedule copies | school record, manually supplied | indefinite |
| `school_snapshot_bytes` | byte counts for attached schedule snapshots | system bookkeeping | indefinite |
| `study_quizzes` | generated questions, score | behavioural | indefinite |
| `study_questions` | daily model-question counter (`player_id` holds a **user** id) | behavioural | indefinite |
| `study_notes` | learner-authored prompt and answer text | personal, learner-typed | indefinite |
| `study_streaks`, `streak_shields`, `weekly_goals`, `review_sets`, `daily_battle_results`, `player_gear`, `player_loadout`, `player_powers`, `casino`, `high_roller`, `world_bosses`, `focus_sessions`, `focus_plots`, `trail_claims` | game state; focus sessions are transient, focus plots are the permanent garden record, trail claims are the study-trail board | behavioural | streak/casino/high_roller/weekly_goals/review_sets/daily_battle_results/gear/loadout/powers/world_bosses/focus_plots/trail_claims indefinite, focus session replaced or deleted |
| `daily_battles`, `game_events` | shared daily question sets and Game Master event windows — global, not learner-owned | behavioural | indefinite |
| `study_checkins` | daily Ellie check-in counter | behavioural | indefinite |
| `notifications`, `notification_clears` | server-owned inbox and per-user clear watermark | behavioural | indefinite |
| `ext_records`, `ext_links` | normalized external academic records and curriculum mappings (USCI bridge, DIP-50) | school record | indefinite |
| `coursework_drafts`, `coursework_checkpoints` | learner work-in-progress and resume positions (DIP-53) | personal, potentially sensitive | indefinite; explicit discard tombstones the draft (content purged, revision kept) |
| `usci_syncs` | read-only source sync attempts: source time, counts, status and reasons (DIP-51) | behavioural | indefinite |
| `birthday_wishes` | free-text wish | personal, potentially sensitive | indefinite |
| `onboarding`, `birthday_events`, `christmas_crackers` | completion, event state and the seasonal daily cracker | behavioural | indefinite |
| Backup archives | full database and evidence | as above | 7 local, 14 on each off-box target (rsync over SSH to daphne, Cloudflare R2) |

There is no automatic expiry for learner content. That is acceptable for one
consenting adult and is a blocker for outside learners.

## Export and deletion runbook

Learners export and delete their own data through the app: `GET /api/export`
builds a zip of `export.json` plus the evidence files, and `DELETE /api/account`
requires the password and the typed word, purges every learner row in the order
below, removes the evidence files and revokes the session
(`tests/account-data.test.mjs`). This runbook is what the operator still runs by
hand where the endpoints cannot reach: replaying a deletion after a restore,
and purging rows from archives taken before a deletion. Run it against a
stopped API or inside a maintenance window so no write races the copy.

Export (per learner):

1. `docker exec deployment-api-1 node -e "..."` or `sqlite3` against a copy of
   `quest.sqlite` after `PRAGMA wal_checkpoint(TRUNCATE)`.
2. Select every row keyed by the player id from the tables above, plus
   `study_quizzes`/`study_questions`/`onboarding`/`birthday_events`/`sessions`
   keyed by the user id, the `christmas_crackers` rows keyed by the player id,
   and the `evidence` rows.
3. Copy the referenced files from `data/evidence/`, publish a manifest of
   filename + SHA-256, and hand the archive to the learner over an authenticated
   channel. Do not email a raw database.

Deletion (per learner). The schema has almost no `ON DELETE CASCADE`, so order
matters; collect evidence filenames before deleting rows. Hold the backup lock
for the whole commit-to-removal window, or a scheduled copy can capture the
database after the `COMMIT` (no learner rows) and the evidence files before the
`rm` (still present), leaving files that the restore replay cannot find:

```bash
systemctl stop dq-backup.timer          # no new run can start
# The lock blocks until an in-flight copy finishes; the deletion then owns it.
flock /opt/dq/state/backup.lock -c '
  # run the SQL below, rm the collected files, append the deletion record
'
systemctl start dq-backup.timer
```

`dq-backup.timer` runs the script with `DQ_BACKUP_SKIP_IF_LOCKED=1`, so a
scheduled run that finds the lock held logs `SKIP` and copies nothing. The
manual and pre-deploy paths wait up to 120 s and then fail, so a deploy cannot
proceed on a backup that never ran and keeps most of its 300 s backup window
for the copy itself. The lock lives in the installed script: run
`deployment/gcp/install-ops.sh` on the host after this change, or the timer and
the deploy keep the previous `/opt/dq/bin/dq-backup.sh`.

```sql
BEGIN IMMEDIATE;
DELETE FROM birthday_wishes
  WHERE claim_id IN (SELECT id FROM claims WHERE player_id=:pid);
DELETE FROM birthday_gift_claims WHERE player_id=:pid;
DELETE FROM official              WHERE player_id=:pid;
DELETE FROM school_snapshot_bytes WHERE player_id=:pid;
DELETE FROM school_snapshots    WHERE player_id=:pid;
DELETE FROM evidence_bytes        WHERE player_id=:pid;
DELETE FROM evidence_audits       WHERE player_id=:pid;
DELETE FROM evidence              WHERE player_id=:pid;  -- collect filenames first
DELETE FROM claims                WHERE player_id=:pid;
DELETE FROM milestone_claims      WHERE player_id=:pid;
DELETE FROM mystery_claims        WHERE player_id=:pid;
DELETE FROM course_xp             WHERE player_id=:pid;
DELETE FROM activity              WHERE player_id=:pid;
DELETE FROM ledger                WHERE player_id=:pid;
DELETE FROM weekly_funds          WHERE player_id=:pid;
DELETE FROM casino                WHERE player_id=:pid;
DELETE FROM high_roller           WHERE player_id=:pid;
DELETE FROM world_bosses          WHERE player_id=:pid;
DELETE FROM study_streaks         WHERE player_id=:pid;
DELETE FROM streak_shields        WHERE player_id=:pid;
DELETE FROM weekly_goals          WHERE player_id=:pid;
DELETE FROM review_sets           WHERE player_id=:pid;
DELETE FROM daily_battle_results  WHERE player_id=:pid;
DELETE FROM player_gear           WHERE player_id=:pid;
DELETE FROM player_loadout        WHERE player_id=:pid;
DELETE FROM player_powers         WHERE player_id=:pid;
DELETE FROM study_notes           WHERE player_id=:pid;
DELETE FROM focus_sessions        WHERE player_id=:pid;
DELETE FROM focus_plots           WHERE player_id=:pid;
DELETE FROM trail_claims          WHERE player_id=:pid;
DELETE FROM study_quizzes         WHERE user_id=:uid;
DELETE FROM study_questions       WHERE player_id=:uid;  -- holds a user id
DELETE FROM study_checkins        WHERE player_id=:uid;  -- holds a user id
DELETE FROM onboarding            WHERE user_id=:uid;
DELETE FROM birthday_events       WHERE user_id=:uid;
DELETE FROM christmas_crackers    WHERE player_id=:pid;
DELETE FROM notifications         WHERE user_id=:uid;
DELETE FROM notification_clears   WHERE user_id=:uid;
DELETE FROM notification_prefs    WHERE user_id=:uid;
DELETE FROM consents              WHERE player_id=:pid;
DELETE FROM policy_acceptance     WHERE player_id=:pid;
DELETE FROM ext_links             WHERE player_id=:pid;
DELETE FROM ext_records           WHERE player_id=:pid;
DELETE FROM coursework_drafts     WHERE player_id=:pid;
DELETE FROM coursework_checkpoints WHERE player_id=:pid;
DELETE FROM usci_syncs WHERE player_id=:pid;
DELETE FROM mfa_recovery          WHERE user_id=:uid;
DELETE FROM mfa_challenges        WHERE user_id=:uid;
DELETE FROM mfa_secrets           WHERE user_id=:uid;
DELETE FROM sessions              WHERE user_id=:uid;
DELETE FROM players               WHERE id=:pid;
DELETE FROM users                 WHERE id=:uid;
COMMIT;
```

Then `rm` the collected evidence files and confirm the remaining archive is
consistent: `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, and a count of
zero in every table above for that id.

Backups taken before the deletion still hold the learner's rows and evidence
files, so a later restore would reinstate them. Finish with a purge: expire the
14 retained archives on each off-box target (`/home/vivi/dq-backups` on daphne
and the `diploma-quest-backups` R2 bucket) plus the 7 local tars, or add the
learner to the deletion list and re-apply it after every restore as described in
the backup section below.

Keep that deletion list outside both the repository and the backup bucket, or a
restore will bring the record back with the data it protects. The operator's
record of deletions is `/opt/dq/state/deletions.txt` on the VM (mode `0600`,
owned by root like the rest of `/opt/dq/state`, holding one
`date<TAB>learner id<TAB>username<TAB>comma-separated evidence filenames` line
per deletion) plus a copy in the operator's password manager; neither is
uploaded by `dq-backup.sh`. After any restore, read the list, re-run the
deletion sequence for every entry, and `rm` the recorded evidence filenames
even when the restored database no longer has the rows that referenced them;
only then resume traffic. If the VM is rebuilt, the password-manager copy
recreates the file before the first restore is accepted as complete.

Verified 2026-11-20 against a seeded database, and re-verified 2026-12-01 by
`server/tests/deletion.test.mjs`, which seeds one row in every learner-keyed
table, runs this sequence, sweeps the live schema for any `player_id`/`user_id`
table the list missed, and checks `foreign_key_check`/`integrity_check`. New
learner tables must be added to both this list and the test; the sweep fails
the build if they are not.

## Backup, restore and incident recovery

- `deployment/gcp/dq-backup.sh` holds `/opt/dq/state/backup.lock` for the whole
  run, so a copy cannot overlap a deletion (the timer skips when it is held;
  the manual and pre-deploy paths wait, then fail), then checkpoints WAL
  inside the API container, stages
  the `deployment_quest-data` volume, writes a `0600` tar, records size and
  SHA-256, pushes it to two off-box targets - over SSH to
  `/home/vivi/dq-backups` on daphne and to the `diploma-quest-backups` R2 bucket
  through rclone - reads each copy back and compares it to the local digest,
  and prunes to 7 local / 14 archives per target. `dq-backup.timer` runs daily
  at 03:15 UTC. The daphne `authorized_keys` entry is pinned with `from=` to the
  production IP, so if that IP ever changes the backup fails closed until the
  pin is updated; the R2 credential is `/opt/dq/backup-r2.env` (root-only, never
  written by a deploy) and is scoped to that bucket alone - Object Read & Write
  on `diploma-quest-backups`, refused on every other bucket - which is why the
  script passes `--s3-no-check-bucket` (the bucket probe 403s for a scoped key).
  A deploy installs this script with the helper bundle, so the host copy is the
  released one. A failure at either target blocks deploys by design.
- Last verified run: `2026-12-06T15:02:23Z`, 14,459 bytes, SHA-256
  `81bbfc5f3e2d981d965dbd23b3fe28df1e38a8af6cc732102caaffa90f738451`
  (`/opt/dq/state/backup_state.json` carries the current one and both targets).
- Restore was exercised twice on 2026-11-18: an isolated container boot and a
  fresh VM with no service account. Both restored the same account, ledger,
  evidence metadata, claims, funds and notes, and survived a restart. The fresh
  VM had no network, ports or production credentials. See the drill log in
  `deployment/SIGNING_AND_RECOVERY.md`.
  Original-password login and a full RTO measurement were not part of the drill.
- After any restore, re-apply the deletion list before the service takes traffic
  again: run the per-learner deletion procedure above for every learner on it, or
  a pre-deletion archive silently reinstates deleted learner data.
- Recovery point objective is therefore up to 24 hours; recovery time objective
  is unmeasured.
- Signing recovery is separate and already drilled: a disposable QEMU VM signed
  with the real key and verified the production certificate without the
  temporary transport key.
- Incident path today: `dq-ops.py` exposes `restart`, `rollback`,
  `backup_check`, `restore_check` and `recover` through
  `.github/workflows/dq-deploy.yml` / `dq-maintenance.yml`. There is no paging:
  `dq-watchdog` opens (and later closes) a GitHub issue when the public routes,
  the last backup's status and age, the container state or disk headroom go
  wrong, and GitHub emails the owner; a failed backup also sets `last_status`
  in the state file.

## Rate limiting and abuse controls

| Control | Limit | Key |
| --- | --- | --- |
| Auth attempts | 30 per 15 minutes per endpoint | client address |
| API requests, signed in | 240 per minute | user id |
| API requests, signed out | 60 per minute | client address |
| Ellie questions (ask/explain/chat/quiz) | 20 per local day (`STUDY_DAILY_CAP`) | user |
| Rewarded focus sessions | 2 per local day, shared by both paths | player |
| Module reviews | 3 per local day; first review 7 days after practice | player |
| Quiz scoring | 1 per module per local day | player |
| Funded study coins | 60 per funded week | player |

The limiter is a fixed 60-second window held in process memory. A restart clears
it, and it is per instance. `429` responses carry `Retry-After`.
`/api/bootstrap` is deliberately unlimited: it is the container health check
and a read-only state probe.

Client addresses: the API publishes on `127.0.0.1:3000` and Caddy is its only
peer. Caddy replaces any client-supplied `X-Forwarded-For` with the observed
connection address, so with `DQ_TRUST_PROXY=1` the last hop is the real client.
Without that flag the server uses the socket address, which behind the proxy
would be the proxy itself. Since 2026-12-17 Caddy also stamps
`X-DQ-Proxy-Secret` from `DQ_PROXY_SECRET`, and the API honours the forwarded
address only when that value matches - so a compromised container sharing a
network (the evidence scanner does) cannot forge a client address and hand
itself a fresh per-address budget. `tests/proxy-trust.test.mjs` drives both
directions. Compose defaults the value to empty so a restart never breaks, and
the requirement is enforced where a release is decided: `dq-ops.py deploy`
refuses to land a commit while the deployment environment has no non-empty
`DQ_PROXY_SECRET` (`tests/test_proxy_secret_gate.py`). Rollback and recovery call
the deploy path directly and stay available through an outage. Until the line is
added, the running API keeps the old behaviour and warns once at boot.

## Upload safety

`POST /api/evidence` and CSV staging accept attachments as base64 in JSON.

- Body limit: 7 MB in the app, 8 MB at Caddy, 5 MB decoded file, minimum 8 bytes.
- Type check: leading bytes must be `%PDF-`, PNG magic or JPEG `FF D8 FF`.
- Integrity: SHA-256 stored with the row and re-checked on review and on
  download; a mismatch returns 409.
- Storage: `data/evidence/<uuid>.<ext>` with `0600`, directory `0700`, outside
  the served web root; filenames are random, never learner-supplied.
- Serving: master only, `Content-Disposition: attachment`,
  `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src
  'none'; sandbox`.
- CSV import is metadata-only and capped at 120 KB, 300 rows, 25,000-character
  fields; accepted credit still requires the original attachment and a manual
  review.

Controls: PDF names are decoded (including `#XX` escapes) before the
active-content check, and each learner has a 100 MB byte quota
(`DQ_EVIDENCE_QUOTA_BYTES`); PDFs with active content or a damaged, oversized
structure are refused by `pdf-guard.mjs`, and every upload is scanned by the
clamd sidecar before anything is written (refusals and scanner outages log
`evidence_scan_refused` / `evidence_scan_unavailable`). Gaps: no cap on the
number of evidence rows, and a clean scan leaves no log line.

## Auth and isolation evidence

`tests/integration.test.mjs` proves: a second setup is refused, a second
registration returns 409 with the one-player message, a fresh invitation cannot
register a second player, a rejected registration leaves no user, an invite is
single-use, a player gets 403 on master routes, the master gets 403 on
player-only onboarding, and the master resolves the original player rather than
a second identity. `tests/rate-limit.test.mjs` proves the new per-user and
per-address windows, their separation, and `Retry-After`.

There is no tenant model. "Isolation" here means the single-player invariant and
the master/player split, not multi-tenant separation. Supporting cohorts would
need a player-ownership column on every table and a rewrite of the registration
gate; [`ORGANIZATIONS.md`](ORGANIZATIONS.md) sketches that schema delta (orgs with a
term and seat cap, memberships, cohorts with their instructor link, a nullable
`players.org_id`, and the user-keyed tables the scope has to cover too), the
invariants it must not break and the five questions a partner has to answer before
it is built.

## Policy and regulatory applicability

Not legal advice; confirm with counsel before an institutional pilot.

- **FERPA**: relevant if a school deploys this and the operator acts as a school
  official with legitimate educational interest, or if a parent or eligible
  student gives signed written consent to disclose education records. The
  school-official case needs an institutional agreement, not just the app. Today
  the project is personal and makes no institutional claim.
- **COPPA**: do not invite US learners under 13 without verifiable parental
  consent. The target learner is an adult diploma student; state that in the
  pilot terms.
- **GDPR / UK GDPR / CCPA**: if any learner is in the EU, UK or California, the
  operator needs a lawful basis, a privacy notice, access/export/erasure
  handling (the runbook above), retention limits, and processor terms with
  Google Cloud (hosting, backups) and Cloudflare (Workers AI). The privacy
  notice, terms and self-service export/erasure now exist (version 1, `/privacy`
  and `/terms`, `docs/PRIVACY.md`); a recorded lawful basis, retention limits
  and the processor terms do not.
- **Accessibility**: WCAG 2.2 AA is tracked separately in DIP-21. It is a quality
  and procurement gate, not a US legal prerequisite for a private pilot.
- **Claims**: the affiliation disclaimer ("Not affiliated with USCI") is
  required on every surface, and no certification or accreditation language may
  be added.

## Commercial deployment, cost, observability and rollback

Current production is the personal deployment at `quest.pixelthis.app` on
`diploma-quest-vm` (`n2-standard-4`, 100 GiB `pd-balanced`, `us-central1-a`):
about $152/month at list price, measured in `deployment/gcp/README.md`. The same
VM also runs the deploy runner and the Android emulator runner.

A commercial pilot should not reuse that host:

- Separate GCP project and VM, separate data volume and backup bucket, no CI
  runners on the serving host. A smaller `e2` instance is sufficient for one
  learner; pricing was not quoted here.
- Same shape otherwise: pinned Node 24 image, read-only app mount, loopback API,
  Caddy TLS, `DQ_SECURE_COOKIE=1`, `DQ_TRUST_PROXY=1`.
- Model usage is billed to the operator's Cloudflare account; the only
  application-level bound is 20 questions per learner per day. No spend cap is
  configured in this repository.
- Static assets and fonts are self-hosted; the only recurring third-party costs
  are compute, disk, backup storage, egress, the model provider, and Codemagic
  for iOS builds.

Observability today: Docker `json-file` logs rotated at 10 MB × 3 per container,
Caddy's request log, the container health check every 30 s, `dq-public-health`
(manual or request-file triggered, not scheduled), `backup_state.json`, and
`deploy_history.json`. On top of that, since 2026-12-17 (DIP-195) the API counts
every response into one-minute buckets with its latency, reads host CPU, memory
and disk from `/proc` and `statfs`, and keeps the last 40 5xx traces in memory;
the Game Master's **Operations** panel charts the last hour of p95 latency with
the three host gauges and lists the recent traces. A 5xx answers with
`X-DQ-Error-Id` and the same id in its body, and every trace is appended to
`<data>/logs/app.log` (rotated at 5 MB, one old copy), which rides the daily
off-box archive because the backup stages the whole data volume except the live
database files - so the error trail survives a lost host, with an RPO of one
backup cycle. Caddy's own access log stays host-local; there is still no
third-party error tracker, no time-series database and no dashboard vendor, and
the uptime alerting remains the `dq-watchdog` and `dq-uptime` issue-per-incident
flow.

Rollback: `dq-ops.py rollback` redeploys a previous SHA from
`deploy_history.json` (10 entries), and deploy is backup-guarded. Schema changes
are additive and guarded (`PRAGMA table_info` + `ALTER TABLE`), so older code
tolerates a newer schema; a rollback that removes a column would not be
reversible without a backup. Take a backup immediately before any deploy that
touches the schema.

Change control: master is protected with required checks `integration`,
`web-check`, `ui-smoke`, and review threads must be resolved before merge.
Production deploy runs through the `production` environment, which today
enforces only a branch policy: it does not require a named reviewer, and
master protection allows zero approving reviews. GitHub does not let a pull
request author or a deploy initiator approve their own review, and the
account has one human identity, so a required reviewer cannot be added
without a second collaborator. That is a documented gap, not an enforced
control: until a second identity exists, every deploy still passes the
backup gate, the exact-commit dedicated-emulator gate and the deploy-history
rollback path, and the deploy history is the audit trail.

`.github/CODEOWNERS` already names the owner for every path, so enabling the
two settings once a second identity has write access is three changes and no
file hunt: add that account to `CODEOWNERS`, turn on "Require review from
Code Owners" on the `master` rule, and add it as a required reviewer on the
`production` environment **with "Prevent self-review" ticked**. That last box
is a separate setting: without it a required reviewer may approve the
deployment they started themselves, so the gate would not require a second
person at all. Until then, do not enable either one alone: code-owner review
with one identity blocks every merge, and a required environment reviewer
with one identity blocks every deploy, because a pull request cannot be
approved by its author and, with self-review prevented, a deployment cannot
be approved by the person who started it.

## Remaining blockers

1. **Self-service export and deletion (resolved 2026-12-06).** Profile & Settings now has
   **Export my data** — one zip holding `export.json` (account, progress, ledger, notes,
   drafts, consent, evidence metadata) plus the evidence files themselves — and **Delete my
   account**, which requires the password and the typed word, purges every learner row in
   the documented order, removes the evidence files, revokes the session and leaves the
   Game Master account untouched. Both are player-only; the operator runbook stays for
   restores. `tests/account-data.test.mjs` proves the archive contents, the three refusal
   cases, the purge and the file removal.
2. **Privacy notice, terms and consent capture (resolved 2026-12-06).** `/privacy` and
   `/terms` are served pages at version 1 (`docs/PRIVACY.md` and `docs/TERMS.md` record
   the policy and the revision process). `POST /api/register` refuses an account without
   `acceptPolicy: true` and records the acceptance with the version it covers in
   `policy_acceptance`; bootstrap and `GET /api/policy` expose it, and `POST
   /api/policy/accept` re-records it for an existing account after a revision. Every
   client asks at signup: a required checkbox on the web form, a checkbox that gates the
   Join button on Android, and a toggle on iOS. `tests/policy.test.mjs` covers the gate,
   the re-ask and the public pages.
3. **Antivirus scanning (resolved 2026-12-06, hardened 2026-12-17).** A
   `clamav/clamav:stable` sidecar runs beside the API with signatures in a named volume, and
   `server/clamav.mjs` speaks clamd's INSTREAM protocol: every evidence upload is scanned
   before anything is written, a flagged file is refused with 422, and an unreachable scanner
   refuses the upload with 503 rather than storing it unscanned. `tests/antivirus.test.mjs`
   drives a fake clamd over the real protocol for the clean, flagged and unavailable cases.
   The sidecar parses untrusted uploads, so `deployment/compose.yaml` pins its image by digest
   and runs it with a read-only root filesystem (tmpfs only where the daemons write), every
   capability dropped except the four its own entrypoint needs, `no-new-privileges`, and a
   `clamnet` network that only the API joins; `deployment/tests/test_compose_hardening.py`
   enforces each of those. An operator ran the pinned image under exactly that config on
   2026-12-17 and confirmed it starts and answers clean and EICAR through `server/clamav.mjs`;
   that check is manual, not a CI artifact. Residual: inbound is API-only, but freshclam keeps
   outbound internet for signature updates, so a compromised scanner could exfiltrate the bytes
   it scans. The first start of the sidecar needs a few minutes to download signatures, and
   uploads answer 503 until it is ready - by design, so a broken scanner cannot become a silent
   unscanned upload.
4. **Edge rules (resolved 2026-12-07).** `quest.pixelthis.app` is behind Cloudflare: orange
   record, TLS Full (strict), Caddy trusting only Cloudflare's published ranges for the client
   address, and the deploy gate matching the origin's `X-DQ-Instance` through the edge. On top
   of that the zone carries three rules, each verified from outside: a custom ruleset that
   blocks common scanner paths (`/wp-*`, `xmlrpc.php`, `/phpmyadmin`, `/.env`, `/.git`) and
   `/api/*` requests with an empty User-Agent, a rate-limit rule (per IP per colo, 50 requests
   per 10 seconds on `/api/*`, block for 10 seconds), and Bot Fight Mode. DDoS mitigation,
   origin-IP hiding and the browser integrity check apply as well. Free-plan limits are five
   custom rules and one rate-limit rule; the in-memory limiter stays as the per-account guard.
5. **Alerting (resolved 2026-12-06).** Three scheduled workflows close the gap: `dq-watchdog`
   runs every 15 minutes on the deploy runner (no billed minutes) and checks the public
   routes through Caddy, the last backup's status and age, container state and disk
   headroom; `dq-uptime` runs every six hours from a GitHub-hosted runner and probes the
   public origin and certificate from outside, which is the check that still fires when the
   host itself is down (a Cloudflare challenge means the edge is up but the origin is
   unverified, so it does not open the issue); `dq-runner-watchdog` runs every 15 minutes on
   a hosted runner and opens one issue when a release label has no online runner, covering
   the host-down case the host watchdog cannot report. Each opens one issue per area on
   failure and closes it on recovery, and GitHub emails the repository owner. Because all
   three share the GitHub account and (for two of them) the production host they guard, a
   second zero-secret line runs outside them: the Bitbucket Cloud `public-attestation`
   pipeline (weekly once its schedule is created in the Bitbucket UI) (`bitbucket-pipelines.yml` + `scripts/attest_public_surface.py`) downloads the
   served APK and IPA, checks the APK against the pinned signing certificate and its published
   digest, probes the public routes/headers/TLS, and fails when the GitHub watchdogs have gone
   silent. The schedule itself is created once in the Bitbucket UI (Pipelines > Schedules) and
   is the only manual setup step. A 5xx burst
   inside a 15-minute window still surfaces through the container check rather than a
   per-request alert - error tracking (Sentry or equivalent) remains a later addition.
6. **Single-player schema.** A multi-learner pilot needs a tenancy change, not a
   configuration change.
7. **Production was behind master (resolved 2026-12-05).** The last successful
   deploy had been `a2508ae` (2026-11-28, #112) with master 31 commits ahead,
   including the USCI workspace, coursework drafts, consent capture,
   reconciliation and the read-only source layer. Two 2026-12-05 deploys failed
   before changing anything: the pre-deploy backup (GCS billing disabled) and
   the public-routing gate pinning `lock.pixelthis.app` to this VM after that
   hostname moved to a Cloudflare worker (#116). The fixes - the off-box backup
   repointed to the daphne host over SFTP (#151) and the lock host removed from
   the deploy gate (#153, helper version 5) - landed, and the dispatch deploy
   of `d8245d8` (run 47493483327) succeeded: production now serves master.
   Two workflows can deploy - `dq-release` on a `release-request.txt` edit and
   `dq-deploy` on dispatch - so check both before claiming what is served.
   (An earlier revision of this line read only `dq-deploy` and wrongly
   concluded that the 2026-11-26 and 2026-11-28 releases never ran.)
8. **Data-processing terms are not confirmed** for Google Cloud (the DPA rides accepted
   terms but its application to this account is unconfirmed) and **not generated** for
   Cloudflare, which sees the edge, the model and the full archive in R2. The backup VM
   is the operator's own second Google Cloud VM in the same project, presumed covered by
   the same DPA pending the same confirmation, and it needs an internal
   retention/deletion note.
   [`DATA_PROCESSING.md`](DATA_PROCESSING.md) records what reaches each processor,
   which click-through agreement closes each cloud one, the one-paragraph arrangement
   the backup host needs (data, retention, deletion duty), the questions to put to
   them and the receipt to keep; arranging all three is the operator's step, and an
   institutional pilot should not start before it.
9. **MFA and account recovery (resolved 2026-12-17).** A learner can turn on a TOTP second
   factor from any client: the secret is confirmed with one code before it activates, ten
   single-use recovery codes come back once, and signing in then needs the password plus a
   code. Turning it off needs the password and a live code and signs every other device out,
   and the password change route already revokes the rest. The operator clears a lost second
   factor with `dq-ops.py mfa-reset <username>`, which appends to
   `/opt/dq/state/mfa_resets.json`; `tests/mfa.test.mjs` covers enrollment, the challenge,
   recovery, replay, disabling, the operator reset and the export staying credential-free.
   The second factor stays opt-in, and a lost password is still an operator task.
10. **No external penetration test.** [`SECURITY_ASSESSMENT.md`](SECURITY_ASSESSMENT.md)
    records a white-box self-assessment (what is already mitigated, seven findings with
    their status) and the commissioning brief: scope, rules of engagement, deliverables,
    pass criteria and what has to exist first (a staging instance). It is not a
    substitute for the external test.
11. **Off-host backups failed from 2026-12-02 to 2026-12-05 (resolved).** The GCP
    project's billing account is disabled, so every `dq-backup.sh` run checkpointed
    SQLite and then failed at the GCS upload. The pre-deploy backup is a hard gate
    in `dq-ops deploy`, so **deploys aborted**: the 2026-12-05 release request
    failed this way and changed nothing - production stayed on `a2508ae`. Resolved
    the same day by repointing the off-box target to the daphne host over SFTP
    (dedicated key, `from=` pinned to the production IP, checksum verified after
    upload); a real backup then succeeded. A second target, Cloudflare R2
    (`diploma-quest-backups`), was added on 2026-12-06 with the same read-back
    comparison, so one provider's outage cannot leave a backup that only looks
    uploaded. GCS remains unusable while billing is off, so do not point the
    script back at it without a live project. Evidence:
    `/var/log/dq-backup.log`, `/opt/dq/state/backup_state.json`
    (`offbox_target: sftp://vivi@34.170.63.175:/home/vivi/dq-backups`,
    `offbox_r2_target: r2://diploma-quest-backups`).

Item 8 (data-processing terms) still gates a non-owner account, and item 6 (single-player
schema) gates a second learner; items 9-10 gate institutional use. Items 1, 2, 3, 4, 5 and 7
are closed and carry their evidence above.

## Verification commands

```bash
cd server
node --check server.mjs
npm test                                   # every tests/*.test.mjs, incl. tests/rate-limit.test.mjs,
                                           # tests/antivirus.test.mjs, tests/account-data.test.mjs,
                                           # tests/evidence-hardening.test.mjs
```

Manual rate-limit probe (expects 429 with `Retry-After` after the window):

```bash
(
  trap 'kill "$srv" 2>/dev/null; wait "$srv" 2>/dev/null' EXIT
  DQ_TRUST_PROXY=1 DQ_ANON_RATE_PER_MIN=4 PORT=3212 node server.mjs &
  srv=$!
  for i in $(seq 1 50); do
    curl -fsS -o /dev/null http://127.0.0.1:3212/api/bootstrap && break
    sleep 0.2
  done
  for i in 1 2 3 4 5; do
    curl -s -o /dev/null -w '%{http_code} retry-after=%header{retry-after}\n' \
      -H 'X-Forwarded-For: 203.0.113.7' http://127.0.0.1:3212/api/state
  done
)
```

The subshell makes the `EXIT` trap run when the probe ends, so a second run
cannot talk to the first probe's server. The readiness loop waits up to ten
seconds for the exempt `/api/bootstrap` probe, and the last line of each result
shows the `Retry-After` header the 429 carries.
