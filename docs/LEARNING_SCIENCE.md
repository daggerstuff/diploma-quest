# Learning science: what this app schedules, and why

Linear: DIP-20. Written 2026-12-01 against `master`.

This document does three things: it states what the evidence supports, it records exactly
what Diploma Quest implements today (with the code that implements it), and it lists the
hypotheses and stop/go criteria for anything further. It deliberately does not claim that
the app improves grades — nobody has measured that here.

## What the evidence supports

- **Retrieval practice.** Being tested on material improves later retention more than
  re-reading it, even without feedback: Roediger & Karpicke, *Test-Enhanced Learning*
  (Psychological Science, 2006), <https://journals.sagepub.com/doi/10.1111/j.1467-9280.2006.01693.x>,
  and the review in *The Power of Testing Memory* (Perspectives on Psychological Science,
  2006), <https://doi.org/10.1111/j.1745-6916.2006.00012.x>.
- **Spacing.** Spreading practice over time beats massing it; the effect holds across
  ages and materials: Carpenter, Pan & Butler, *The science of effective learning with
  spacing and retrieval practice* (Nature Reviews Psychology, 2022),
  <https://www.nature.com/articles/s44159-022-00089-1>; Karpicke, *Retrieval-Based
  Learning: A Decade of Progress* (2017),
  <https://learninglab.psych.purdue.edu/downloads/2017/2017_Karpicke_Retrieval_Based_Learning_Review.pdf>.
- **Feedback.** Feedback is among the strongest influences on achievement, but only when it
  answers "where am I going, how am I going, where to next": Hattie & Timperley, *The Power
  of Feedback* (Review of Educational Research, 2007),
  <https://journals.sagepub.com/doi/10.3102/003465430298487>.
- **Desirable difficulty.** Effortful retrieval and spacing help long-term retention while
  feeling harder in the moment; a design that optimises for the feeling of fluency will
  optimise against retention.

## What the app implements today

| Rule | Value | Where |
| --- | --- | --- |
| First practice on a module | +XP, counts as `practiced` | `server.mjs` `/api/practice` |
| Review unlock | 7 days after the last practice on that module | `REVIEW_AFTER_DAYS` in `server.mjs` |
| Reviews per day | 3 | `REVIEW_DAILY_CAP` |
| Review reward | 15 XP (less than the first pass) | `/api/practice` review branch |
| Mastery | a quiz scored 3/3 on that module | `moduleStates()` from `study_quizzes` |
| Review queue | every non-mastered module ≥7 days stale, stalest first | `reviewQueue()` |
| Daily quest | one deterministic objective per New York day, with a stated reason | `dailyQuestFor()` |
| Quiz | 3 multiple-choice questions per module, scored server-side, once per module per day | `/api/study/quiz*` |

Mastery is **derived, never stored twice**: the first practice row, any review row and a
scored quiz are the only facts, and the three buckets (`practiced`, `reviewed`, `mastered`)
are computed from them. That means the numbers cannot disagree with the history.

## Where this is weaker than the evidence

Stated plainly so the next change starts from the truth:

1. **One fixed interval.** 7 days for every module regardless of how well it went. The
   evidence supports expanding intervals (and shorter first gaps for hard items). A
   per-module interval derived from quiz score and review count is the obvious next step.
2. **Review is voluntary.** The queue is shown and recommended; nothing forces it. A learner
   who never opens the Quest Board never reviews.
3. **Feedback is thin.** A quiz explains each answer, and Ellie explains a module on
   request, but a wrong practice answer does not produce the "where to next" step that
   Hattie & Timperley describe as the part that moves achievement.
4. **Mastery is a single 3/3 quiz.** One perfect quiz on one day is a weak mastery signal;
   it is deliberately conservative (it only stops the review nag) rather than authoritative.
5. **No measurement of retention.** `moduleSummary` counts states, not outcomes: nothing
   here records whether a learner remembered a module a month later.

## Metrics

`/api/bootstrap` carries `moduleSummary {practiced, reviewed, mastered, total}` and
`reviewQueue[]`. They separate three different things on purpose:

- **attempts** — practice rows (`activity.kind='module'`, first pass vs `#review:`),
- **mastery** — 3/3 quizzes (`study_quizzes.score`),
- **review outcomes** — review rows, which are the only evidence that spacing actually
  happened.

Engagement numbers (streaks, coins, spins) are deliberately kept out of this set: they
measure play, not learning, and mixing them would make the summary flattering and useless.

## Hypotheses and stop/go

| Hypothesis | Test | Stop/go |
| --- | --- | --- |
| A learner who reviews on schedule retains more than one who does not | compare 30-day re-quiz scores for modules reviewed ≥2 times vs once | if there is no difference in 30 days of data, drop the review reward and stop nagging |
| Expanding intervals beat a fixed 7 days | A/B the interval rule for one term | keep the expanding rule only if review completion and 30-day retention both improve |
| Quiz feedback with a "next step" raises mastery | add the next-step line to a wrong answer, compare 3/3 rates | keep only if it moves the rate without lengthening sessions |

None of these has been run. There is one learner, so any result here is a case study, not a
study.

## Non-goals

- **No AI adaptation.** The scheduler is deterministic and explainable; an adaptive model
  would need the metrics above to exist first.
- **No claim that app practice is credit.** Mastery here never becomes a grade or a credit;
  that still requires the Game Master reviewing real school evidence
  (`docs/PILOT_READINESS.md`).
