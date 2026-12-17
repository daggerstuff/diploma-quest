# Growth experiments and unit economics (DIP-23)

Working document for the paid-product decision. It records hypotheses, the funnel the
server can already count, a cost worksheet and stop/go thresholds. **It contains no buyer
evidence**: nothing here is a measured demand signal, and no outreach, launch or spend has
been approved by writing it.

## What the server measures today

`GET /api/ops/funnel` (master-only, counts only) reports five activation steps from rows the
ledger already keeps — account created, walkthrough finished, first study action, first focus
block, first evidence upload — plus the accounts active in the last seven days. There is no
analytics vendor, no client-side event stream and no per-learner export of behaviour; the
counts come from `players`, `onboarding`, `activity` and `evidence`, so nothing new is
collected from a learner.

The web landing page is the only acquisition surface that exists. It links to the app and
the APK; it carries no tracking parameter and no pixel.

## Hypotheses

Each is written so it can fail.

| # | Hypothesis | Signal that would support it | Signal that would kill it |
|---|---|---|---|
| H1 | A learner who finishes one focus block in the first session comes back within 7 days more often than one who does not | `first_focus` cohort's 7-day return rate clearly above the `registered`-only cohort | No difference across at least 20 accounts, or return below 20% for both |
| H2 | A one-time pack ($9–$49) converts better than a ~$9/month subscription for a single-course learner | More completed checkouts per visitor at the same price point | Fewer completions, or refunds above 10% |
| H3 | The free first adventure (one world, no account) brings signups the current landing page does not | Non-zero signups attributable to the demo within four weeks | No measurable signups, or demo abandonment above 80% |

H1 needs a real cohort, which needs learners outside the current single account. Until then
the funnel is a baseline, not evidence.

## Unit economics worksheet

Only one figure is measured: the current production host is about **$152/month** at list
price (`n2-standard-4`, 100 GiB, `us-central1-a`), and it also runs the deploy and Android
emulator runners — a commercial pilot should not reuse it
(`PILOT_READINESS.md`, "Commercial deployment"). Everything else is a cell to fill with a
measured number before any price is committed:

| Line | Value | Status |
|---|---|---|
| Hosting per learner (separate `e2` VM, own volume) | — | quote before pricing |
| Backup storage (R2 + SFTP target) | — | measure from `backup_state.json` sizes |
| Model cost per question (Cloudflare Workers AI) | — | measure from the provider's usage page |
| Codemagic (iOS builds) | 250 free macOS minutes/month | measured limit, per account |
| Payment processing | ~2.9% + $0.30 per charge (typical) | confirm with the processor |
| Support time per learner per month | — | estimate from the runbook's steps |

Break-even for a $9/month subscription is `(hosting + model + support) / 9` learners per
month, before payment fees; for a $29 one-time pack it is `29 / (monthly cost per learner)`
months of retention. Neither can be computed until the three open cells are filled.

## Experiment design (not started)

1. **Instrument nothing new.** The funnel endpoint plus the existing landing page is enough
   for H1 and H3; a checkout provider would supply H2's completions.
2. **Recruit from the permitted channel only.** The pilot runbook already defines who may be
   invited; any outreach beyond that is a decision for the owner, drafted here and never sent
   automatically.
3. **One change at a time.** A demo, a price page and a referral ask in the same week makes
   none of them attributable.
4. **Privacy.** No third-party script on any surface; the privacy notice (`/privacy`) already
   promises no analytics beyond what the server records for the account.

## Stop/go thresholds

- **Go** to a paid pilot when H1 holds on at least 20 accounts, a price point clears its
  break-even cell above, and `PILOT_READINESS.md` shows no open blocker for outside learners.
- **Stop** a price experiment when refunds exceed 10% or support time per learner exceeds the
  measured margin.
- **Hold** when the funnel's first step grows but `first_focus` does not: that is an
  onboarding problem, not a pricing one, and the walkthrough is the thing to change.

## Open decisions for the owner

- Whether the free demo ships at all, and which world it exposes.
- The price point to test first (pack vs subscription).
- Which channel may be used to recruit the first cohort, given the pilot constraints.
