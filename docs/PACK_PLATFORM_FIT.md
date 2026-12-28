# Adventure Packs: platform and business-model fit

Linear: DIP-347. Written 2026-12-28. An input to the distribution decision,
not the decision itself — assumptions are labeled as assumptions, and the
triggers that would change the answer are at the bottom. Market terms move;
re-check `facts.md` before acting.

## What is being scored

The commercial prototype `experiments/adventure-packs/`: server-rendered
quest packs (catalog → preview → enroll → journal/map → graded attempts),
immutable published versions, entitlements, and products/offers/orders with
signed **test** billing. No real payment provider, no public deployment.

Candidate platforms: **responsive web** (current), **Android**, **iOS**.
Candidate business models: **one-time pack purchase** (the $19 anchor in
`SEGMENT_DECISION.md`), **subscription**, **free + cosmetic/IAP**.

## Rubric (adapted, not copied)

The indie-game-design platform-fit rubric scores Steam-vs-mobile on five
weighted axes; this adapts it to web-vs-native-apps for a content product.
Preset numbers are starting points, not standards. Weights: BM compatibility
30 (heaviest — if this is wrong, everything is wrong), distribution &
discovery 25, session structure 15, content mechanics 15, platform cost &
constraints 15. Scores are 1–5, weighted to /100. Every score cites the
evidence that decided it.

## Scores

| Axis (weight) | Web | Android | iOS |
|---|---|---|---|
| BM compatibility (30) | **5** — one-time purchase needs only a checkout link; no store cut, no store rules; entitlement code already exists | **3** — Play Billing required for digital goods (15–30% cut or approved alternative-billing program); sideload APK can take own payments but has no store rails | **2** — App Store IAP 15–30%; US external-purchase link exists but carries fees and entitlement complexity; EU DMA routes don't help a US-first product |
| Distribution & discovery (25) | **2** — zero store shelf; discovery is entirely own links/partners (the actual plan anyway) | **3** — Play Store search + featuring possible, but a study-content app competes with free edu apps; sideload has ~zero discovery | **2** — App Store discovery possible but review + IAP friction; AltStore PAL is EU/JP/BR-only and needs notarized apps; Classic's 7-day expiry makes paid apps impractical |
| Session structure (15) | **5** — quests are 5–15-minute sittings, resumable via journal; already built | **4** — same web UI in a shell; nothing native needed | **4** — same |
| Content mechanics (15) | **5** — text/quiz/json content is the native format; server-rendered, no engine | **4** — WebView/TWA wrapper works; no native advantage | **4** — same |
| Platform cost & constraints (15) | **5** — already deployed shape; no review, no store fees, instant updates | **3** — $25 Play account + review + targetSdk 36+ policy (repo already targets 37); ongoing store-policy exposure | **2** — $99/yr Apple account + review; sideload path has the 7-day expiry problem for anything a customer pays for |
| **Weighted total** | **~85** | **~66** | **~52** |

Score cells cite the deciding evidence inline; every external claim traces to
a dated row in [`facts.md`](facts.md) (all checked 2026-12-28). Anything not
grounded there is a labeled judgment, not a measured fact — the weights
themselves are the rubric's stated preset, not a standard.

## Business-model scores (same rubric, BM axis only)

| BM | Fit | Why |
|---|---|---|
| One-time pack purchase ($9–$29 anchors) | **High on web** | Matches the asset: immutable versions = the thing bought stays bought; entitlements already enforce exact-version access; no recurring content cadence needed |
| Subscription | **Low everywhere** | `COMMERCIAL_STRATEGY.md` already says premature: no repeated review value or content cadence; churn math untested |
| Free + cosmetic/IAP | **Low** | Cosmetics don't fit a study-content product; IAP adds store review, refund and entitlement/restore surface for no learner value (randomized items would add odds-disclosure duties on top) |

## Recommendation

**Web is enough for now — say so plainly.** Sell the $19 one-time pack
through a web checkout when a paid pilot is authorized; the engine already
has the entitlement and order shape to honor it. Do not build Android or
iOS pack apps, and do not build a subscription or cosmetic layer.

What would change the answer:

- **Pack sales signal** — if the web pilot sells, revisit whether a Play
  listing is worth the IAP cut (Android) before touching iOS.
- **School-district / cohort interest** — institutions may require
  procurement, tenancy or rostering; that is the `PLATFORM_STRATEGY.md`
  white-label question, priced separately, not an app-store question.
- **Author demand** — external pack authors change the product into a
  marketplace; `QUEST_STUDIO.md` sequences that before any platform spend.
- **A named buyer requiring a native app** — then the Android WebView/TWA
  wrapper is the cheap path; iOS waits for a real App Store decision.

## Honest deltas

- The rubric's heaviest axis assumes payments matter now; today **no payment
  provider is integrated at all** — the test-billing webhook proves contract
  shape only (`experiments/adventure-packs/docs/STATUS.md`, ROADMAP §3).
- Web's weak score on distribution is real but irrelevant to the current
  bottleneck, which is pilot authorization and content review, not shelf
  space.
- Scores are judgments, not measurements; the growth experiment's stop/go
  thresholds in `GROWTH_EXPERIMENTS.md` are the evidence that actually moves
  this decision.
