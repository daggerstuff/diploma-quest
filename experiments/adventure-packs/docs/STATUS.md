# Commercial milestone status — 2026-11-17

## Baseline and isolation

Repository privacy verified via `gh repo view`: private. Commercial worktree:
`/home/chad/diploma-quest-commercial`, branch `commercial/adventure-packs`.
Commercial implementation anchor `bc68d0fc757607b0318edecf9992f9558131b5b1` is
pushed. Documentation-only Linear reconciliation follows that implementation without
changing the runtime evidence. Check the live branch with `git status` for current
upstream alignment. Common ancestor with master `f72e7d7`; baseline divergence was
master 48 / commercial 9 commits.
Local and remote master both `3c0b862ec1fe47188a1eb2903e0ded75a67c78d4`.
GitHub reports `protected: true` for master. Pull requests, the
`integration`/`web-check`/`ui-smoke` checks, administrator enforcement, blocked force
pushes/deletion and conversation resolution are enabled.
No repository settings, production files, deployment triggers or remote refs changed.

Baseline: `pnpm test` 18/18, `pnpm lint` clean, `pnpm demo` 100% completion.
Retained the functional authenticated backend rather than replacing it.

## Implemented this pass

- Responsive server-rendered discovery, preview, sign-in/registration, journal,
  region trail, unlocked quest player, result pages, completion and lesson review.
- Free demo `it-support-demo` 1.0.1: one region, two quests, six questions and about
  ten minutes, written independently of the expedition so neither pack can drift. It
  is the free tier's entry point (DIP-23); the expedition is the full offering.
- Original IT-support introduction 0.4.1: five regions, eight quests, twenty-three
  lessons, twenty-four objectives and twenty-six questions, with a question-to-objective
  map, a review checklist and a novel-scenario Field Test capstone. Existing sample 0.1.0
  and pinned enrollments remain unchanged.
- Optional bounded lesson/objective schema; escaped plain-text publishing; only
  explicit browser assets served. Grading keys never enter page markup.
- Owner-scoped result retrieval; result/lesson pages enforce authorization.
- Idempotent retry after a saved response is lost; current form retains answers,
  prevents edited replay and offers map-based recovery.
- Password rotation revokes all sessions; owner-scoped JSON export and transactional
  learner deletion are available from the account page. Publisher deletion remains
  operator-only.
- Pack versions declare free or paid access. Paid versions expose a public preview
  without lessons or questions; active version-specific entitlements are required for
  full content, enrollment, progress and attempts. Operator grants and revocation
  preserve progress and migrate revision-1/2 databases to revision 3.
- Publisher-owned products and exact-version offers use positive integer minor units
  and three-letter currencies. Learner orders snapshot server-owned amounts. A signed,
  time-bounded local test-provider webhook deduplicates event IDs, rejects stale
  sequence, validates amount/currency and atomically updates order state and access.
- Local seed command, design tokens, curriculum process and sourced commercial
  recommendation.

## Linear reconciliation

The [diploma](https://linear.app/pixelated/project/diploma-ccfbda6a969b) project was
reconciled on 2026-11-17. The commercial issue mapping, milestone progress and local
evidence are maintained in [LINEAR.md](LINEAR.md). The project status update records
the completed foundation/MVP/commerce work, the `master` branch-protection gap and
the next pilot/provider gates.

## Verification

| Command | Observed result |
| --- | --- |
| `pnpm test` | 27/27 unit/HTTP/storage tests pass; includes build |
| `pnpm lint` | Type-aware oxlint clean across source, tests and browser JS |
| `AP_QA_DIR=/tmp/adventure-packs-commerce-qa pnpm test:browser` | Free-player and paid-access Chromium journeys pass |
| Frontend `check-draft-guard.ts public src/backend/ui` | Five files clean |
| `pnpm demo` | Original engine sample completes at 100% |
| `pnpm seed` twice in disposable AP_DATA_DIR | Publishes once; second run preserves content |
| Seed ownership regression | Passes; mutation removing publisher check makes the test fail |
| Password-session regression | Passes; mutation skipping global session deletion makes the test fail |
| Paid-access regression | Passes; mutation treating paid packs as free makes the test fail |
| Billing-amount regression | Passes; mutation skipping amount/currency comparison makes the test fail |
| Live CLI/curl commerce journey | Product, offer, pending order, signed payment, duplicate event and refund verified; refunded content returned 403 |
| GitHub `master` protection | Verified through the API: protected, strict required checks, admin enforcement and force-push/deletion blocks |
| `pnpm audit --prod` | No known vulnerabilities |

Free-player journey: preview -> registration -> password rotation -> enrollment ->
locked-map states -> lesson -> failed assessment -> explanations -> retry -> lose
committed response -> same-key replay with one saved attempt -> sign out ->
sign in/resume -> remaining quests -> completion -> read-only review -> account
deletion. Paid-access journey: locked preview -> sign in -> operator grant -> full
content -> enrollment -> operator revocation -> journal access paused. No page errors.
API suites cover cross-learner access, export/deletion isolation, version entitlements,
pinning, migration, commerce ownership, signed webhook rejection, duplicate event
replay, stale/out-of-order events, amount mismatch, refund/dispute transitions,
database failures, two-process concurrency and restart.

38 synthetic-data screenshots: the 36-state responsive matrix plus paid locked and
entitled states in `/tmp/adventure-packs-commerce-qa`. Captures are temporary local
evidence, not committed. Mobile map, catalog and paid preview captures were visually
inspected. No image-reference fidelity claim; the region trail is deliberately simple,
with no artwork yet.

| Accessibility item | Result / evidence |
| --- | --- |
| Contrast / semantics | PASS automated: axe WCAG A/AA tags on 38 states, zero violations |
| Focus | PASS sampled: Tab on sign-in has a solid ring; global focus-visible rule, no fixed overlays |
| Target sizes | PASS automated axe checks; native choice labels have 44px minimum rows |
| Keyboard | Native controls and sampled Tab focus pass; full assistive-technology user audit unverified |
| Reflow / spacing | PASS: 38 captures fit; 320px lesson and account states have no horizontal overflow |
| Authentication / entry | Autocomplete/paste supported; no cognitive challenge, drag, or repeated identity entry during enrollment |
| Stable controls | PASS: assessment button dimensions unchanged after interrupted response |
| Design system | Shared templates and CSS tokens; both themes; draft guard clean |

These are accessibility foundations, not a WCAG conformance certification.

## Remaining risks and next priority

Local validation application, not production-ready. No organization tenancy,
browser checkout, real billing provider, refund tooling, tax handling, analytics,
verified email, recovery, operational recovery drill or public deployment. Commerce
events are local synthetic contracts, not purchases; retention, access-expiry and
chargeback policy still need product and finance review.
SQLite is single-host and the auth limiter is per-process. Independent subject-matter
review and delayed transfer evaluation have not occurred. Twenty-six original questions
across eight quests still cannot establish broad competency.

Now: complete private pilot readiness, account recovery and independent learning review.
Next: select and integrate an approved sandbox billing provider behind the existing
order/event boundary; continue email recovery and reviewed transfer scenarios.
Later: PostgreSQL/institution roles and separately authorized pilot operations.
Explore: $12/$19 scenario packs and educator referrals; no demand proven.
Avoid: marketplace, live billing, paid AI, production reuse and native duplication.

COMMERCIAL_STRATEGY.md records dated sources and hypotheses. Future milestones
must preserve isolation and commit verified increments on the commercial branch.
