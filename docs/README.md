# docs

Human-facing index for the committed documentation. The agent-facing route map is
[`AGENTS.md`](AGENTS.md). Files stay flat on purpose: scripts, workflows, the runbook
checker and the truth checker reference these paths directly, so a folder move would break
more than it organizes.

## Readiness and operation

- [`PILOT_READINESS.md`](PILOT_READINESS.md) — security, privacy, deployment and operations verdict, with the blockers for outside learners.
- [`PILOT_RUNBOOK.md`](PILOT_RUNBOOK.md) — operator procedure, matched against a running server by `scripts/check-pilot-workspace.mjs`.
- [`DOTENVX.md`](DOTENVX.md) — encrypted repo `.env` and per-host secret setup.
- [`IOS_SIDELOAD.md`](IOS_SIDELOAD.md), [`APP_UPDATES.md`](APP_UPDATES.md) — unsigned IPA distribution and update notices.

## Product, privacy and learning

- [`PLATFORM_STRATEGY.md`](PLATFORM_STRATEGY.md) — platform and distribution direction.
- [`GAME.md`](GAME.md) — the game design one-pager: core loop, time budget, ships/cut lists, numeric provenance, ship rules and edge-case answers.
- [`facts.md`](facts.md) — dated platform and policy facts ledger with re-check paths.
- [`PACK_PLATFORM_FIT.md`](PACK_PLATFORM_FIT.md) — scored platform/business-model fit for Adventure Packs.
- [`../experiments/adventure-packs/docs/GROWTH_EXPERIMENTS.md`](../experiments/adventure-packs/docs/GROWTH_EXPERIMENTS.md) — the DIP-23 growth artifact (hypotheses, funnel, unit economics, stop/go), kept in the prototype that owns the demo; the game server's own readout is `GET /api/ops/funnel`.
- [`GROWTH_EXPERIMENTS.md`](GROWTH_EXPERIMENTS.md) — hypotheses, the activation funnel the server counts, the unit-economics worksheet and stop/go thresholds.
- [`PRIVACY.md`](PRIVACY.md), [`TERMS.md`](TERMS.md), [`STUDENT_RECORDS.md`](STUDENT_RECORDS.md) — the served notices and the student-record boundary.
- [`DATA_PROCESSING.md`](DATA_PROCESSING.md) — what reaches each processor, which agreement is missing, and the request packet to close it.
- [`SECURITY_ASSESSMENT.md`](SECURITY_ASSESSMENT.md) — pre-pentest self-assessment and the commissioning brief (not a substitute for one).
- [`ORGANIZATIONS.md`](ORGANIZATIONS.md) — cohorts, roles, the permission matrix, the tenancy ADR and licensing shapes.
- [`LEARNING_SCIENCE.md`](LEARNING_SCIENCE.md), [`AI_TUTOR.md`](AI_TUTOR.md) — study design and the Ellie model boundary.
- [`NATIVE_ACCESSIBILITY_SWEEP.md`](NATIVE_ACCESSIBILITY_SWEEP.md) — the TalkBack/VoiceOver script for DIP-201's manual half.

## USCI workspace

- [`USCI_CONNECTION.md`](USCI_CONNECTION.md) — the read-only source layer and what it will not claim.
- [`USCI_WORKSPACE_ACCEPTANCE.md`](USCI_WORKSPACE_ACCEPTANCE.md) — acceptance evidence for the workspace handoff.

## Features and surfaces

- [`NOTIFICATIONS.md`](NOTIFICATIONS.md), [`NOTIFICATIONS-PUSH.md`](NOTIFICATIONS-PUSH.md), [`NOTIFICATIONS-A11Y.md`](NOTIFICATIONS-A11Y.md) — Quest Notes, push and accessibility.
- [`ARCADE.md`](ARCADE.md), [`ARCADE-REFERENCES.md`](ARCADE-REFERENCES.md) — the unified Ellie's Slots arcade and the design references that informed it.
- [`ECONOMY_MODEL.md`](ECONOMY_MODEL.md) — generated pacing, coin-economy, streak and AI-tutor unit-cost tables from `scripts/economy-model.mjs`.
- [`TRAIL.md`](TRAIL.md) — the study trail board on the Chapter Map, the ticket tiles and the crest/stamp album.
- [`QUEST_STUDIO.md`](QUEST_STUDIO.md), [`DESIGN-REVIEW.md`](DESIGN-REVIEW.md), [`OPEN_DESIGN.md`](OPEN_DESIGN.md) — design workspace and review notes.
- [`RELEASE-NOTES.md`](RELEASE-NOTES.md) — shipped release history.

## Audits and improvement plan (2026-12-27)

- [`AUDIT_GAMEPLAY_2026-12-27.md`](AUDIT_GAMEPLAY_2026-12-27.md) — the player loop and server economy audited against research: what is working and must not break, then findings by severity.
- [`AUDIT_VISUAL_2026-12-27.md`](AUDIT_VISUAL_2026-12-27.md) — the shipped web surface checked against `design/DESIGN.md`, `design/tokens.css` and UI-appeal research.
- [`IMPROVEMENT_PLAN_2026-12-27.md`](IMPROVEMENT_PLAN_2026-12-27.md) — the historical pre-hyperplan input: the two audits distilled into a tiered plan (fixes, feel, growth), with facts corrected and per-item shipped/cut status added on 2026-12-28; superseded by the hyperplan decisions.
- [`COMMUNITY_EVIDENCE_2026-12-27.md`](COMMUNITY_EVIDENCE_2026-12-27.md) — fan-base research evidence (App Store reviews, subreddit threads, Steam reviews) measured against the plan's candidate items: cited by live URL and Wayback snapshot where available, not committed source, with health/disability/age/military spans redacted; decides nothing.
- [`HYPERPLAN_INSIGHTS_2026-12-27.md`](HYPERPLAN_INSIGHTS_2026-12-27.md) — the Phase 5 distillation from the hyperplan adversarial review (5 members, 3 rounds): hard constraints, converged decisions, the D14 coverage table mapping every audit finding to accept/defer/reject, risks, the pre-implementation open questions with their resolutions, and provenance.
- [`screenshots/2026-12-27/`](screenshots/2026-12-27/) — the rendered evidence behind both audits: 22 full-page captures of landing, player and Game Master surfaces at 1440×900 and 390×844, against a fresh seeded server. Reviewed image by image on 2026-12-28: no email addresses, real names, addresses, tokens or learner records; the only personal data is the household's own in-app display name ("Tay"), which is intentional here. The tree ignores `**/screenshots/` by default, so these are tracked by an explicit `git add -f`; anything added under this folder needs the same review.
- [`screenshots/2026-12-27/post-fix/`](screenshots/2026-12-27/post-fix/) — the F3 post-fix QA captures for the same pass: the 13 surface screenshots at 1440×900 and 390×844 across both roles and both motion modes, plus the 4x grain crops and contrast shots used for the V4/V11 measurements. Same PII review as the pre-fix set; tracked by explicit `git add -f`.

## Historical and append-only

- [`lockscreen-prototype.html`](lockscreen-prototype.html) — retired export; do not redeploy.
- `*-request.txt` and the signing ledgers — append-only trigger history; editing one is the trigger.
- `lock-widget/` — lock-surface widget references.
