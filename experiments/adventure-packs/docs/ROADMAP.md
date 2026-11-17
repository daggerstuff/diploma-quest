# Commercial roadmap

## 1. Local foundation (implemented)

Implemented: isolated service/storage/configuration; learner and publisher identities;
immutable packs; owner-scoped enrollments; server grading/progress; atomic replay;
tested boundaries and existing prototype compatibility. No payment provider added.
The local player includes catalog, preview, account entry, journal, region map,
lessons, assessments, feedback, retry, resume and completion; see STATUS.md.

## 2. Private learning pilot

Validate the interface with keyboard and screen-reader users beyond the automated
mobile/light/dark checks. Use synthetic accounts first, then consented pilot users
after approval. Password rotation, session revocation, learner JSON export and
self-deletion are implemented. Add email verification/recovery, publisher
review/suspension/withdrawal and activity audit history.
Review every question's originality and license. Establish adult/minor eligibility,
consent and privacy requirements before onboarding real commercial learners.

Gate: explicitly approved isolated staging; tested retention/recovery; no client
answer keys or cross-learner access; complete usable adventure and measured learning
outcomes. Keep billing disabled.

## 3. Monetization contracts before provider integration

Validate one-time packs versus subscription demand with pilot feedback. Decide whether
access is permanent to a version, whether updates are included, and refund/withdrawal
behavior. Do not invent prices or promise certification outcomes prematurely.

Provider-independent paid-version entitlements are implemented for local validation:
free and paid pack access, public previews, operator grants, revocation, access checks
on enrollment/content/progress/attempts, migration from revision 1 and audit export.
No product, order, checkout, provider webhook or real charge exists.

Model products, offers, orders, entitlements and billing_events separately. Products
reference content/version policies; provider price IDs are configuration, not access
checks. Amounts use integer minor units plus currency. Explicit order states cover
pending, paid, refunded, disputed, expired and revoked; preserve transition history.

Gate enrollment AND premium content delivery through authenticated entitlements.
The current public pack-content endpoint cannot remain unchanged for paid packs.
Keep enrollment version pinning independent of price changes. Specify access-expiry
behavior without deleting learning history.

Webhooks must verify signatures, deduplicate provider/event ID, check order/amount/
currency and atomically update payment state and entitlement. Never trust a browser
success redirect. Test duplicate, delayed, out-of-order, refund and dispute events
with local fixtures before selecting or activating a provider. This roadmap does
not authorize a paid service.

Gate: no access bypass/double fulfillment; replay/refund tests pass; support can
explain access from audit history; explicit approval before sandbox integration or
live charges, with business/finance review.

## 4. Organization and classroom licenses

Add organizations, memberships, tenant roles, seats and invitation lifecycle. Decide
multi-organization membership rules. Every tenant query must use authenticated
membership, with cross-tenant tests and concurrent seat-allocation checks. Reporting
requires consent, minimization and retention policy. Completion is not an official
academic record; school connectors require separate authorization.

## 5. Operational readiness and approved launch

Add pagination/quotas, shared abuse controls, jobs, migration tooling, encrypted
storage, backup/restore drills, metrics/alerts, support/incident runbooks and load
tests. Move to PostgreSQL when measured concurrency/topology requires it, preserving
exact replay and relational constraints. Security review and recovery drills run in
separately approved infrastructure with distinct domains, identities and volumes.

Production launch requires explicit approval after product, privacy, content,
security and payment acceptance. Keep the personal Diploma Quest service and
Tailer's data outside every migration, fixture and deployment.
