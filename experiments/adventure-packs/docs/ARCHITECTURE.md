# Architecture and decisions

## Isolation

The commercial branch and this experiment own the entire service. There are no
imports, jobs, migrations, credentials or network calls into the personal game.
The service binds only to loopback and has no deployment integration. Its database
defaults to the experiment's `data/` directory. AP_* settings and ap_session /
__Host-ap_session cookies are separate. Eventual deployment needs a distinct origin,
service identity, storage volume, backups and secrets, with explicit approval.

Storage checks SQLite application_id (0x41504b53, APKS), existing tables and
user_version before changing pragmas/schema. Foreign databases and unknown future
revisions fail closed. This guard is not permission to point the service at personal
data. New directories use mode 0700; the database uses 0600 and executable entry
points set umask 0077. The operator must supply a dedicated, trusted directory.

## Components and storage

| Module | Responsibility |
| --- | --- |
| src/core.ts | Existing pure validation, grading, unlocks, progression |
| backend/schemas.ts | Strict, bounded external-input schemas |
| database.ts | SQLite identity guard, revision 3 schema, transactions, prepared statements |
| auth.ts | Password derivation, safe identities, hashed sessions, auth rate limit |
| account.ts | Owner-scoped JSON export and transactional learner deletion |
| entitlements.ts | Version-specific paid-pack access, grants and revocation |
| commerce.ts | Products, versioned offers, learner orders and order audit views |
| billing.ts | Signed local test-provider events and atomic order/entitlement transitions |
| packs.ts | Publication authority, validation, explicit learner projections |
| enrollments.ts | Ownership, version pinning, replay and authoritative progress |
| app.ts | HTTP routes, cookies, origin checks, body bounds, error envelopes |
| config.ts, main.ts, provision.ts | Isolated storage, loopback service, publisher CLI |
| ui/layout.ts, ui/routes.ts, ui/trail.ts | Escaped server-rendered discovery, identity and learner pages |
| public/forms.js, public/player.css | Same-origin JSON form transport and responsive design tokens |
| expedition-pack.ts, backend/seed.ts | New original lesson-bearing content revision and local catalog setup |

Node 24 and built-in node:sqlite retain the Node prototype toolchain without a
database service dependency. Hono supplies HTTP routing, bounded bodies and headers;
Zod parses trust boundaries. Prepared SQLite statements and constraints are sufficient
for this first relational model; no ORM is needed. Dependencies are locked with pnpm.
This is a single-host foundation, not a horizontally scaled architecture.

| Relation | Key / invariants |
| --- | --- |
| users | UUID; unique normalized email; password hash; learner/publisher role |
| sessions | SHA-256 of 256-bit random token; user FK; absolute expiry |
| packs | (id,version) primary key; publisher FK; immutable validated content JSON |
| entitlements | UUID; learner FK; composite pack-version FK; unique learner/pack/version; grant source and timestamps |
| products | Publisher-owned offer metadata referencing a pack ID |
| offers | Product/pack-version offer with positive integer minor-unit amount and three-letter currency |
| orders | Learner/offer snapshot with amount, currency, provider sequence and explicit state |
| billing_events | Provider/event primary key, order FK, transition type, sequence and payload hash |
| enrollments | UUID; learner FK; composite pack FK; unique learner/pack/version |
| attempts | UUID; enrollment FK; unique enrollment/idempotency-key; fingerprint and exact receipt |

The first publisher claims a pack ID; a different publisher cannot publish versions
of it. Publication is immutable through the API and a database trigger rejects
updates. No edit/delete endpoint exists. New content requires a new version.
Enrollment pins that version; no automatic migration occurs.

Each pack version declares `access: "free" | "paid"`. Missing access metadata in
historical content is parsed as free. A paid version exposes only metadata, worlds,
quest titles, descriptions, objectives and prerequisite counts through the preview
projection. Lessons, questions, choices and grading keys require an active
entitlement. Entitlements are version-specific, so publishing a new version does not
silently extend an earlier grant. The local `pnpm entitlement` operator command grants
or revokes a paid version.

Enrollment, full pack retrieval, progress, attempts and premium HTML routes re-check
access on every request. Revocation blocks content and new attempts while preserving
the enrollment, attempt history and replay receipts. Regranting the same version
restores access without a progress migration.

Products and offers are operator-created through `pnpm commerce`; there is no public
product-creation route. A product belongs to the publisher that owns the pack ID. An
offer references an exact immutable paid pack version. A learner order snapshots the
product, offer, amount and currency. Client input is limited to an offer ID.

## Local billing transaction

The test provider signs `<timestamp>.<raw JSON>` with HMAC-SHA256. The endpoint rejects
timestamps older than five minutes. Inside one SQLite `BEGIN IMMEDIATE` transaction it:

1. rejects a reused provider/event ID with a different payload hash;
2. returns the stored result for an identical duplicate;
3. rejects a sequence less than or equal to the order's last provider sequence;
4. verifies the event amount and currency against the order snapshot;
5. updates the explicit order state;
6. grants the version entitlement for `payment_succeeded`, or revokes it for refund,
   dispute and order-revocation events;
7. inserts the immutable provider-event audit row and commits.

This makes order state and access authority change atomically. A refund/dispute event
arriving before a lower-sequence payment leaves the lower event stale rather than
regranting access. The provider integration is local and deliberately cannot make
network calls, collect payment details, charge money or create a browser checkout.

Enrollment is the authorization boundary. The actor always comes from the session,
never a supplied learner ID. Queries use both actor and enrollment ID; other learners
receive 404. The catalog is intentionally public and shared. Organization tenants,
classrooms and delegated roles are absent; client tenant IDs cannot establish them.

## Submission transaction

1. Authenticate and validate UUID, idempotency key, quest ID and bounded answers.
2. Begin SQLite IMMEDIATE transaction; load the actor-owned enrollment.
3. Hash quest ID and sorted answer pairs for an order-independent fingerprint.
4. Check (enrollment,key) before locks/mastery. Identical content returns the stored
   receipt; different content returns 409.
5. Load the immutable pinned pack and persisted attempts; derive current progress.
6. Require an available quest and exactly one valid choice per question; grade on
   the server. Mastery compares exact integer fractions; rounding is display-only.
7. Insert the attempt and complete receipt; commit before sending success.

Progress is derived from append-only API attempt history, not a second mutable
counter. The unique key and transaction serialize retries across processes sharing
the database. A response lost after commit can be retried after restart or mastery
changes. Failed writes roll back and leave the key usable. Receipts have the same
retention as attempts, without a separate short deduplication window.

WAL, foreign keys and a five-second busy timeout are enabled. Storage must be local
disk on one host, not NFS or independent replicas. Synchronous SQLite blocks the
event loop and serializes writers; load testing and a storage transition are launch
gates. PostgreSQL must preserve ownership, pinning, uniqueness and replay contracts.

## Security decisions

- Passwords: random salts and scrypt N=32768,r=8,p=3, 64-byte key; constant-time
  comparison. Missing users still derive a key. Input is 12–128 characters with no
  silent trimming or truncation.
- Only local provisioning assigns publisher authority. Registration is off by
  default; extra fields such as role, learner ID or score are rejected.
- Sessions: random 32-byte token, only hash persisted, seven-day absolute expiry,
  rotation of the presented session on login, revocation on logout. Expired sessions
  are deleted on issuance. HttpOnly, SameSite=Strict, Path=/, host-only cookies;
  HTTPS origins add Secure and the __Host- prefix.
- Password change verifies the current credential, updates the hash, revokes every
  session for that account and issues one replacement session. Account deletion
  verifies the current password and confirmation phrase, then removes sessions,
  enrollments and attempts transactionally before the learner row. Publisher
  accounts are operator-managed because immutable packs reference their identity.
- Account export requires the session cookie and serializes only the authenticated
  actor's account, pinned enrollments, derived progress and attempt records. It omits
  password hashes, session hashes and other learners. Entitlement history, including
  revocation time and local grant source, is included. The download is marked as an
  attachment and all responses remain non-cacheable.
- Mutations require exact configured Origin and JSON content type. No CORS exception
  or forwarded-header trust. HTTP origins are restricted to loopback. Binding remains
  loopback-only even with an HTTPS proxy origin.
- Auth: 20 requests per socket peer per 15 minutes, bounded in-memory buckets, four
  simultaneous expensive auth operations per process. Spoofed forwarding headers do
  not change the socket peer.
- Bodies are capped at 1 MiB, schemas bound complexity, SQL uses parameters, responses
  are non-cacheable with security headers. A 413 closes its connection to avoid
  reusing a partially consumed request.
- Public projections omit correctChoiceId and explanations. Submission feedback
  includes explanations, never key fields. This is practice, not high-stakes exam
  security. Two explicitly named public assets are served; there is no static filesystem or build-output route.
- Unexpected errors return generic 500 plus request ID. Logs contain only that ID
  and error class, not credentials, bodies, answers or raw SQL errors.

Email verification, identity recovery, MFA, shared abuse controls, monitoring and
an exercised backup/restore procedure remain launch requirements. This architecture
is not production approval. A real provider integration must preserve these event,
amount, currency and transaction checks and may not trust browser redirects.

## Player and content decisions, 2026-11-17

Retain the modular Hono monolith and SQLite for this local validation milestone.
PostgreSQL is the intended commercial multi-host storage path; adding it now would
increase setup cost before a pilot has users. No database migration is needed for
optional lesson/objective fields inside versioned content JSON. Existing 0.1.0
documents still parse. The current sample is 0.3.0 and never rewrites an enrollment.

Use Hono escaped HTML templates rather than adding React/Next or a bundler to a
seven-quest player. Native links provide history, reload and resume; a small external
script converts forms into the already secured JSON API. Server-side lesson routes
enforce owner and prerequisite checks; result pages load only owner-scoped stored
receipts. Public previews show objectives, not assessment answers. New content must
use plain text; publisher text is escaped, never trusted HTML.

The client retains an uncertain attempt and its key in the current form only. It
allows unchanged replay and blocks edited answers until the learner checks the map.
Reloading loses unsaved input but cannot lose a committed attempt; the journal derives
state from the database. No credentials, session tokens or answer history are stored
in browser localStorage. CSP permits same-origin scripts/styles/connect only; blocks
inline code, framing, base overrides and native form submission. JSON mutation origin
and content-type checks are unchanged. Deployment still requires a separate origin.
