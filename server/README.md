# server

Node 24 API, SQLite ledger, and the dependency-free web client. This process is the single
source of truth for the web, Android, and iOS clients: balances, curriculum progress, evidence
review, and release metadata all come from here.

The route map, schema, and invariants live in [`AGENTS.md`](AGENTS.md). This file is the short
version: how to run it, test it, and where the pieces are.

## Run

Requires Node 24 (the server uses the built-in `node:sqlite` module).

```bash
cd server
npm start        # http://127.0.0.1:3000, data/quest.sqlite
npm run dev      # node --watch
npm run dev:env  # same, with the encrypted repo .env injected (dotenvx)
```

On first launch, create the Game Master account, generate a 72-hour invitation, register the
single player account, then fund the current week from the Game Master screen. Runtime data lives
in `data/quest.sqlite` and `data/evidence/`, both gitignored.

## Test

```bash
npm test                                      # tests/*.test.mjs
node --test tests/study.test.mjs              # one suite
CHROME_PATH=/path/to/chrome node tests/birthday.browser.mjs
python3 ../scripts/check_docs_truth.py        # from the repo root
```

Tests spawn a real server on a free port against a temporary `DQ_DATA_DIR`; they never import
`server.mjs` directly and never touch `data/`. Browser scripts are deliberately outside the
`npm test` glob and need `CHROME_PATH`. See [`tests/AGENTS.md`](tests/AGENTS.md) for the harness
contract.

## Layout

| Path | What it is |
|------|------------|
| `server.mjs` | HTTP routing, auth, economy, evidence, static allowlist, migrations |
| `schema.mjs` | Idempotent ledger DDL: every table and its indexes |
| `*.mjs` | Focused modules: static delivery, economy, evidence, study, birthday policy, PDF guard, high roller, notifications, countdown, USCI bridge/source, coursework, workspace, release metadata, zip, ClamAV |
| `public/` | Vanilla ES-module web client, hand-rolled CSS, fonts and art, PWA and lock-screen shells |
| `tests/` | `*.test.mjs` suites plus `*.browser.mjs` Playwright scripts |
| `curriculum.json` | 28 entries / 170 modules / 24 credits; the Android copy must stay identical |

## Contracts worth knowing before editing

- The server owns XP, coins, credits, streaks, and arcade outcomes. Clients render, then re-fetch
  `/api/bootstrap`; they never compute balances.
- Every reward mutation runs inside `tx()` (`BEGIN IMMEDIATE`) with its ledger and activity rows.
- Time policy is `America/New_York` via `Intl` on the server; clients use the server's `week` and
  `today`, never the device clock.
- Static serving is an explicit allowlist. New browser code is a module file plus an allowlist
  entry; CSP blocks inline scripts and all assets are self-hosted.
- The web client has no build step. Do not add a CDN, remote font, or framework.
- This is a single-player deployment. Do not expose it as-is; read
  [`../docs/PILOT_READINESS.md`](../docs/PILOT_READINESS.md) first.

## Economy, in one paragraph

Focus sessions are 15/25/45 minutes for 20/30/55 XP and 6/10/14 regular coins, with a two-session
daily cap. Module practice pays 40 XP and 8 coins the first time; a review unlocks after seven
days and pays 15 XP and 3 coins. The weekly vault needs four distinct study days and a funded
week. Four coins equal one dollar in redeemable rewards. Arcade coins are a separate play wallet
and can never redeem study rewards.

## Deployment

The production service is `https://quest.pixelthis.app`, behind Caddy with HTTPS and gzip/zstd.
The server also gzips text and JSON when it is served directly; behind Caddy (`DQ_TRUST_PROXY=1`)
it leaves compression to the proxy so the work stays off the Node event loop.
The compose file, Caddyfile, backup units, and operator tool live in [`../deployment/`](../deployment/).
