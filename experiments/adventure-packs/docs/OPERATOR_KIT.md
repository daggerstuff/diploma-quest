# Experiment 1 operator kit: demo activation

Linear: DIP-23. Companion to [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md).

This is the human operator's runbook for the first, no-launch experiment: do
adults who start the ten-minute free demo finish it? Nothing here sends outreach,
launches the product, charges anyone or collects a student record. The app is a
local prototype on `127.0.0.1`; the operator recruits, runs the sessions and reads
the aggregate funnel.

## The one number this study decides

**H1: at least 40% of demo enrollees finish both demo quests within 7 days of
starting.** The readout is the `it-support-demo@1.0.1` row of `pnpm funnel`:
`finished` divided by `enrolled`, with `AP_FUNNEL_COMPLETION_DAYS=7`. The session
notes explain *where* people stopped; they do not replace the count.

Completion here is practice completion. It is not a certification, a grade, an
exam result or a claim of job readiness.

## Before the first session (about 20 minutes)

```sh
cd experiments/adventure-packs
pnpm install --frozen-lockfile

export COHORT=exp1-2026-12          # lowercase letters, digits, hyphens; 2-64 chars
export AP_DATA_DIR="$PWD/data/$COHORT"
pnpm seed                           # builds and publishes the demo + expedition here

AP_ALLOW_REGISTRATION=1 AP_COHORT="$COHORT" pnpm start
```

Open <http://127.0.0.1:4317/>. The server prints its listener; keep it on
loopback and stop it between sessions. `pnpm seed` builds; `pnpm start` does not,
so run `pnpm build` after a source edit.

Why the dedicated directory: `data/$COHORT` keeps the study separate from any
other prototype database, including your own smoke tests. `AP_COHORT` tags every
learner who registers while that server process runs. The tag lives in the
separate `user_cohorts` table, contains only the experiment code, and is deleted
with the account. `pnpm funnel` filters on it with `AP_FUNNEL_COHORT`; without
the filter the report covers every learner in the time window.

Record the study window:

- First session start (UTC): `date -u +%FT%TZ`.
- Last session end (UTC): the same command at the end.
- The funnel uses **account creation** time. `AP_FUNNEL_SINCE` is inclusive and
  `AP_FUNNEL_UNTIL` is exclusive, so use the first session start and the next
  midnight UTC after the last account is created. If a session crosses midnight,
  the window still covers it.

Pre-flight:

- [ ] `pnpm seed` printed both packs (`it-support-demo` 1.0.1 and the expedition).
- [ ] The server process has `AP_ALLOW_REGISTRATION=1` and `AP_COHORT="$COHORT"`.
- [ ] `/` shows **Try the free first shift** and the demo card.
- [ ] `/signin` shows **Start a journal** (registration is open).
- [ ] The consent note below is readable or printed.
- [ ] The session log template below is open.
- [ ] A timer and a quiet room.
- [ ] No paid ads, public launch, vendor outreach or real student records.

After the first registration, run `AP_FUNNEL_COHORT="$COHORT" pnpm funnel` with
no window filters yet. If `Accounts created` is 0, the server was started without
`AP_COHORT`: stop, restart with the tag, and do not count that session. Do not
fix it by editing the database; start clean.

Smoke test in a **separate** directory:

```sh
AP_DATA_DIR="$PWD/data/operator-smoke" pnpm seed
AP_ALLOW_REGISTRATION=1 AP_DATA_DIR="$PWD/data/operator-smoke" pnpm start
```

Never create the smoke account in `data/$COHORT`. It would be counted.

## Consent note (read aloud, then give a copy)

> I'm testing a short, free IT-support practice adventure. It takes about 10–15
> minutes. I'll ask you to think aloud while you use it, and I'll take notes on
> where it is clear or confusing. I will not record audio or video, and I will
> not ask for your name or collect school records or student information.
>
> The practice site stores the email you enter, a password hash, a session
> cookie, your answers and your practice progress. If you join through this
> study, it also stores an experiment code (a label like `exp1-2026-12`), never
> your name or a school record. I will report only aggregate counts, for example
> how many people finished, and paraphrased notes.
>
> You can stop at any time, skip any question, and ask me to delete the account
> and its data. This is independent practice, not a certification, grade or job
> offer, and it is not affiliated with or endorsed by any certification vendor.
> You must be 18 or older. Do you have any questions before we start?

If they ask:

- **Is this a course?** No. It is a ten-minute practice demo with two short
  quests and explanations.
- **Will this certify me or get me a job?** No claim is made. It is practice.
- **Who sees my answers?** The local operator. Reports contain aggregate counts
  and paraphrased notes, not a named record.
- **Do I have to pay?** No. No card and no payment provider are involved.
- **Can I stop?** Yes, at any point. Ask for account deletion if you want the
  stored data removed.

## Session script (15 minutes)

| Time | What the operator does |
| --- | --- |
| 0:00–0:02 | Welcome, read the consent note, confirm 18+, start the timer. |
| 0:02–0:04 | Give the starting URL and ask them to begin the free first shift. They create the account and choose their own password. |
| 0:04–0:14 | Let them use the demo and think aloud. Take notes. Do not teach or rescue. |
| 0:14–0:15 | Debrief: where they wanted to stop, what was clear, what was confusing, whether they would have continued. Stop the timer and record the end time (UTC). |

Think-aloud prompts:

- "What are you looking at?"
- "What do you expect to happen?"
- "What would you do next?"
- "Say what you're thinking; there is no wrong answer."

If they ask for help, ask "What would you try next?" and nothing more. If they
are stuck for more than about 60 seconds, note the screen and ask: "Would you
like to keep going, or stop here?" A stop is data; do not rescue it.

Do not:

- create the account or type the password for them;
- tell them which link to click after the starting URL;
- explain a question or confirm whether an answer is right;
- record audio or video, take screenshots with personal data, or write names,
  emails or school names in the notes;
- use a real student record or a real school roster.

A verbal "I would pay" is **not** paid intent. H2 counts an enrollment in the
paid pack or an order; do not count a polite yes.

## What to record

Use participant codes (`P01`, `P02`, ...), never names. If you keep a
code-to-contact mapping for follow-up, keep it outside this file and outside the
repository, and delete it after the study.

Session table:

| Code | Date (UTC) | Segment (optional) | Device/browser | Consent + 18+ | Account created | Demo started | Finished within 7 days? | Last quest/screen | Stop reason | Minutes | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- |
| P01 |  |  |  | yes | yes | yes |  |  |  |  |  |

Leave **Finished within 7 days?** blank until you run the funnel. The server is
authoritative; do not fill it from memory.

Per-session block:

```text
### P01
- Date/time (UTC):
- Segment (self-reported, optional): career-changer / HS-equivalency / other / prefer not to say
- Device + browser:
- Consent read and 18+ confirmed: yes
- Account created by participant: yes / no
- Server readout after the session: enrolled? finished within 7 days? (from pnpm funnel)
- Last quest or screen:
- Where they stopped, in their words:
- What they expected vs what happened:
- Confusion points (paraphrase):
- Technical issues:
- Would they have continued? (their words):
- Asked for deletion? yes / no (if yes, confirm it was done)
- Operator notes:
```

No names, emails, passwords, school names or student records in this file.

## The server readout

```sh
AP_DATA_DIR="$AP_DATA_DIR" AP_FUNNEL_COHORT="$COHORT" \
AP_FUNNEL_SINCE="<first-session-UTC>" AP_FUNNEL_UNTIL="<next-midnight-UTC>" \
AP_FUNNEL_COMPLETION_DAYS=7 pnpm funnel
```

Read the demo row:

```text
By adventure                 Enrolled   Answered   Finished   Finish %
it-support-demo@1.0.1             50         46         45      90.0%
```

`Finish %` is H1. `finished` counts a learner whose last attempt is within 7 days
of **starting that adventure**; in a session, starting the demo and creating the
account happen together. A participant who returns on day 8 is not counted for
H1; the same command without `AP_FUNNEL_COMPLETION_DAYS` shows lifetime
completion for context only.

Use `AP_FUNNEL_JSON=1` if you need to copy the numbers into a report. The JSON
contains aggregate counts and no account identifiers.

## Reading the result

Let `n` = demo `Enrolled` and `k` = demo `Finished` within 7 days.

- With 20–30 participants this is a **signal**, not the pre-registered
  100-enrollee verdict. Report `k/n` and the raw count. One participant is
  3–5 percentage points; do not treat a two-person difference as real.
- Pre-registered bands, applied at 100+ demo enrollees:
  - `k/n ≥ 40%` — H1 passes. Proceed to the pricing work (Experiment 2), which
    still needs a payment provider and explicit approval.
  - `20–40%` — iterate: fix the two quests and rerun with a new cohort.
  - `< 20%` — stop: treat it as a product problem, not a marketing problem.
- For the 20–30 participant study, use the same bands as directional guidance
  and say plainly that the final stop/go needs 100 enrollees.

H1 passing is not the full go-to-paid-pilot decision. That also requires at
least 150 demo completers, paid intent and a purchase test; see the stop/go
section in [GROWTH_EXPERIMENTS.md](GROWTH_EXPERIMENTS.md).

Also report, from the notes:

- where people stopped (last quest/screen);
- the most common confusion and the most common "what I expected";
- technical issues and account problems;
- how many asked for deletion;
- anything that suggests the only finishers are already IT-adjacent.

## Data handling and retention

- The SQLite database holds emails, password hashes, sessions, answers and the
  experiment code. Keep it on the operator's machine, never commit or upload it.
  The app creates it with owner-only permissions.
- Session notes use codes only. Paraphrase quotes; do not publish a quote that
  could identify a person.
- Keep the aggregate funnel output and the de-identified notes. Delete
  `data/$COHORT` after analysis, or within 30 days. If a participant asks for
  deletion earlier, guide them to **Account → Delete my account**; they type
  their own password and `DELETE`. Re-run the funnel and note the removal; the
  cohort count dropping is correct.
- Do not put real student records, school names, grades or staff names in the
  database or the notes.

## Recruitment messages (copy; do not auto-send)

Personal network:

> Hi — I'm testing a free 10-minute IT-support practice adventure and looking for
> adults to try it while thinking aloud. No cost, no sales pitch, no student
> records. Would you be open to a 15-minute session this week? You can stop any
> time.

Workforce or community-college contact:

> Would an instructor be willing to let a small group try an optional 10-minute
> practice demo? I'm collecting only anonymous notes and aggregate completion
> counts — no student records, grades or names.

No claims of certification, job outcomes, school affiliation or endorsement.
Recruitment target: 20–30 adults. If Experiment 4 also runs, recruit at least 10
per candidate segment and keep the segments in separate cohorts so the funnel
can compare them.

## Synthetic baseline (already run)

```sh
cd experiments/adventure-packs
pnpm build
node --test tests/funnel.synthetic.test.mjs
```

The test builds three 100-account cohorts with different patterns (90%, 30% and
16% completion within 7 days), asserts the demo row and the pass/iterate/stop
bands, and checks that a day-8 completion is excluded from the 7-day number. It
also asserts that no emails or account UUIDs appear in the report. It uses a
disposable database and never touches the study data.

The companion `tests/funnel.integration.test.mjs` proves the registration tag,
the cohort filter, the 7-day cutoff, account-deletion cascade and the CLI's
refusal of invalid windows, cohorts and day counts.

## Ready-to-recruit checklist

- [ ] Cohort code chosen and recorded: `________________`
- [ ] Dedicated `AP_DATA_DIR` seeded; both packs published.
- [ ] Server starts with `AP_ALLOW_REGISTRATION=1 AP_COHORT="$COHORT"`.
- [ ] First registration appears in the cohort-filtered funnel.
- [ ] Consent note printed or readable.
- [ ] Session log template ready; codes only.
- [ ] Study window start recorded in UTC.
- [ ] Participants booked; no paid ads, public launch or vendor outreach.
- [ ] Operator knows how to run the funnel and where the demo row is.
- [ ] Synthetic baseline test is green.

## What this kit does not do

- It does not recruit, send messages or schedule sessions; the operator does.
- It does not run a payment, create an order or claim a buyer.
- It does not turn practice completion into certification or job readiness.
- It does not replace the 100-enrollee pre-registered verdict.
- It does not authorize a public deployment or a paid pilot.
