# Creator ecosystem: Quest Studio, pack publishing and a marketplace

Linear: DIP-26. Written 2026-12-05. Market terms move; re-check before acting.
The platform/business-model fit scoring for the pack product lives in
[`PACK_PLATFORM_FIT.md`](PACK_PLATFORM_FIT.md) (DIP-347).

## The question

Could other people author packs, and should there be a **Quest Studio** (an authoring
product) and/or a **marketplace** (a place to sell them)?

Those are three different commitments — authoring tooling, publishing, and commerce —
and the first is worth doing long before the third.

## What exists today

`experiments/adventure-packs/` is already a publishing system without an authoring UI:

- A strict content schema validated in code (`src/core.ts` `validatePack`): ids,
  worlds, quests, prerequisites (cycle-checked), thresholds, 2–6 choices per question,
  a correct choice, an explanation per question, optional lessons and objectives.
- **Immutable published versions** (a trigger rejects updates), a publisher role, and a
  catalog with public preview that never exposes grading keys.
- Entitlements per learner per exact version, and commerce scaffolding: products,
  offers, orders and billing events with signed synthetic test billing.
- A seed CLI that publishes the demo and expedition packs, and `checkedPack` validation
  at the publish boundary.

What is missing for a creator is everything around the schema: an editor, a validation
report a non-programmer can act on, preview, versioning UX, review/moderation, and any
payout path.

## Market evidence

- Marketplaces set the terms and take a large share. Udemy has revised its instructor
  revenue share for subscription consumption
  (<https://teach.udemy.com/enabling-investment-subscription-terms-update/>). A
  marketplace is a distribution business with its own economics, not a feature of an
  authoring tool.
- The hard part of a marketplace is not publishing; it is **quality control and
  support**. Content that is wrong, unsafe or copied becomes the platform's problem the
  moment it carries the platform's name.

## What a Quest Studio would actually need, in order

1. **An authoring path a non-programmer can finish.** A form or a guided file format
   that produces a pack, plus a validation report that names the field and the fix
   ("quest `network-basics` question `dns-clue` needs an explanation").
2. **Preview.** The player already renders a preview from a published pack; a draft
   preview needs the same rendering without publishing.
3. **A review checklist.** The pack docs already carry one for the expedition
   (`docs/CURRICULUM_AND_CONTENT.md`): factual accuracy, safety language, distractor
   plausibility, licensing. That checklist is the moderation rubric; it exists.
4. **Versioning UX.** Publishing a new semantic version is already the model; the UI
   needs to explain that a new version does not move pinned enrollments.
5. **Only then commerce**: payouts, tax, refunds, dispute handling — each of which is a
   legal and financial commitment, not a code path.

## Recommendation

1. **Do not build a marketplace.** No supply signal exists: zero external authors, one
   in-house pack line.
2. **Build the authoring CLI and validation report first.** It is small, it uses the
   schema and `checkedPack` that already exist, and it is the thing a real author needs
   before anything else.
3. **Treat the existing review checklist as the moderation rubric.** Do not invent a
   second process.
4. **Keep the commerce scaffolding as scaffolding.** Products, offers and signed test
   billing prove the shape; they are not a payout system, and the docs already say so.

## What would change this

- **Five or more external authors** with finished packs: then a marketplace is a
  distribution decision worth pricing.
- **One organization** asking to publish privately for its own learners: then the
  product is private publishing (no marketplace, no payouts), which is closer to
  DIP-28's white-label question.
- **A legal opinion** on hosting third-party content (copyright, accessibility,
  safeguarding): required before any public marketplace, and not something code can
  answer.

## Open questions worth measuring

- How long does a non-programmer take to author one three-question quest with a
  validation report? That number decides whether Studio is a tool or a service.
- What fraction of packs fail `validatePack` on the first attempt, and on which field?
  That tells you what the editor must prevent, not just report.
