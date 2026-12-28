# Economy model

`node scripts/economy-model.mjs` prices the game's pacing and unit economics
from the live constants — it imports what `server/economy.mjs` exports and
reads route-level literals in `server.mjs`/`study.mjs` through anchored source
patterns that fail loudly if they move. `--self-check` runs in CI
(`backend.yml`); `--neurons N` supplies a measured Workers-AI neurons-per-request
figure for the tutor cost line.

This page states the model's assumptions once; the numbers below are generated
output (2026-12-28, graduation countdown 139 days / 19.9 weeks).

## Assumptions (the model's weak points, on purpose)

- Time per activity is an estimate, not measured: module practice 20 min,
  module review 10 min, quiz 10 min (incl. generation), battle 5 min,
  daily battle 5 min. Focus time is the preset's own minutes.
- Streak, power and event bonuses are excluded from base rates; they are
  upside, not floor.
- "Typical week" coin scenarios are declared in the script; change them and
  rerun rather than trusting a stale table.
- AI tutor cost uses Cloudflare Workers AI neuron pricing ($0.011 per 1,000
  neurons, 10,000 neurons/day free — `docs/AI_TUTOR.md`). Neurons per request
  is unmeasured; the script defaults to a stated guess of 800.
- The streak table is a fixed-seed simulation (2,000 learners × 365 days), an
  input model — not a policy recommendation.

## Generated output

```
Curriculum: 28 courses / 170 modules / 24 credits
Graduation countdown: 139 days (19.9 weeks); XP_PER_LEVEL=300
Course time budget: 141.7 h of module work (50 min/module x 170)
Breakeven study load for on-time: 7.13 h/week

XP per activity (base rates; streak/power/event bonuses excluded):
  focus sprint                   20 XP   15 min     80 XP/h  coins=6
  focus classic                  30 XP   25 min     72 XP/h  coins=10
  focus deep                     55 XP   45 min     73 XP/h  coins=14
  module practice                40 XP   20 min    120 XP/h  coins=8
  module review                  15 XP   10 min     90 XP/h  coins=3
  module quiz (perfect)          25 XP   10 min    150 XP/h  coins=2
  module quiz (partial)          15 XP   10 min     90 XP/h  coins=1
  review battle (2/3)            25 XP    5 min    300 XP/h  coins=arcade 1-3
  daily battle (3/5)             32 XP    5 min    384 XP/h  coins=arcade 1-3
  daily quest                    20 XP    0 min       —  coins=0
  weekly vault (avg incl. mystery)  133.3 XP    0 min       —  coins=9
  course award                  250 XP    0 min       —  coins=0

Study-coin scenarios (cap 60/wk shared across earn kinds; mystery bonus outside cap):
  low (3 days/wk: sprint focus + module practice): 42 coins/wk
    weeks to afford: 10c=0.2wk  20c=0.5wk  40c=1wk  60c=1.4wk  200c=4.8wk
  typical (5 days/wk: classic + practice + quiz): 65 coins/wk
    weeks to afford: 10c=0.2wk  20c=0.3wk  40c=0.6wk  60c=0.9wk  200c=3.1wk
  high (7 days/wk: deep + practice + review + quiz + weekly-goal 20): 65 coins/wk
    weeks to afford: 10c=0.2wk  20c=0.3wk  40c=0.6wk  60c=0.9wk  200c=3.1wk
  reward prices 10/20/40/60/200 coins at 25c each = $2.5…$50

Weekly fund split (cents): {"totalCents":2500,"regularCents":1500,"milestoneCents":750,"mysteryCents":250}
  max study-coin liability at cap: 60 coins x 25c = 1500c vs regular split 1500c

Streak safety (simulation, 2000 learners x 365d, fixed seed):
  adherence  breaks/30d  repairs/30d  repair coins/30d  avg streak  avg shields
     60%          3.6         0.8               16       27.9         0.9
     70%          1.6         1.2               25      109.2         1.5
     80%          0.5         0.4                8      142.6         2.1
     90%          0.1           0                0      163.3         2.6
     95%            0           0                0      173.2         2.8

AI tutor unit cost (Workers AI neurons; STUDY_DAILY_CAP=20):
  assumed 800 neurons/request -> 16,000 neurons/day/learner
  gross $0.176/day, net of 10k free neurons $0.066/day, $0.462/funded week
  free tier covers ~0 learners at the cap
  note: coin spins return ~89.4% at 20 lines (scripts/check_slots_ev.mjs)
```

## What the numbers say

- The 60-coin weekly study-coin cap maps exactly onto the $15 regular slice of
  the $25 fund at 25¢/coin — the faucet ceiling and the budget agree by
  construction, which is the check worth keeping green.
- Module practice is the best XP/hour study activity (120 XP/h at the assumed
  20 min); battles pay more per hour but are capped at 3/day and depend on GM
  review sets existing.
- On-time graduation needs ~7.1 study hours/week of module work alone under the
  stated 50-min/module assumption; focus and quiz time is additional.
- The AI tutor is cheap per learner only because the daily cap is the ceiling:
  at the assumed 800 neurons/request a maxed-out learner costs ~$0.46/funded
  week, and the 10k-neuron free tier covers zero learners at the cap — light
  real-world use is what stays free. Measure neurons/request before trusting
  the dollar figure.
- Retention is measured separately by `node scripts/retention-report.mjs`
  (read-only; refuses to extrapolate on thin cohorts — see its header).
