# First-pass audit and verification

Historical baseline and backend audit. See [STATUS.md](STATUS.md) for the subsequent
browser-player milestone and current verification; launch gaps below remain open
unless explicitly closed there.

## Baseline and repairs

Audited committed branch bf1f08e522656c4a0de0d4e8d8d14002d33fc14a: seven files,
pure domain engine, original sample pack, console demo and seven Node tests.
Actual pnpm build and pnpm test passed all seven cases before changes. No backend,
persistence or authentication existed. Serving the sample as a browser bundle would
expose its deliberately included local-test keys. No personal-game access was needed.

| Finding | Repair |
| --- | --- |
| Rounded percentages could grant mastery below exact threshold | Exact fraction comparison; 2/3 at 67% threshold fails despite displayed 67 |
| Missing quest descriptions / invalid choice IDs accepted | Stronger domain validation and bounded publication schema |
| No trusted grading / answer secrecy | Server-only storage, explicit public projection, no source/static route |
| No identity or ownership | Password/session auth, session-derived predicates, foreign enrollment returns 404 |
| Non-durable progress and duplicate prevention | Persisted attempts, derived progress, pinned versions, atomic replay key |
| Accidental foreign database writes possible | Application ID/schema guard; synthetic foreign database stays byte-identical |
| No publication authority/namespace boundary | Local publisher CLI; mass-assignment rejection; publisher ownership |
| Oversize rejection could reuse unread HTTP connection | Connection: close on 413; real HTTP regression with following requests |
| Unlocked install / npm subprocess scripts | pnpm lockfile and scripts; original demo and core API preserved |

## Verification

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm test
pnpm demo
pnpm audit --prod
```

18 tests: nine domain and nine HTTP/storage integration tests. HTTP, SQLite,
password hashing and sessions are real implementations. Fixtures use synthetic
accounts, loopback listeners and temporary directories; no personal database,
cookie, production endpoint or real learner data is accessed.

Coverage: registration/role injection, credential failures, hashed session storage,
rotation/revocation/expiry, secure cookie flags, origin/type/body bounds and
spoof-resistant throttling; publication roles/ownership; immutable versions and
secret-free content; owner-only progress; invalid/locked/retried submissions; replay
and conflict; version pinning; rollback after injected insert failure; foreign/future
database rejection; real publisher CLI; restart persistence.

Two independent HTTP processes share one temporary SQLite file. Twelve simultaneous
same-key submissions produce one attempt and identical receipts; competing keys for
the next quest produce exactly one 201 and one 409. Both processes stop. A fresh
process reads persisted progress/session and replays the original receipt unchanged.
Lifecycle cleanup removes child processes and test databases.

The injected-failure test intentionally emits a request-ID/error-class log and 500,
verifies no committed progress, then retries successfully. It is not a test failure.

Mutation checks temporarily changed ignored generated JavaScript to restore rounded
mastery, expose a correctChoiceId, and remove the enrollment ownership predicate.
Exactly the three corresponding regression tests failed: mastery true versus false,
answer-key presence, and foreign enrollment 200 versus 404. Rebuilding from unchanged
TypeScript restored the generated output before the final full-suite verification.

## Remaining risks and production gates

1. Identity: at audit time there was no verified email, recovery, MFA,
   compromised-password screening, deletion/export or publisher offboarding. Export,
   learner deletion and password/session rotation were added later; see STATUS.md.
   Registration conflicts still disclose account availability.
2. Availability: auth limits are process-local and reset on restart; users behind
   one proxy share a peer budget. Learning/catalog APIs need aggregate limits,
   pagination, bounded history and quotas. Synchronous SQLite and serialized writers
   need load testing. Do not expose publicly yet.
3. Operations: at audit time only schema revision 1 existed. Revision 2 and a tested
   revision-1 migration were added later. Add broader migration history, operator
   locks, tested backup/restore, corruption handling and a PostgreSQL path. The app
   does not encrypt files at rest; deployment needs approved volume encryption/access
   controls.
4. Tenancy: learner isolation exists; organizations, classrooms, teachers, seats and
   tenant audit trails do not. Do not claim enterprise tenancy or import real records.
5. Content: originality, licensing and pedagogy require review. Post-attempt feedback
   allows answer harvesting; high-stakes exam security is absent. No withdrawal or
   publisher-review workflow exists. No affiliation or official credits are implied.
6. Commerce: at audit time packs were publicly readable and enrollable. Local
   version-specific paid entitlements, products, offers, orders and a signed local
   test webhook were added later, but no browser checkout, real provider, refund
   tooling, tax or revenue accounting exists. Do not sell access through this API yet.
7. Product: the audit preceded the current browser UI and accessibility matrix. API
   versioning, metrics, alerts, audit logs, terms/consent and recovery drills remain
   absent. This is not a penetration test or production approval.

No deployment, paid service, merge into master or personal-game modification is
part of this pass.
