# server

## OVERVIEW
Node 24 server + SQLite ledger + dependency-free vanilla-JS/CSS web client; the single source of truth for both native clients. Earned a file: 29 server modules plus a 56-file public/ client, 71 test suites plus 9 browser scripts, high symbol density, and the API contract every other subproject consumes.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| HTTP routing, auth | `server.mjs` | `route()`; API chain, then static dispatch to `http-static.mjs` |
| Evidence intake/review | `evidence.mjs` + `pdf-guard.mjs` + `clamav.mjs` | magic-byte checks, bounded PDF structure, ClamAV, quota, pre-screen audit, SHA-256 verification |
| SQLite schema (58 tables) | `schema.mjs` plus `coursework.mjs`, `usci-bridge.mjs`, `usci-source.mjs` | `CREATE TABLE IF NOT EXISTS` everywhere; `node:sqlite` `DatabaseSync`, guarded column migrations in `server.mjs` |
| Birthday policy | `birthday.mjs` | pure `birthdayStatus()`; injected instant |
| New Year Mode | `newyear.mjs` + `/api/newyear`, `/api/newyear/promise` | pure `newYearStatus()` (Dec 26–Jan 7, America/New_York; `eve`/`celebration` phases, New York midnight target); daily self-improvement promise reward, 12-promise gear unlock; legacy `christmas_crackers` retained for old data |
| PDF verdict | `pdf-guard.mjs` | bounded xref/stream reader; rejects active content (including compressed object streams), damaged and too-complex files |
| Ellie study suite | `study.mjs` `ellieComplete()` + `/api/study/{ask,explain,quiz,quiz/score,chat,notes,notes/delete}` | server-side chat-completions proxy, daily cap, server-scored quizzes, saved notes, no key in any client |
| Web screens | `public/app.js` | `render()` switch on `screen`; `esc()` for HTML |
| Landing page | `public/landing.html` + `public/landing.js` | external module; CSP blocks inline scripts |
| Mascot/icons/crests | `public/icons.js` | inline SVG; Ellie via `<img>` WebP |
| Intro walkthrough | `public/intro.js` | slides + `renderIntro` |
| Styles | `public/style.css` | hand-rolled, ~1956 lines, several layered skins; see `public/AGENTS.md` |
| Quest Notes (DQ-1..DQ-11) | `notifications.mjs` + `notifications-service.mjs` + `public/notifications.js` + `/api/notifications*`, `/api/cheer` | server-owned copy, clear watermark, quiet hours (`deliver_after`), one note per kind per hour with an `event_count`, per-kind opt-out in `notification_prefs`; counters-only log lines `quest_note_produced`/`_coalesced`/`quest_notes_read`/`_cleared` |
| Tests | `tests/*.test.mjs` (71 suites) | spawn a real server on a free port; see `tests/AGENTS.md` |
| USCI bridge (DIP-50) | `usci-bridge.mjs` + `/api/bridge*` | normalized ext records, deterministic curriculum matching, master-only sync |
| USCI read-only source layer (DIP-51) | `usci-source.mjs` + `POST/GET /api/bridge/sync` | replaceable export adapter (`SYNC_SOURCES`, no endpoint declared), classification (ok/edited/partial/empty/stale/unauthorized/expired/rate_limited), one audit row per attempt in `usci_syncs`; an older `sourceTime`, or an empty/shrunken batch, is refused unless `acceptEmpty`/`acceptPartial`; the status rides `/api/workspace` as `sync` and the workspace says unknown/stale/refused rather than implying a connection |
| Coursework drafts (DIP-53) | `coursework.mjs` + `/api/drafts*`, `/api/checkpoints` | revision-checked autosave (DELETE requires `?revision=`), player-only, discard tombstones (content purged, lineage kept); byte budgets on all writes; `POST /api/drafts` requires `coursework` consent |
| USCI workspace + handoff (DIP-52/56) | `workspace.mjs` + `/api/workspace[/{course}]` | joins curriculum, the pasted schedule copy, module checkpoints and lesson drafts; versioned schedule codes match by code/id only (ambiguous bases stay unmatched); portal link is HTTPS-origin-only; never a live USCI read or a submission |
| Consent (DIP-57) | `server.mjs` `CONSENT_CATEGORIES` + `/api/consent` | per-category `consents` rows with the copy version, carried on bootstrap; `coursework` is enforced, reads/deletes stay open so withdrawing never traps stored work |
| Ellie's Slots (unified arcade) | `high-roller.mjs` (spin engine) + `economy.mjs` casino helpers + `/api/casino/{spin,buy}` | one 5x3, 20-payline machine: ticket spins (study-loaded, free, paid from a 4,000-coin weekly allowance sized to a week of study tickets, doubled by the Vault-surge power; the ticket button disables when the vault is empty) and arcade-coin bets (1/2/5/10 per line, uncapped); 3+ stars anywhere award 10 tickets; ticket wins draw from the weekly vault, coin wins are uncapped; World Boss strikes cost 1 ticket |
| Daily quest | `economy.mjs` `dailyQuestFor`/`dailyQuestView` + `/api/daily/claim` | deterministic from player id + New York day, rotates every day; progress from existing activity rows; 20 XP, 0 coins |
| Study trail + album | `worlds.mjs` + `economy.mjs` `trailView`/`albumView`/`trailClaim` + `/api/trail/claim` | ten-tile board per world derived from activity (practice/review/quiz/focus = 1 step, accepted course = 2), ticket rewards on reached tiles, tile 9 is the world crest; album = 7 crests + 28 verified-course stamps (`docs/TRAIL.md`) |
| Focus sessions | `economy.mjs` presets/payout + `server.mjs` `/api/focus/{start,cancel,complete}` | server-owned clock, 30s tolerance, one active session (cancel releases it by token), two-session daily cap shared with the offline `/api/focus` path |
| Browser tests | `tests/*.browser.mjs` (9 scripts: arcade, birthday, newyear, command-center, coursework, lock, notifications-a11y, phone-shell, workspace) | need `CHROME_PATH`; not in `npm test` |
| Curriculum | `curriculum.json` | 28 entries / 170 modules / 24 credits |
| Countdown (public) | `countdown.mjs` + `countdown-art.mjs` | `/api/countdown` is public and server-owned (America/New_York); `renderLockIcon`/`renderCountdownWallpaper` feed the lock PWA icons via `scripts/build_lock_icons.mjs` |
| iOS release metadata | `ios-release.mjs` + `app-release.mjs` | serves `/ipa/*` and `/apk/*` from `DQ_IPA_DIR`/`DQ_APK_DIR`; download origin must be configured, never guessed |
| Ambient companion | `study.mjs` + `companion-acp.mjs` | goose ACP client for check-ins; must never be able to read the study key |

## CONVENTIONS
- `server.mjs` keeps the route chain and bootstrap; `schema.mjs`, `economy.mjs`, `evidence.mjs`, `study.mjs`, `notifications-service.mjs` and `http-static.mjs` hold the separable domains.
- Every reward mutation runs inside `tx()` (`BEGIN IMMEDIATE`); ledger and activity rows are written together, never separately.
- `economy.mjs` `account()` returns `studyCoins` (earn/mystery/birthday_gift minus redeem), `arcadeCoins` (casino) and `coins` (their total). Only `studyCoins` may redeem; arcade coins buy 5-ticket spin bundles and pay out at the machine.
- Auth: scrypt password hashes, SHA-256 session hashes, `dq_session` cookie; optional TOTP two-step sign-in (`mfa.mjs` + `/api/mfa/*`, `/api/login/mfa`: a password with the factor on answers a five-minute challenge, a wrong code burns one of five attempts, a used code cannot be replayed, recovery codes are single-use hashes, and `dq-ops.py mfa-reset` is the operator path); `forbidCrossSite` checks Origin against Host; auth endpoints are throttled 30/15 min per address and every `/api/*` request is rate limited (240/min per user, 60/min per address before sign-in, `429` + `Retry-After`), except `GET /api/bootstrap`, which `route()` serves before `throttleApi` runs as the container health probe.
- Static serving is an explicit allowlist: exact filenames plus `/fonts/`, `/apk/`, `/art/` URL prefixes, each regex-validated. A new asset type needs a new branch.
- Static files carry a weak ETag and `Cache-Control: no-cache`, so an unchanged shell revalidates with a 304 and no body; API JSON, evidence and installer metadata stay `no-store`. Direct serving (no `DQ_TRUST_PROXY=1`) gzips text and JSON; behind Caddy the proxy keeps the compression.
- HTML documents and static assets carry the same CSP (`script-src 'self'`, `style-src 'self' 'unsafe-inline'` for dynamic progress widths, `img-src 'self' data:`); JSON/evidence responses use `default-src 'none'`.
- Web client renders with `innerHTML` and `esc()`, keeps one `model` from `/api/bootstrap`, and re-renders after each `action()`.
- Tests set `DQ_TEST=1` and a temp `DQ_DATA_DIR`; `npm test` runs only `tests/*.test.mjs`.
- `/api/study/*` is the only model path: `ellieComplete()` posts an OpenAI-compatible chat completion to `STUDY_API_URL` (default Gemini's compatible endpoint) with `STUDY_API_KEY`/`STUDY_MODEL`, caps each user at `STUDY_DAILY_CAP` questions per local day in `study_questions`, and returns 503 when no key is configured. Explain/chat/ask share that cap; quizzes store answers server-side in `study_quizzes`, score once via `study/quiz/score`, and allow one scored quiz per module per local day; notes persist in `study_notes` and ride bootstrap. Never call a model from a client or trust client-submitted quiz answers.
- `/api/bootstrap` and `/api/state` carry server-computed `week` and `today`; the web client must use them, never the device clock.
- Evidence files are SHA-256 verified on review and download; tampering returns 409.

## ANTI-PATTERNS
- Never expose this server as-is; `docs/PILOT_READINESS.md` (repo root) lists the open pilot blockers. TLS, backups, rate limiting, PDF active-content rejection, the evidence quota, account export/deletion (`/api/export`, `DELETE /api/account`), antivirus scanning (clamd sidecar) and alerting (`dq-watchdog`, `dq-uptime`) all exist; multi-tenant isolation does not.
- Never compute XP/coins client-side or trust client-submitted amounts; the server recomputes.
- Never grant authoritative credit from CSV imports. Staged rows are pending until the Game Master reviews evidence.
- Never apply a source batch whose `sourceTime` is not newer than the last applied sync, and never let an export retire a **course** (a swap counts, a retired module does not) without the operator's explicit `acceptPartial`/`acceptEmpty`. Judge removal in courses, never in raw records.
- Never import v2.1 browser localStorage; v3 starts a fresh database and keeps v2.1 backups separate.
- Never add a CDN or remote font; all assets are self-hosted and the UI has no build step.
- Never add an inline `<script>`; `script-src 'self'` blocks it. Put browser code in a module file and add the path to the static allowlist.
- Do not delete or rewrite `data/` in tests; always point `DQ_DATA_DIR` at a temp directory.

## COMMANDS
```bash
npm start                 # http://127.0.0.1:3000
npm run dev               # node --watch
npm test                  # node --test tests/*.test.mjs
CHROME_PATH=/path/to/chrome node tests/birthday.browser.mjs
CHROME_PATH=/path/to/chrome node tests/command-center.browser.mjs
```

## NOTES
- Env: `PORT` (3000), `HOST` (127.0.0.1), `DQ_DATA_DIR`, `DQ_SECURE_COOKIE=1`, `DQ_TRUST_PROXY=1` (honor Caddy's `X-Forwarded-For`; only when the API is loopback-only), `DQ_API_RATE_PER_MIN` (240), `DQ_ANON_RATE_PER_MIN` (60), `DQ_QUIET_START` (1290) / `DQ_QUIET_END` (420) for the Quest Notes quiet window in America/New_York minutes (equal values disable it; tests set both to `0`), `DQ_USCI_SYNC_STALE_DAYS` (7; the workspace marks the last approved sync stale at or past this age), `DQ_EVIDENCE_QUOTA_BYTES` (100 MB per learner; PDFs with JavaScript, launch, embedded-file, rich-media, additional actions or action URIs are refused, including inside compressed object streams; damaged or too-complex PDFs are refused), `DQ_TEST=1` (skip listen), `DQ_CASINO_TEST=1` (lets integration tests force reels, counters, trap index (`forceTrap`, `-1` for none), raid loot (`forceLoot`, four hole values) and gamble outcome (`forceRiskWin`); never set in production).
- Study answers run on Cloudflare Workers AI with `@cf/deepseek-ai/deepseek-v4.1-flash-1017` (`STUDY_MODEL` in `/opt/dq/secrets/deployment.env`). Llama models are not permitted for this project; the Gemini key on this host is out of prepayment credits.
- Runtime data lives in `data/quest.sqlite` and `data/evidence/` (created at runtime); both are gitignored.
- The landing page loads `public/landing.js`; any new top-level browser script needs a static-allowlist entry in `server.mjs`.
- `curriculum.json` is copied to `android/app/src/main/assets/`; keep the copies identical when editing.
