# experiments/adventure-packs

## OVERVIEW
The isolated commercial prototype (DIP-19): 65 tracked files, its own pnpm package, TypeScript/Hono backend and SQLite store. Earned a file: own package, own database, own ledger; it shares no code or data with the personal game, and that boundary is the point.

## STRUCTURE
- `src/core.ts` — domain: `AdventurePack`, `Quest`, `Attempt`, `gradeQuest`, `submitAttempt`, `validatePack`
- `src/expedition-pack.ts` (+ `demo-pack.ts`) — content packs
- `src/backend/` — hono + zod API: `app.ts` (`createApp`), `database.ts` (`Store`, application-id gate), `auth.ts`, `packs.ts`, `entitlements.ts`, `enrollments.ts`, `commerce.ts`, `billing.ts`, `funnel.ts`, `account.ts`, CLIs (`seed`, `entitlement`, `commerce-cli`, `recovery`, `funnel-cli`)
- `src/backend/ui/` — server-rendered player pages via `hono/html` tagged templates
- `public/` — `player.css`, `forms.js`, read in at build time, never served over HTTP
- `tests/` — `.mjs` run with `node --test` against `dist/` after `tsc`
- `docs/` — STATUS, OPERATIONS, OPERATOR_KIT, API, ARCHITECTURE, AUDIT, ROADMAP, GROWTH_EXPERIMENTS

## CONVENTIONS
- pnpm, `type: module`, Node >=24.13 <25. Strict TS plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`; imports carry `.js` extensions. `pnpm test` builds first and runs against `dist/`, so a stale `dist/` fails confusingly, run `pnpm build` after edits if debugging.
- Every SQL row is parsed through zod at the boundary (`store.row(schema, ...)`), positional `?` params, `STRICT` tables, multi-statement writes in `store.transaction` (`BEGIN IMMEDIATE`).
- Database identity gate: `PRAGMA application_id = 0x41504b53` and `user_version` 0-4; a foreign or newer database is refused before any write. Schema is additive `CREATE TABLE IF NOT EXISTS`, no migration files.
- Security posture lives in code: bind `127.0.0.1` only, `AP_ORIGIN` must be an exact HTTPS origin or HTTP loopback, `__Host-ap_session` cookie (HttpOnly, SameSite=Strict), CSP `default-src 'none'`, exact `Origin` + JSON content type on every mutating request, 1 MB body limit, `umask(0o077)`, errors return `{error: code}` only.
- Money is integer minor units with a 3-letter currency; versions are `X.Y.Z` numeric; ids are lowercase slugs; funnel reports are aggregate counts only.

## ANTI-PATTERNS
- Never touch the personal game's database, configuration, cookie or production helpers; `AP_DATA_DIR` and the `AP_`-prefixed env keep the worlds apart.
- Published packs are immutable (SQL trigger); registration stays closed unless `AP_ALLOW_REGISTRATION=1`.
- The funnel adds no tracker, cookie, IP address or third-party call; it never prints an id or email.
- Do not use real learner data in checks; use participant codes (`P01`, ...), never names; do not create the smoke account inside a measured cohort's data dir.
- Test billing requires `AP_TEST_BILLING_SECRET` (32+ chars) and a signed, <=5-minute-old webhook; do not weaken the Origin/JSON gate to make a client work.
- Do not expose this API publicly yet, claim enterprise tenancy, or sell access through it (AUDIT.md launch gates).

## COMMANDS
```bash
pnpm install --frozen-lockfile
pnpm test                       # tsc build + node --test tests/*.mjs
pnpm test:browser               # Playwright player.browser.mjs; needs Chromium 1255+
pnpm lint                       # oxlint --type-aware src tests public
pnpm start                      # node dist/src/backend/main.js, 127.0.0.1:4317
pnpm seed | demo | publisher | entitlement | commerce | funnel | recovery
```
