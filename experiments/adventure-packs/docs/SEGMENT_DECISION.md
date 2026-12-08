# Segment decision: first paid pack

Linear: DIP-13. Written 2026-12-07. Companion to
[GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md).

## Decision

Recommend **entry-level IT support for career-changers** as the first paid-pack
wedge. The first paid pack is the existing `it-support-foundations` 0.4.1 at
**$19 one-time**, with $9 and $29 as pre-registered alternatives. The free
`it-support-demo` 1.0.1 is the preview.

Treat adult high-school equivalency as a **later distribution channel for career
exploration**, not as the first product. Do not build institutional tenancy for
this experiment; use workforce and community-college partners as recruitment
channels.

This is a planning decision, not a claim of product-market fit. The evidence is
asset fit, paid anchors and distribution hypotheses. The growth experiment
decides whether anyone pays.

## Candidate segments

- **S1 Entry-level IT support / A+ prep (career-changer).** Adults preparing for
  help desk, desktop support or an entry certification.
- **S2 Adult high-school equivalency.** Adults preparing for GED or HiSET.
- **S3 Career-transition learning (broad).** Adults changing fields across IT,
  healthcare administration, trades and logistics.

## Summary matrix

| Criterion | S1 IT support | S2 HS equivalency | S3 Career transition |
|---|---|---|---|
| Buyer urgency | **Strong.** Large occupation; entry-level roles exist. The outlook is flat or declining, so do not sell job growth. | **Strong.** The credential unlocks jobs and college. | **Moderate.** Varies by sub-field. |
| Distribution | **Moderate.** Workforce and community-college partners, libraries, IT forums. | **Strong.** Adult-ed programs, community colleges, workforce boards. | **Weak/Moderate.** Too broad to target without a sub-segment. |
| Willingness to pay | **Strong.** Paid anchors $30–$369; $19 is an impulse add-on. | **Weak/Moderate.** State-set test fees; prep is often free or low-cost. | **Moderate.** Google cert $49/month; bootcamps are a different purchase. |
| Educational credibility | **Moderate.** Original vendor-neutral practice; must not claim A+ certification. | **Weak.** The IT-support demo does not teach the tested subjects. | **Moderate.** Only the IT-support slice matches the asset. |
| Implementation effort | **Low.** Demo and expedition already shipped. | **High.** New curriculum, adult-ed alignment, privacy. | **High.** New content across fields. |
| Claims/regulatory risk | **Moderate.** Certification-adjacent; use "practice, not certification." | **High.** School and student data, FERPA, diploma claims. | **Moderate/High.** Job-outcome claims. |

**Verdict: S1.** It is the only segment where the existing asset, the paid
anchors and a plausible distribution channel line up. S2 is a channel, not the
product. S3 is too broad; S1 is its credible slice.

## Evidence

| Claim | Value | Confidence | Source |
|---|---|---|---|
| Computer support specialists, median pay | $62,890/year ($30.24/hour), 2025 | **Reported** (BLS search-index excerpt; direct fetch returned HTTP 403) | BLS OOH |
| Computer support specialists, outlook | About −3.5% projected 2025–2035 | **Reported** (secondary analysis of BLS projections) | FutureHistory |
| Google IT Support Certificate | $49/month after a 7-day trial; 3–6 months; 287,000+ open jobs; $70,000+ median for 0–5 years (Lightcast 2025) | **Observed** on Google's page; the jobs and salary claims are **vendor-reported** | grow.google |
| GED fees | State-set; 2026 comparison median about $144 for four subjects, range $0–$200; most common $36/subject; Wisconsin $41/subject from 2026-07-01 | **Reported** (comparison); **Observed** (Wisconsin official page) | GED price page, Wisconsin page, comparison |
| HiSET fees | Median about $130 for five subtests across 21 states | **Reported** (secondary) | Learning for Adults |
| Paid IT-learning anchors | CertMaster Learn $259–$369; Professor Messer $30–$119; Pluralsight $21–$55/month; Coursera Plus $59/month | **Observed/Reported** as recorded in GROWTH_EXPERIMENTS.md on 2026-12-07 | GROWTH_EXPERIMENTS.md |
| Existing asset | `it-support-demo` 1.0.1 (10 minutes, two quests); `it-support-foundations` 0.4.1 (55 minutes, eight quests) | **Observed** in the repo | `src/demo-pack.ts`, `src/expedition-pack.ts` |
| Unit economics at $19 | Contribution $11.74 per sale; 290 sales to recover $3,400 | **Hypothesis/planning** (assumptions, not observed costs) | GROWTH_EXPERIMENTS.md |

## Why S1

- **Asset fit.** The demo and expedition are already IT support. No new content
  is needed to run the first paid-pack test.
- **Buyer.** The career-changer has a near-term task (get an entry-level IT role)
  and a reason to practice before an interview or certification exam.
- **Price.** The $19 pack sits below the independent-creator bundle ($30–$119)
  and far below CertMaster ($259–$369). It is an impulse add-on, not a
  subscription substitute.
- **Distribution.** Workforce and community-college programs already serve this
  buyer. The growth experiment can recruit through two contacts and a personal
  network without paid ads.
- **Credibility.** The product can be honest: original practice, not
  certification, no vendor affiliation. The risk is claiming A+ alignment or job
  outcomes; do not.

## Why not S2 or S3

**S2 (HS equivalency).** The product does not teach GED or HiSET math, reading,
science or social studies. A ten-minute IT-support demo could be a
career-exploration reward inside an adult-ed program, but that is a different
product and a different buyer. GED and HiSET fees are state-set, and prep is
often free or low-cost; the buyer is price-sensitive. Institutional data rules
(FERPA, student records) add cost. Use adult-ed partners later as a distribution
channel for career exploration, not as the first paid pack.

**S3 (career transition).** Too broad. The IT-support slice is S1; healthcare
administration, trades and logistics would need new content and a different
buyer. Do not build a general "career transition" product before one wedge
works.

**Content and licensing.** The demo and expedition are original; the first test
has no third-party licensing cost. Authoring time and independent review are
planning assumptions in [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md), not
observed invoices.

## Model comparison

| Model | Evidence | Economics | Verdict |
|---|---|---|---|
| B2C one-time pack | Paid anchors $30–$369; $19 is an impulse add-on; the existing pack is 55 minutes | $11.74 contribution per sale; 290 sales to recover $3,400 | **First test.** Lowest friction, no procurement, matches the asset. |
| Subscription | $9/month hypothesis; no retention evidence | $5.85 contribution per subscriber-month; 581 subscriber-months to recover $3,400; about 194 subscribers at a 3-month median life | **Later.** H6 must show ≥ 3 months and ≤ 10%/month churn. |
| Institutional pilot | Workforce and community-college partners; higher contract value; FERPA and student-data work | Procurement and tenancy cost are not priced; DIP-25 is parked | **Channel, not product.** Use partners for recruitment; do not build tenancy before a committed cohort. |

## First paid pack

- **Preview:** `it-support-demo` 1.0.1, free, 10 minutes, two quests.
- **Paid pack:** `it-support-foundations` 0.4.1, 55 minutes, five regions, eight
  quests, 26 questions.
- **Price:** $19 one-time. Pre-registered alternatives: $9 and $29. Do not
  randomize prices across simultaneous users.
- **Claim:** "Practice the first shift. Not a certification. No vendor
  affiliation." Do not claim A+ alignment, job outcomes, school credit or
  endorsement.
- **Channel cohorts:** `exp1-network` and `exp1-workforce` (separate `AP_COHORT`
  tags). Compare demo completion and paid intent by channel. No individual
  tracking; aggregate counts only.
- **Risk:** 55 minutes may be thin for $19. If refunds or support are high,
  expand the pack or reprice before scaling. The demo must carry the value; the
  paid pack is the next step, not a certification course.

## Validation hypotheses

Use the growth experiment's pre-registered hypotheses as the primary readout:

| ID | Hypothesis | Readout | Threshold |
|---|---|---|---|
| H1 | Demo completion | Demo completions among demo enrollees, within 7 days | ≥ 40% |
| H2 | Paid intent | Paid-pack enrollment or order among demo completers, within 14 days | ≥ 25% |
| H3 | Price | Purchase among demo completers at $19 | ≥ 8% ($9 ≥ 12%; $29 ≥ 5%; $49 ≥ 2%) |
| H5 | Segment | Demo completion by self-reported audience | ≥ 15-point gap; the higher segment becomes the beachhead |
| H6 | Subscription | Median paid lifetime and monthly churn | ≥ 3 months; ≤ 10%/month |

Add one distribution hypothesis, secondary to H1–H3:

| ID | Hypothesis | Readout | Threshold |
|---|---|---|---|
| D1 | Partner channel | Demo completion in `exp1-workforce` vs `exp1-network` | Within 10 points; if it holds, the partner channel can scale without paid ads |

D1 is a small-sample signal, not a verdict. The first study is 20–30
participants; one participant is 3–5 points.

## Stop/go

Use the pre-registered thresholds in
[GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md). Segment-specific additions:

- **Stop or reopen the segment** if the only finishers are already IT-adjacent.
  The beachhead is not "adult beginners."
- **Do not build a GED/HiSET product** if HS-equivalency learners complete at
  least 15 points higher. Test a career-exploration bridge with adult-ed
  partners instead; the demo is not a GED prep course.
- **Defer the institutional channel** if a partner requires student records,
  grades or tenancy. Keep the B2C pack and aggregate cohort reporting.
- **Stop the paid pack** if purchase is below 3% at $19 after 150 completers and
  intent is below 15%. Do not lower the price without intent evidence.
- **Stop or reprice** if refunds exceed 10% or support exceeds 20 minutes per
  purchase.
- **Stop** on any pressure to fabricate testimonials, buyer quotes, completion
  claims or certification outcomes.

## What would falsify this decision

- High demo completion but near-zero paid intent: the demo is a pleasant dead
  end; the paid pack needs a different bridge, not a lower price.
- Low purchase at $19 but high purchase at $9: the price is the barrier; test $9.
- Only IT-adjacent learners finish: the beachhead is not adult beginners; reopen
  DIP-13.
- Partners cannot recruit without student data: the institutional channel is not
  viable in this experiment.
- High refunds or support at $19: the pack is too thin or the promise is wrong;
  expand or reprice.

## What this does not claim

- No product-market fit, no verified demand for this specific pack, no
  institutional customer agreement.
- The BLS page blocked automated retrieval; its median and outlook figures are
  reported from a search-index excerpt and should be re-checked before external
  use.
- GED and HiSET fees are state-specific; the medians are secondary summaries.
- Google's job and salary figures are vendor-reported, not independent evidence.
- The $19 price is a hypothesis; the pricing experiment decides it.
- The unit-economics figures are planning assumptions, not observed costs.

## Sources

Accessed 2026-12-07 unless noted.

- U.S. Bureau of Labor Statistics, Computer Support Specialists:
  <https://www.bls.gov/ooh/computer-and-information-technology/computer-support-specialists.htm>
  (direct fetch returned HTTP 403; figures are from the search-index excerpt and
  are labeled Reported).
- FutureHistory, computer user support specialists timeline:
  <https://futurehistory.earth/timeline/15-1232> (secondary analysis of BLS
  2025–2035 projections).
- Google, IT Support Certificate: <https://grow.google/certificates/it-support/>.
- GED, Price & State Rules: <https://www.ged.com/about-test/price-and-rules.html>.
- GED Wisconsin: <https://www.ged.com/policies/wisconsin.html>.
- GED cost comparison: <https://gedcostbystate.com/en/ged-test-cost/> (secondary).
- Learning for Adults, GED and HiSET cost comparison:
  <https://learningforadults.com/ged-cost-by-state/> (secondary).
- [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md) (internal): competitor pricing,
  unit economics, H1–H6 and stop/go. The full vendor source table is there.
