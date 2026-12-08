# Growth experiments: free demo, pricing and the activation funnel

Linear: DIP-23. Written 2026-12-07 against the prototype at
`experiments/adventure-packs` (demo pack `it-support-demo` 1.0.1, expedition
`it-support-foundations` 0.4.1).

This document is the acceptance artifact for DIP-23: hypotheses, conversion
events, a cost/unit-economics worksheet and stop/go thresholds. Nothing here has
been launched. No email was sent, no payment provider was contacted, no paid
acquisition was bought and no buyer evidence is claimed. Every number is labelled
**Observed**, **Reported** or **Hypothesis**.

## What already shipped

- A free, self-contained demo: `it-support-demo` 1.0.1, one region, two quests
  ("Take the report", "Close the loop"), six questions, about ten minutes. It is
  written independently of the expedition, and a test enforces that no prompt or
  lesson title is shared, so the two packs cannot drift into disagreeing copies.
- A paid-capable commerce contract with no real provider: version-specific
  entitlements, products, offers, orders and a signed local test webhook. No
  charge has ever been made.
- The activation funnel readout: `pnpm funnel` (see
  [The funnel we can measure](#the-funnel-we-can-measure)). It derives aggregate
  counts from rows the prototype already stores and adds no tracker.
- An operator kit for Experiment 1: consent note, session script, log template,
  cohort commands and data handling ([OPERATOR_KIT.md](OPERATOR_KIT.md)), plus a
  synthetic three-cohort rehearsal of the H1 readout.

## Hypotheses

Each hypothesis is falsifiable and names the readout that decides it. The free
demo is the top of the paid funnel; the expedition is the paid offering.

| ID | Hypothesis | Decision readout | Threshold |
|---|---|---|---|
| H1 Activation | Adults who create an account and start the free demo will mostly finish it, because it is ten minutes and two quests. | Demo completion among demo enrollees | **≥ 40%** master both quests within 7 days |
| H2 Value | Finishing the demo creates appetite for the full expedition. | Paid intent among demo completers | **≥ 25%** enroll in the paid pack or create an order within 14 days |
| H3 Price | A one-time pack at $19 converts better than the $9–$49 hypothesis range suggests at the low end and worse at the high end. | Purchase among demo completers, once a provider exists | **≥ 8%** at $19; ≥ 12% at $9; ≥ 5% at $29; ≥ 2% at $49 |
| H4 Message | A concrete-outcome landing headline beats an identity headline for account creation. | Account creation per landing session | **≥ 20% relative lift** for the concrete headline |
| H5 Segment | The two candidate audiences differ enough in completion to choose one beachhead. | Demo completion by self-reported audience | **≥ 15 percentage-point** gap; the higher segment becomes the beachhead (feeds DIP-13) |
| H6 Subscription | A $9/month subscription retains well enough to beat one-time packs. | Median paid lifetime and monthly churn | **≥ 3 months** median lifetime and **≤ 10%/month** churn |

H1–H3 and H6 are hypotheses, not findings. H4 needs a hosted origin and the
aggregate landing counter described below; it cannot be read from the local
prototype. H5 needs recruitment across both audiences.

The segment decision and first paid-pack recommendation are in
[SEGMENT_DECISION.md](SEGMENT_DECISION.md): entry-level IT support for
career-changers first, $19 as the first price test, and HS-equivalency as a later
distribution channel rather than a GED product.

## The funnel we can measure

The readout is `pnpm funnel` in `experiments/adventure-packs`. It reads the
commercial database and prints aggregate counts for the cohort of learner
accounts created in a window:

```sh
cd experiments/adventure-packs
pnpm funnel
AP_FUNNEL_SINCE=2026-12-08 AP_FUNNEL_JSON=1 pnpm funnel
AP_FUNNEL_COHORT=exp1-2026-12 AP_FUNNEL_COMPLETION_DAYS=7 pnpm funnel
```

The cohort is every learner account created in the window, or every tagged
account in the selected cohort; later stages are that cohort's state when the
command runs. Two optional filters make the readout match an experiment:

- `AP_FUNNEL_COHORT` scopes to accounts tagged at registration. The tag is an
  experiment code written to a separate `user_cohorts` side table only when the
  server runs with `AP_COHORT=<code>`. It contains no name, email or student
  record and is deleted with the account.
- `AP_FUNNEL_COMPLETION_DAYS=7` counts a completion only when the last attempt is
  within 7 days of starting that adventure. Without it, `finished` is lifetime
  completion. H1 uses the 7-day number.

The stages map to rows that already exist:

| Stage | Source | What is stored | Privacy note |
|---|---|---|---|
| Accounts created | `users` where `role='learner'` | account id, email, created time | Count only; the report never prints an id or email |
| Experiment cohort | `user_cohorts` | learner id, cohort code, assigned time | Count only; the code is an experiment label, never a name or school record |
| Started an adventure | `enrollments` | learner id, pack id/version | Count only |
| Answered a question | `attempts` | enrollment id, quest id, receipt JSON | Count only |
| Mastered a quest | `attempts.result` → `attempt.mastered` | receipt JSON | Count only |
| Finished an adventure | derived `completionPct === 100` | computed from attempts | Count only |
| Chose a paid offer | `orders` | learner id, offer, amount, state | Count only |
| Completed a payment | `orders.state='paid'` | order state | Count only; no real payment exists yet |

**No new tracking is added.** There is no analytics script, no cookie beyond the
session cookie, no IP address, user agent, referrer or third-party call. The
report is computed on the server from rows the learner already created, plus the
optional experiment code the operator assigns at registration, and it contains
no account identifiers.

**What is deliberately not measured:** anonymous landing-page views. A local
prototype has no honest way to count visitors without storing something about
them, and the page promises no third-party analytics. When a hosted preview
exists, the right shape is an edge or reverse-proxy aggregate: one row per UTC
day and public route, an integer count, no address, no cookie, no identifier.
That is the only addition needed for H4, and it should be reviewed as a privacy
change before it ships.

### Reading the numbers honestly

- A completion is a **practice** completion. It is not a certification, a grade
  or a claim of job readiness.
- H1 is a 7-day window. Use `AP_FUNNEL_COMPLETION_DAYS=7`; the default is
  lifetime completion and is context, not the H1 readout.
- Small cohorts are noisy. At 150 completers, an observed 8% purchase rate has a
  95% interval of roughly ±4.4 points. Do not treat a single week as a verdict.
- The first study is 20–30 participants, so it is a signal, not the pre-registered
  100-enrollee verdict. One participant is 3–5 percentage points.
- The funnel starts at account creation. Signup-to-activation is measurable
  today; visitor-to-signup is not, for the reason above.

## Competitor pricing (re-verified 2026-12-07)

These are anchors for the price hypothesis, not evidence that anyone will pay.
Promotions change the numbers weekly; record the date and the page when quoting.
**Observed** means the figure was read on the vendor's own page that day;
**Reported** means a secondary source and should be re-checked before use.

| Offering | Model | Public price | Confidence | Source |
|---|---|---|---|---|
| Professor Messer A+ Core 1 (220-1201) | One-time digital notes / practice exams / bundles | Course Notes $30; Practice Exams $30; Notes + Exams combo $50; Audio Course $70; Success Bundle $119. Printed-book editions: Core 1 Notes + Exams $90; Core 1 Success Bundle + books $159; videos free | Observed (official page) | <https://www.professormesser.com/220-1201-success-bundle/> |
| CompTIA CertMaster Learn A+ Core 1 (V15) | One-time 12-month access | **$259 sale / $369 regular** at CertInstructor (USD, in stock); $269 at a second reseller; $163 digital 1-year at VitalSource (page returned 403 on re-check, so Reported) | Observed (reseller page and its JSON-LD) / Reported (VitalSource) / **Unverified** (official US CompTIA store) | <https://certinstructor.org/products/comptia-a-core-1-certmaster-learn-v15-220-1201>, <https://certmaster-learn.com/products/comptia-a-core-1-certmaster-learn-v15-220-1201>, <https://www.vitalsource.com/products/comptia-certmaster-learn-for-a-core-1-220-1201-comptia-v9781642746013> |
| ACI Learning ITPro | Subscription | Standard **$379/yr or $39/mo** (annual saves 19%); Premium **$579/yr or $59/mo** (annual saves 18%) | Observed (official shop page; direct fetch returned HTTP 429, so the page text came through the search index) | <https://shop.acilearning.com/individuals/catalog/plans/itpro>, <https://shop.acilearning.com/individuals/pricing> |
| Pluralsight | Subscription | Core Tech **$30/mo monthly or $21/mo billed annually ($252/yr)**; single-cert plans (AI+, Cloud+, Data+, Security+) **$35/mo or $24.50/mo annual ($294/yr)**; Complete **$55/mo or $39/mo annual ($468/yr)** | Observed (pricing page structured data) | <https://www.pluralsight.com/individuals/pricing> |
| Coursera Plus | Subscription | **$59/month** monthly; annual list **$399/year**; a November 2026 “Save 40%” annual promotion was on the page (about $239 for the first year) | Observed (monthly) / Reported (annual list; not exposed in the server-rendered page) | <https://www.coursera.org/courseraplus>, <https://skillreceipt.com/articles/coursera-plus-vs-monthly>, <https://usagepricing.com/blueprint/coursera> |

Two corrections from the first pass:

- **Pluralsight was overstated.** The benefits page advertises higher anchors
  ($49/month Core Tech, $449/year), but the pricing page's own structured data
  lists Core Tech at $30/month or $21/month billed annually, and Complete at
  $55/month or $39/month billed annually. Plan naming and promotions vary; the
  pricing page is the checkout authority.
- **Professor Messer's bundle range was understated.** The digital ladder runs
  $30 to $119 (Success Bundle), and the printed editions run to $159.

What the anchors say:

- A single practice product from an independent creator sits at **$30–$119**
  digital, or **$90–$159** with printed books.
- A full vendor-aligned e-learning licence sits at **$163–$369**.
- Broad IT subscriptions sit at **$21–$55/month**, or **$252–$468/year**.
- A one-time $19–$29 pack is therefore priced as an **impulse purchase below the
  independent-creator bundle**, not as a subscription substitute. That is the
  gap this experiment tests. It is not a claim that the gap is empty.
- The official US CompTIA store did not expose a Core 1 individual price in
  accessible HTML. The reseller prices above are the verified USD anchors; the
  EU official store lists €297 for the older 220-1001 individual, which is a
  cross-check only and is not mixed into the USD range.

## Unit-economics worksheet

All figures below are **assumptions for planning**, not observed costs. Replace
them with real numbers before any spending decision. Currency: USD.

### Assumptions

| Input | Value | Basis |
|---|---|---|
| Authoring time, expedition 0.4.1 | 60 hours | Placeholder for a 5-region, 8-quest pack |
| Authoring rate | $50/hour | Opportunity cost, not a paid invoice |
| Independent content review | 8 hours × $50 = $400 | Original-content and accuracy review |
| Hosting and database | $20/month | Single small host |
| Support time per purchase | 10 minutes at $30/hour = $5.00 | Account, access and refund questions |
| Payment processing | 2.9% + $0.30 per charge | Typical US card rate; provider terms must be confirmed |
| Refund allowance | 5% of revenue | Planning allowance |
| Customer acquisition | $0 cash in the first experiment | No paid acquisition is authorized |

### Net revenue per sale

| Price | Processing fee | Net before refunds | Net after 5% refund allowance |
|---:|---:|---:|---:|
| $9.00 | $0.56 | $8.44 | $8.02 |
| $19.00 | $0.85 | $18.15 | $17.24 |
| $29.00 | $1.14 | $27.86 | $26.47 |
| $49.00 | $1.72 | $47.28 | $44.92 |

### Break-even

Fixed cost to recover: authoring $3,000 + review $400 = **$3,400** (hosting is
treated as a monthly operating cost below).

Contribution per sale = net after refunds − support ($5.00) − hosting allocation
($0.50).

| Price | Contribution per sale | Sales to recover $3,400 |
|---:|---:|---:|
| $9.00 | $2.52 | 1,350 |
| $19.00 | $11.74 | 290 |
| $29.00 | $20.97 | 163 |
| $49.00 | $39.42 | 87 |

At $9 the product needs volume it has no acquisition channel for. At $19–$29 it
needs a few hundred sales. That is why the first experiment tests **$19**, with
$9 and $29 as the pre-registered alternatives, and $49 as the upper anchor.

### Subscription variant

At $9/month: net after processing and refunds $8.02, minus hosting $0.50 and
support amortized at $1.67/month (10 minutes per subscriber per quarter) =
**$5.85 contribution per active subscriber-month**. Recovering $3,400 needs
**581 subscriber-months**. At a 3-month median lifetime that is about **194
subscribers**; at 8 months, about **73**. Without retention evidence, a
subscription is the riskier model, which is H6's job to test.

## Landing-page messaging

The current headline is an identity statement: **"Small quests. Real
capability."** The competing hypothesis is a concrete outcome. Candidate copy,
all original:

| Variant | Headline | Subhead | Hypothesis |
|---|---|---|---|
| A (current) | Small quests. Real capability. | Learn how to troubleshoot a workstation, investigate a connection and help someone get back to work. | Identity and tone carry the page |
| B (concrete) | Learn to close your first support ticket. | A ten-minute shift: take a vague complaint, test one change, and tell the user what happened. | A named outcome beats tone |
| C (low-pressure) | Your first IT support shift, without the pressure. | Two short quests. Explanations on every answer. No account needed to preview. | Beginners respond to safety |

Variant B is the one to test first against A, because it names the task the demo
actually performs. Do not run all three at once; two arms keep the sample size
manageable.

What shipped on 2026-12-07 is a smaller step in the same direction: the landing
page now leads with **"Try the free first shift"** and says "10 minutes · one
free adventure · no card" when a free pack is published. That is not an A/B
test; it is the baseline the test will start from.

## Experiment design

### Experiment 1 — demo activation (no launch required)

- **Question:** do adults who start the ten-minute demo finish it?
- **Population:** 20–30 adults recruited through existing networks and two
  workforce/community-college contacts. No paid ads. Synthetic accounts first.
- **Procedure:** follow [OPERATOR_KIT.md](OPERATOR_KIT.md). Each participant gets
  a fresh account, the consent note, and a think-aloud session. The operator runs
  a dedicated `AP_DATA_DIR`, starts the server with `AP_COHORT=<code>`, and
  records completion and where they stopped. Notes only; no audio or video.
- **Readout:** `pnpm funnel` with `AP_FUNNEL_COHORT=<code>`, the study window and
  `AP_FUNNEL_COMPLETION_DAYS=7`, plus the session notes. The demo row's `Finish %`
  is H1.
- **Decision:** H1 passes at ≥40% completion within 7 days. If completion is
  20–40%, fix the two quests before pricing work. Below 20% within 7 days after
  100 enrollees, stop and treat it as a product problem, not a marketing problem.

### Experiment 2 — price ladder (requires a payment provider and approval)

- **Question:** what price do demo completers accept?
- **Design:** one price per cohort, in order: $19 first. Do not randomize prices
  across simultaneous users; that invites arbitrage and unfairness.
- **Readout:** purchase among demo completers, refund rate, support minutes.
- **Decision:** H3 thresholds above. Move to $9 only if $19 lands below 8% but
  paid intent is above 25%; move to $29 only if $19 lands above 15%.

### Experiment 3 — landing message (requires a hosted origin)

- **Question:** does concrete-outcome copy beat identity copy?
- **Design:** two arms, one headline each, assigned at the edge; measure account
  creation per landing session. Use the aggregate counter described above.
- **Decision:** H4's 20% relative lift. This test needs thousands of sessions;
  it should not delay Experiment 1.

### Experiment 4 — segment (feeds DIP-13)

- **Question:** which audience completes more, career-changers or
  high-school-equivalency learners?
- **Design:** recruit at least 10 per segment and compare completion and
  qualitative reasons.
- **Decision:** H5's 15-point gap. If the gap is smaller, keep both and choose on
  distribution and willingness to pay instead.

## Stop/go thresholds

Pre-registered, so the result cannot be reinterpreted after the fact:

**Go to a paid pilot at $19** when all of these hold:

1. ≥ 150 demo completers in the cohort.
2. Demo completion within 7 days ≥ 40% (H1).
3. Paid intent ≥ 25% of completers (H2).
4. Purchase ≥ 8% of completers at $19 (H3), once payments exist.
5. Refunds ≤ 5% and support ≤ 10 minutes per purchase.
6. No unresolved accessibility or data-handling defect from the pilot.

**Iterate instead of deciding** when:

- Demo completion within 7 days is 20–40%: revise the two quests and rerun with a
  new cohort.
- Purchase is 3–8% at $19 but intent is ≥ 25%: test $9, then $29.
- Intent is below 25% but completion is high: the demo is fun but does not
  create appetite; test a stronger bridge from the demo's last screen to the
  expedition preview.

**Stop or park** when any of these hold:

- Demo completion within 7 days < 20% after 100 demo enrollees.
- Purchase < 3% at $19 after 150 completers, with intent also below 15%.
- Refunds > 10% or support > 20 minutes per purchase.
- Any pressure to fabricate testimonials, buyer quotes, completion claims or
  certification outcomes. That ends the experiment, not just the variant.

**Subscription:** proceed only if median paid lifetime ≥ 3 months and monthly
churn ≤ 10% (H6). Otherwise one-time packs are the model.

## Outreach plan (not sent)

The acceptance condition forbids sending communications automatically. This is
the script and routing, for the owner to approve and send:

1. **Personal network (10–15 people).** A short message: "I am testing a
   ten-minute IT-support practice adventure. Would you try it and tell me where
   you stopped? No cost, no data shared beyond the practice account."
2. **Two workforce/community-college contacts.** Ask whether a instructor would
   let a small group try the demo as optional practice, with no student records
   collected.
3. **One community post**, only after the owner approves the venue and wording.
   No claims of certification, job outcomes or school affiliation.
4. **No vendor, school or partner is contacted about integration in this
   experiment.** USCI outreach is DIP-48's thread and stays there.

The consent note, session script, log template and copy-ready messages are in
[OPERATOR_KIT.md](OPERATOR_KIT.md). Recruitment target: 20–30 participants, at
least 10 per candidate segment if Experiment 4 runs. Sessions are 15 minutes,
recorded as notes only, with no student identifier and no real school record.

## What would falsify the plan

- If demo completion is high but paid intent is near zero, the free demo is a
  pleasant dead end and the paid pack needs a different bridge, not a lower
  price.
- If completion is low because the questions are ambiguous, the content is the
  problem and pricing work is premature.
- If the only people who finish are already IT-adjacent, the beachhead is not
  "adult beginners" and DIP-13's segment question reopens.
- If support time per purchase exceeds 20 minutes, the product is not ready to
  sell at any of these prices.

## Reproducing the readout

```sh
cd experiments/adventure-packs
pnpm install --frozen-lockfile
pnpm seed                 # publishes the demo and expedition into a new database
pnpm funnel               # aggregate activation funnel, no identifiers
AP_FUNNEL_JSON=1 pnpm funnel
AP_FUNNEL_SINCE=2026-12-08 AP_FUNNEL_UNTIL=2026-12-15 pnpm funnel
AP_FUNNEL_COHORT=exp1-2026-12 AP_FUNNEL_COMPLETION_DAYS=7 pnpm funnel
```

The tests that prove the readout:

- `tests/funnel.integration.test.mjs` — a cohort of three learners, one finished
  adventure, one wrong-answer attempt and one paid-intent order; asserts every
  stage count, the per-pack breakdown, the absence of emails and UUIDs, the
  window filter, a registration cohort tag, deletion with the account, the
  7-day cutoff and the CLI's refusal of invalid windows, cohorts and day counts.
- `tests/funnel.synthetic.test.mjs` — three synthetic 100-account cohorts at 90%,
  30% and 16% completion within 7 days; asserts the demo row, the pass/iterate/
  stop bands, the day-8 exclusion and the absence of identifiers.
- `tests/demo-pack.test.mjs` — the demo stays free, valid and independent of the
  expedition.
