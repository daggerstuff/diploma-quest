# Platform strategy: white-label Quest Engine and repository split

Linear: DIP-28. Written 2026-12-05. Prices and market positions move; re-check
before acting on them. For the Adventure Packs product's scored
platform/business-model fit (web vs Android vs iOS, one-time vs subscription
vs IAP), see [`PACK_PLATFORM_FIT.md`](PACK_PLATFORM_FIT.md) (DIP-347).

## The question

Two separate decisions get bundled under "platform":

1. Should the engine become a **white-label product** other organizations run under
   their own brand?
2. Should the **repository** split, or the engine be extracted as its own package?

They are not the same decision, and the second does not require the first.

## What exists today

- One Node 24 server, one SQLite file, one player and one Game Master. There is no
  tenancy: `docs/PILOT_READINESS.md` blocker 6 records that a multi-learner pilot
  needs a schema change, not a configuration change.
- The reusable unit already exists and is already isolated:
  `experiments/adventure-packs/` is a separate package with its own SQLite, its own
  ledger, a strict content schema (`src/core.ts` `validatePack`), immutable published
  versions, publisher roles, catalog/preview and entitlement checks. It shares no data
  or code with the game.
- What is *not* isolated is the game: XP, coins, evidence, credits, the Game Master
  review loop and the native clients are all bound to the single-player model.

## Market evidence

- White-label LMS is a crowded, **sales-led** category. Thinkific markets an enterprise
  white-label tier (Thinkific Plus) alongside its self-serve plans, and LearnWorlds
  lists white-label plans on its published pricing page
  (<https://www.thinkific.com/blog/white-label-lms/>, <https://www.learnworlds.com/pricing/>).
  Buyers in this category expect tenancy, SSO, reporting, SLAs and a support contract.
- The open-source alternative is free but not cheap: Moodle is GPL-licensed with a
  protected trademark, so a white-label deployment is legally possible but carries
  hosting, upgrade and customization cost
  (<https://docs.moodle.org/dev/License>, <https://moodle.com/trademarks/>).
  Competing on "an LMS, but pixel art" is competing on the axis where the incumbents
  are strongest and the differentiator is weakest.

## Fit against our actual differentiator

The differentiator is the **game loop around practice** — quests, mastery, feedback,
the arcade, the mascot — not LMS breadth (gradebooks, SCORM, cohorts, reporting).
White-labeling would require building exactly the breadth we do not have, for buyers
who compare on breadth. That is a different company, not a bigger version of this one.

## Recommendation

1. **No white-label now.** Do not build tenancy, SSO or reporting for a hypothetical
   buyer. Keep `docs/PILOT_READINESS.md` blocker 6 open and honest.
2. **Keep the pack engine as the reusable unit.** It is already isolated, already
   versioned, already validated. If anything is ever sold as a platform, it is
   "publish a pack, get a player", not "run our LMS".
3. **Do not split the repository yet.** The current split (`experiments/adventure-packs`)
   gives the isolation benefit without the cost of two release processes. A real split
   becomes worthwhile only when the pack engine has a consumer outside this repo.
4. **Keep the option cheap.** Two habits preserve it: never import game code into the
   pack package (already true), and keep the pack schema versioned so a future
   extractor has a stable contract (`schemaVersion` is already in every pack).

## What would change this

- A **named buyer** with a budget and a tenancy requirement: then price the work
  (tenancy, SSO, reporting, data isolation, support) before agreeing to anything.
- **Three or more external pack authors** publishing: then the engine is a platform by
  usage, and the split follows demand rather than hope.
- A **regulatory** reason to separate learner data from content (for example a school
  requiring its own data store): that is a deployment decision, not a white-label one.

## Open questions worth measuring before any pivot

- What would a tenancy change actually cost? Start from the 22-table schema and count
  every table keyed by `player_id`; that is the blast radius.
- What does an institutional buyer ask for first in a demo? If it is reporting, the
  product is an LMS to them and this engine is the wrong base.
