# Diploma Quest v3 · The Next Chapter

A **runnable local-first full-stack app** with a dark game UI, 28 course tracking entries and 170 companion modules imported from the original USCI study walkthrough. Preserves the $25/week economy and a concealed Easter egg.

## Quick start

Requires **Node.js 24+** (uses the built-in `node:sqlite` module).

```bash
cd diploma-quest-v3
npm start
```

Visit **http://127.0.0.1:3000** in a browser. On first launch:

1. Create the Game Master account with a password of at least 12 characters.
2. Generate a 72-hour, single-use invitation in Game Master.
3. Sign out and register the player account using the invitation.
4. Sign back into Game Master to record the current week's $25 allocation.
5. The player can log study sessions and practice modules, explore worlds, and redeem rewards.

App data is stored in `data/quest.sqlite` and uploaded evidence in `data/evidence/`, both excluded from the ZIP. The server listens on loopback (`127.0.0.1`) by default. Only one player account is supported in this release; the master can view that player's progress.

## Development and tests

```bash
npm test
npm run dev
```

Automated tests spawn a real HTTP server against a temporary SQLite database, testing setup, invitations, player permissions, weekly funding, sessions, one-time practice rewards, coin caps, redemption, evidence upload and review, credit calculation, milestone awards, import deduplication, and logout.

The browser UI was rendered in headless Chromium with mocked API responses. Checked navigation from the 7 worlds to courses and modules, secret Easter egg, no JavaScript console exceptions, and no mobile horizontal overflow. Full browser-to-live-server navigation was blocked by the execution environment; the real HTTP API has been tested separately.

## Reward economy

- XP is permanent and server-calculated.
- Weekly $25 allocation: $15 regular (60 coins max), $7.50 milestone reserve, $2.50 mystery reserve.
- 4 coins = $1 in redeemable rewards.
- Focus sessions: 30 XP, up to 10 regular coins; maximum two rewarded sessions/day.
- Companion modules: 40 XP, up to 8 coins, once per course/module.
- Academic course review: 250 XP, once lifetime per course, independent of revoked/re-approved proof.
- Mystery vault: 4 distinct study days, a randomized funded surprise.
- Regular coins never exceed the week's 60-coin allocation. Mystery coins are separately backed by the mystery reserve.
- Reward redemptions and milestone entitlements are tracked in separate ledger and claim tables.

## USCI evidence handling

- **Not linked to USCI:** no API/OAuth/scraping is implemented or assumed.
- CSV import accepts `course_code,status,grade`; all staged records are **pending/unverified**.
- For a course-completion review, a player must submit original PNG/JPEG/PDF evidence (max 5MB). Files are private and only Game Master can download them.
- The master must inspect the record and manually approve completion. This means **manual review**, not independent authenticity verification.
- Generic electives (`ELEC` and `FTXXX-*`) cannot be marked completed until mapped to her actual selected courses.
- Matching progress uses the original companion guide's course map. USCI academic data takes precedence, and actual transfers/available courses will be reconciled later.

## Security and deployment boundaries

This is a **single-player deployment**, not a multi-tenant service. Server-side session cookies use HttpOnly + SameSite=Strict; passwords are hashed with scrypt, sessions stored by hash, reward mutations are transactional, and school evidence is stored outside the public directory. Only the Game Master can inspect evidence or approve completions. Evidence uploads are magic-byte checked, PDFs carrying active content are refused, and each learner has a storage quota (`DQ_EVIDENCE_QUOTA_BYTES`, 100 MB by default). API requests are rate limited per signed-in user (240/min) and per client address before sign-in (60/min); the auth endpoints keep their own 30-per-15-minute window. Behind Caddy, set `DQ_TRUST_PROXY=1` so the limits key on the real client address.

**Before inviting outside learners:** complete the checklist in [`../docs/PILOT_READINESS.md`](../docs/PILOT_READINESS.md). Its open blockers are self-service account export and deletion, a privacy notice, upload content scanning and a storage quota, an external abuse/WAF layer, alerting, data-processing terms with the model provider, and a tenancy change before more than one player is supported. Do **not** expose this server as-is; do not enter USCI credentials.

## v2.1 migration

v3 creates a new server database and **does not silently import browser localStorage**. Keep v2.1 backups separately. A future migration must distinguish self-reported study activity from school-evidenced credits, rather than granting authoritative XP and coins from editable client JSON.

## Files

- `server.mjs`: Node 24 server, auth, SQLite schema, reward transactions and evidence endpoints.
- `public/`: app UI, styles, client interaction.
- `curriculum.json`: 28 tracking entries and 170 guide modules.
- `tests/integration.test.mjs`: real API smoke/invariant test.
- `v3_*_preview.png`: visual previews created with mock state, **not** real player data.
