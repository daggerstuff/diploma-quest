# Commercial milestone status — 2026-11-17

## Baseline and isolation

Repository privacy verified via `gh repo view`: private. Commercial worktree:
`/home/chad/diploma-quest-commercial`, branch `commercial/adventure-packs`.
Milestone base HEAD `8fbda72`, three commits ahead of remote `bf1f08e`. Common
ancestor with master `f72e7d7`; baseline divergence was master 48 / commercial
9 commits.
Local and remote master both `d432933a6649147741dcd54773f7158eb1c7404c`.
GitHub reports `protected: false` for master: the directive is enforced as an
operating constraint; server-side protection is not enabled by this work.
No repository settings, production files, deployment triggers or remote refs changed.

Baseline: `pnpm test` 18/18, `pnpm lint` clean, `pnpm demo` 100% completion.
Retained the functional authenticated backend rather than replacing it.

## Implemented this pass

- Responsive server-rendered discovery, preview, sign-in/registration, journal,
  region trail, unlocked quest player, result pages, completion and lesson review.
- Original IT-support introduction 0.2.0: nine lessons, six objectives, seven
  questions. Existing sample 0.1.0 and pinned enrollments remain unchanged.
- Optional bounded lesson/objective schema; escaped plain-text publishing; only
  explicit browser assets served. Grading keys never enter page markup.
- Owner-scoped result retrieval; result/lesson pages enforce authorization.
- Idempotent retry after a saved response is lost; current form retains answers,
  prevents edited replay and offers map-based recovery.
- Password rotation revokes all sessions; owner-scoped JSON export and transactional
  learner deletion are available from the account page. Publisher deletion remains
  operator-only.
- Local seed command, design tokens, curriculum process and sourced commercial
  recommendation. No new database schema is required for additive JSON.

## Verification

| Command | Observed result |
| --- | --- |
| `pnpm test` | 23/23 unit/HTTP/storage tests pass; includes build |
| `pnpm lint` | Type-aware oxlint clean across source, tests and browser JS |
| `AP_QA_DIR=/tmp/adventure-packs-account-qa pnpm test:browser` | Real-Chromium journey passes |
| Frontend `check-draft-guard.ts public src/backend/ui` | Five files clean |
| `pnpm demo` | Original engine sample completes at 100% |
| `pnpm seed` twice in disposable AP_DATA_DIR | Publishes once; second run preserves content |
| Seed ownership regression | Passes; mutation removing publisher check makes the test fail |
| Password-session regression | Passes; mutation skipping global session deletion makes the test fail |
| `pnpm audit --prod` | No known vulnerabilities |

Browser journey: preview -> registration -> password rotation -> enrollment ->
locked-map states -> lesson -> failed assessment -> explanations -> retry -> lose
committed response -> same-key replay with one saved attempt -> sign out ->
sign in/resume -> remaining quests -> completion -> read-only review -> account
deletion. No page errors. API suites cover cross-learner access, export/deletion
isolation, pinning, database failures, two-process concurrency and restart.

36 synthetic-data screenshots: nine states x 390/1440 widths x light/dark in
`/tmp/adventure-packs-account-qa`. Captures are temporary local evidence, not committed.
Mobile map and desktop catalog captures were visually inspected. No image-reference
fidelity claim; the region trail is deliberately simple, with no artwork yet.

| Accessibility item | Result / evidence |
| --- | --- |
| Contrast / semantics | PASS automated: axe WCAG A/AA tags on 36 states, zero violations |
| Focus | PASS sampled: Tab on sign-in has a solid ring; global focus-visible rule, no fixed overlays |
| Target sizes | PASS automated axe checks; native choice labels have 44px minimum rows |
| Keyboard | Native controls and sampled Tab focus pass; full assistive-technology user audit unverified |
| Reflow / spacing | PASS: 36 captures fit; 320px lesson with expanded spacing has no horizontal overflow |
| Authentication / entry | Autocomplete/paste supported; no cognitive challenge, drag, or repeated identity entry during enrollment |
| Stable controls | PASS: assessment button dimensions unchanged after interrupted response |
| Design system | Shared templates and CSS tokens; both themes; draft guard clean |

These are accessibility foundations, not a WCAG conformance certification.

## Remaining risks and next priority

Local validation application, not production-ready. No organization tenancy,
entitlements, billing, analytics, verified email, recovery, operational recovery
drill or public deployment. SQLite is single-host and the auth limiter is per-process.
Independent subject-matter review and delayed transfer evaluation have not occurred.
Seven reused questions cannot establish broad competency.

Now: review and commit the reproducible playable baseline.
Next: email verification/recovery and reviewed fresh transfer scenarios; then
enforce provider-independent free/paid entitlements.
Later: PostgreSQL/institution roles and separately authorized pilot operations.
Explore: $12/$19 scenario packs and educator referrals; no demand proven.
Avoid: marketplace, live billing, paid AI, production reuse and native duplication.

COMMERCIAL_STRATEGY.md records dated sources and hypotheses. Future milestones
must preserve isolation and commit verified increments on the commercial branch.
