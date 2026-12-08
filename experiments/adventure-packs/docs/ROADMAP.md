# Commercial roadmap

Linear project: [diploma](https://linear.app/pixelated/project/diploma-ccfbda6a969b).
Detailed issue and milestone mapping: [LINEAR.md](LINEAR.md).

| Linear milestone | Issues | Current progress |
| --- | --- | ---: |
| Commercial Foundation | DIP-10 through DIP-12 | 100% |
| Playable Commercial MVP | DIP-14 through DIP-18 | 100% |
| Content & Learning Quality | DIP-19 through DIP-21 | 25% |
| Monetization & Pilot Readiness | DIP-13, DIP-22 through DIP-24 | 31.25% |
| Platform Expansion | DIP-25 through DIP-28 | 0% |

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
Publisher-owned products and versioned offers, learner orders, explicit order states,
and a signed local test-provider webhook are also implemented. Event ID deduplication,
payload hashing, monotonic provider sequence, amount/currency checks and atomic
order/entitlement transitions are covered by integration tests. No browser checkout,
real provider, network payment call, refund operator tooling or real charge exists.

Model products, offers, orders, entitlements and billing_events separately. Products
reference content/version policies; provider price IDs are configuration, not access
checks. Amounts use integer minor units plus currency. Explicit order states cover
pending, paid, refunded, disputed, expired and revoked; preserve transition history.

Gate enrollment AND premium content delivery through authenticated entitlements.
The current public pack-content endpoint cannot remain unchanged for paid packs.
Keep enrollment version pinning independent of price changes. Specify access-expiry
behavior without deleting learning history.

The local test webhook now verifies signatures, deduplicates provider/event ID, checks
order/amount/currency, rejects stale sequence and atomically updates payment state and
entitlement. Never trust a browser success redirect. A real provider adapter must
preserve these contracts and be selected only after explicit approval.

Gate: no access bypass/double fulfillment; replay/refund tests pass; support can
explain access from audit history; explicit approval before sandbox integration or
live charges, with business/finance review.

## 3a. Growth validation (DIP-23)

The free demo `it-support-demo` is the top of the paid funnel. The hypotheses,
funnel definitions, sourced competitor prices, unit-economics worksheet and
pre-registered stop/go thresholds live in [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md).
`pnpm funnel` reads aggregate activation counts from rows the prototype already
stores; it adds no tracker, cookie or third-party call. A cohort label and a 7-day
completion window make the H1 readout exact. The Experiment 1 [operator
kit](OPERATOR_KIT.md) has the consent note, session script, log template, cohort
commands and data handling. The segment decision and first paid-pack recommendation
are in [SEGMENT_DECISION.md](SEGMENT_DECISION.md). No outreach, launch or charge
has run.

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
