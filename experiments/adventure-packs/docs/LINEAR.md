# Linear tracking

Project: [diploma](https://linear.app/pixelated/project/diploma-ccfbda6a969b)

Team: Diploma Quest (`DIP`)

Reconciled: 2026-11-17 against `bc68d0f`. Updated 2026-12-07 for DIP-23: the
experiment design and aggregate funnel readout landed in
[GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md); no launch, outreach or charge ran.

The Linear project contains nine completed personal Diploma Quest hardening issues
(`DIP-1` through `DIP-9`) and the 19 Adventure Packs commercial issues below. The
personal-game issues are not evidence of commercial progress.

## Milestone map

| Linear milestone | Progress | Issues | Current state |
| --- | ---: | --- | --- |
| Commercial Foundation | 100% | DIP-10 through DIP-12 | Baseline, modular-monolith architecture and repository isolation complete |
| Playable Commercial MVP | 100% | DIP-14 through DIP-18 | Complete local learner and player journey |
| Content & Learning Quality | 25% | DIP-19 through DIP-21 | Working sample content and accessibility foundation; independent review and deeper learning design remain |
| Monetization & Pilot Readiness | 31.25% | DIP-13, DIP-22 through DIP-24 | Entitlements and commerce contracts complete; pilot, provider and growth validation remain |
| Platform Expansion | 0% | DIP-25 through DIP-28 | Not started |

## Issue status

| Issue | State | Local evidence or remaining gap |
| --- | --- | --- |
| DIP-10 | Done | Baseline audit, build, tests and commercial branch isolation verified |
| DIP-11 | Done | Dedicated branch/worktree/storage isolation and server-side `master` protection verified |
| DIP-12 | Done | Hono modular monolith, SQLite boundaries and architecture decisions documented |
| DIP-13 | In Review | Source-linked segment decision matrix and first paid-pack recommendation in [SEGMENT_DECISION.md](SEGMENT_DECISION.md): IT-support career-changer wedge, $19 first test, validation hypotheses and stop/go. No PMF or learner evidence claimed |
| DIP-14 | Done | Immutable versioned pack catalog and publisher ownership enforced |
| DIP-15 | Done | Learner authentication, session ownership and authorization boundaries implemented |
| DIP-16 | Done | Enrollments, mastery, progress and transactionally idempotent attempts implemented |
| DIP-17 | Done | Catalog, onboarding, journal, map, lessons, assessment, retry, resume and completion implemented |
| DIP-18 | Done | 27 automated tests, two Chromium journeys and 38 axe-tested responsive states |
| DIP-19 | In Progress | Original 0.4.1 pack: 5 regions, 8 quests, 26 questions with a question-to-objective map and a novel-scenario Field Test capstone; independent subject-matter review remains |
| DIP-20 | In Progress | Explanations, retries and lesson review exist; spaced retrieval and delayed transfer evidence remain |
| DIP-21 | In Progress | Commercial visual system and automated accessibility foundation exist; human assistive-technology audit and artwork remain |
| DIP-22 | Done | Free/paid access, products, offers, orders, entitlements and signed local test-billing events implemented |
| DIP-23 | In Progress | Free demo shipped; hypotheses, funnel readout (`pnpm funnel` with cohort and 7-day completion window), competitor pricing, unit economics and stop/go thresholds recorded in [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md); Experiment 1 [operator kit](OPERATOR_KIT.md) and synthetic H1 baseline verified. No launch, outreach or charge has run |
| DIP-24 | In Progress | Export/deletion, local operations and test billing exist; recovery, backup drill, real provider and deployment gates remain |
| DIP-25 | Backlog | Organizations, cohorts, roles and institutional licensing are not implemented |
| DIP-26 | Backlog | Creator tooling, publishing workflow and marketplace are not implemented |
| DIP-27 | Backlog | AI tutoring has not been prototyped or evaluated |
| DIP-28 | Backlog | White-label deployment and repository-split decisions await customer evidence |

## Verification anchor

The 2026-11-17 reconciliation used the pushed commercial commit
`bc68d0fc757607b0318edecf9992f9558131b5b1` and the evidence recorded in
[STATUS.md](STATUS.md). Future status changes should update this file, the Linear
project, and the affected roadmap section together.

`DIP-11` was subsequently closed after GitHub verified `master` protection with
required pull requests, strict `integration`/`web-check`/`ui-smoke` checks,
administrator enforcement, blocked force pushes/deletion and conversation resolution.
