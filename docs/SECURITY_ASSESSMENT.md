# Pre-pentest self-assessment and commissioning brief (DIP-250)

A read of the shipped surface, written to be handed to a tester and to show what
is already known. **This is not a penetration test and must not be presented as
one.** It records what the code does today, what has been fixed, and what a
tester should attack first.

## Surface under test

| Entry | Notes |
|---|---|
| `https://quest.pixelthis.app` | Cloudflare (TLS, WAF, rate limit, Bot Fight Mode) → Caddy → API on `127.0.0.1:3000` |
| API | One Node process, `server/server.mjs` route chain; SQLite via `node:sqlite` |
| Auth | scrypt passwords, SHA-256 session hashes, `dq_session` (HttpOnly, SameSite=Strict, Secure), optional TOTP two-step with recovery codes |
| Uploads | `POST /api/evidence` (base64 JSON, 5 MB), magic-byte check, bounded PDF reader, ClamAV sidecar |
| Clients | web (`server/public`), Android (`android/`), iOS (`ios/`) — clients never compute balances |
| Out of scope | Cloudflare's own edge, Google Cloud's hypervisor, the Android/iOS platforms |

## What is already in place (with evidence)

- **Auth throttling**: 30 attempts per address per 15 min per auth endpoint, plus
  a per-user/per-address API window — `server/tests/rate-limit.test.mjs`,
  `server/tests/proxy-trust.test.mjs`.
- **Proxy trust**: `X-Forwarded-For` honoured only when Caddy stamped
  `X-DQ-Proxy-Secret`; the deploy refuses to land without the secret —
  `server/tests/proxy-trust.test.mjs`, `deployment/tests/test_proxy_secret_gate.py`.
- **CSRF**: Origin/Host comparison and `Sec-Fetch-Site` on every write.
- **Upload safety**: PDF active content refused, scanner fail-closed, per-learner
  byte quota, SHA-256 verified on review and download —
  `server/tests/evidence-hardening.test.mjs`, `server/tests/antivirus.test.mjs`.
- **Secrets**: repo `.env` is dotenvx-encrypted; `.env.keys` is `0600` and ignored;
  no credential in argv — `docs/DOTENVX.md`.
- **Data rights**: self-service export and deletion — `server/tests/account-data.test.mjs`,
  `server/tests/deletion.test.mjs`.
- **CSP**: `script-src 'self'`, no inline scripts, `frame-ancestors 'none'`.
- **Containers**: API and scanner run read-only with dropped capabilities and
  `no-new-privileges` — `deployment/tests/test_compose_hardening.py`.

## Findings from this read

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | The export route returns every learner-owned row on a session cookie alone; there is no re-authentication step | Medium | **Accepted**: the export is the learner's own data and the session is the same authority that can delete the account. A tester should try CSRF and stolen-cookie paths. |
| 2 | No account lockout beyond the 30/15 min throttle; a distributed attempt against one account is bounded per address only | Low | **Accepted**: a per-account lockout is a denial-of-service lever on a one-learner deployment. Revisit for cohorts. |
| 3 | The nightly archive holds the database and evidence in one file on two providers, so erasure has a two-week tail | Medium | **Documented** in `DATA_PROCESSING.md`; the privacy notice says backups age out. |
| 4 | Error traces in `<data>/logs/app.log` carry request paths and stacks, which can include evidence filenames (random, not personal) | Low | **Accepted**, rotation at 5 MB. |
| 5 | A compromised scanner could still egress (freshclam needs the internet) and could reach the API to forge headers if the secret were unset | Medium | **Partly mitigated**: inbound is API-only and the header is gated on the proxy secret once `DQ_PROXY_SECRET` is configured. With the compose default (empty) the forgeable-header path remains a residual until the deploy gate's requirement is met. |
| 6 | The study proxy posts to an operator-configured URL; a misconfiguration could send prompts elsewhere | Low | **Accepted**: the URL is an env var only root can change, the key is sent to that URL in an `Authorization` header, and the key never reaches a client. |
| 7 | Single-player schema: any second account is refused at registration, so tenancy isolation is untested because it does not exist | High (for cohorts) | **Known**: `PILOT_READINESS.md` item 6 and `ORGANIZATIONS.md`. |

## Commissioning brief

Hand this to the tester with the repository at a pinned commit.

- **Scope**: the public origin, an isolated staging instance of the same compose
  stack, the API routes in `server/server.mjs`, and the clients' handling of
  server responses. Source-assisted (white box) with the commit hash recorded.
- **Rules of engagement**: no denial-of-service beyond short bursts inside the
  rate-limit windows; no social engineering of the school; no testing against
  real learner data — the staging instance is seeded with synthetic rows and a
  test evidence file. Credentials for one master and one player account, rotated
  after the test.
- **Deliverables**: findings with reproduction steps, severity (CVSS or a stated
  scheme), affected commit, and a retest window. A one-page executive summary.
- **What counts as a pass**: no high or critical finding that reaches learner
  data, the master session, or the deploy pipeline; mediums triaged and either
  fixed or accepted in writing.
- **Budget and timing**: a small web-app engagement (source-assisted, two
  accounts, one staging host) is the shape; the price is the owner's to obtain.
  Do not commission until the staging instance exists and every other
  `PILOT_READINESS.md` blocker is closed - **excluding item 10 itself** (the test
  this brief commissions) and **item 6** (the single-player schema, which limits
  cohorts but not a one-learner test). Reading either as a prerequisite would make
  the gate circular or unmeetable; item 6 is required before a cohort pilot.
- **Before the test**: a staging VM with its own volume, `DQ_SETUP_TOKEN` set, no
  CI runners on it, and a backup taken immediately before. The steps, the isolation
  checklist and the teardown are in [`../deployment/STAGING.md`](../deployment/STAGING.md).
