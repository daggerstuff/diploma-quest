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

## Historical and append-only

- [`lockscreen-prototype.html`](lockscreen-prototype.html) — retired export; do not redeploy.
- `*-request.txt` and the signing ledgers — append-only trigger history; editing one is the trigger.
- `lock-widget/` — lock-surface widget references.
