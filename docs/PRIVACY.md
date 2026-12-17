# Privacy notice: policy, version and change process

**Version 2, effective 2026-12-17. Served at `/privacy` from `server/public/privacy.html`.** That page is the notice a learner reads; this file records what it covers, what the code enforces, and how to revise it.

Version 2 corrects two statements version 1 got wrong: the notice now lists what the companion sends to the model for either role (the learner's display name, level and XP, verified courses, streak, focus sessions today, module progress, today's quest and coins, plus the Game Master's review and funding figures on their call), and it names Google Cloud as the processor that stores the database, the evidence and the error log, alongside Cloudflare for the edge, R2 backups and Workers AI. `POLICY_VERSION` moved to 2 with it, so every account re-accepts.

## What the notice says

Stored: username, scrypt password hash, display name, study and progress records (sessions, focus timers, quest/daily activity, XP, coins, ledger), drafts and notes, uploaded evidence plus its SHA-256 and review outcome, per-category consent choices with the wording version, notification preferences, and request counters for rate limiting. Not stored: the password itself, any analytics or advertising profile, and any USCI data beyond categories the learner explicitly granted.

Visible to: the learner and the Game Master for that account. No third party, no analytics, no USCI connection by default.

Study help: a question or chat message to Ellie goes to Cloudflare Workers AI with the last few turns and the course/module names; the companion sends the learner's display name, level and XP, verified courses, streak, focus sessions today, module progress, today's quest and coins - for either role, since a learner can open the companion too - and the Game Master's call adds the pending evidence review and the latest funding figure. Evidence files, password hashes, session tokens and consent choices are never sent.

Hosting: the virtual machine, its disk, the evidence folder and the error log are Google Cloud; the edge, the R2 backup copy and the model are Cloudflare; the second backup copy is a separate operator-controlled server.

Retention: until account deletion. Backups are 7 local and 14 per off-site target, so deleted data ages out of backups within roughly two weeks.

Rights: export (JSON plus evidence files) and delete, both self-service from Profile & Settings; per-category consent can be withdrawn at any time, and withdrawal never hides or deletes work already stored.

## What the code enforces

- `POST /api/register` refuses a registration without `acceptPolicy: true` (400) and writes the acceptance in the same transaction as the account.
- `policy_acceptance(player_id, version, accepted)` records which wording version was accepted; `POLICY_VERSION` in `server/server.mjs` is the current one.
- `GET /api/policy` returns `{version, accepted, acceptedAt, privacyPath, termsPath}`; `POST /api/policy/accept` records acceptance for an existing account. Bootstrap carries the same block so every client can render it.
- `GET /privacy` and `GET /terms` serve the pages; both are reachable without signing in.

## Revising it

1. Edit `server/public/privacy.html` (and `terms.html` if the terms change), update the version line on the page, and mirror the summary above.
2. Bump `POLICY_VERSION` in `server/server.mjs`. Existing accounts then show `accepted: false` and the clients ask again at the next session; nothing is retroactively rewritten.
3. Add the version to `docs/PILOT_READINESS.md` evidence and to the release entry when it ships.

A change that alters what is collected or who can see it is a pilot-blocking change: revise the notice before the code ships, not after.
