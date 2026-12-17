# Cohorts, roles and institutional licensing (DIP-25)

What an "organization" would mean for this codebase, what the schema would have
to become, and the questions a partner would have to answer before any of it is
built. No tenancy code exists today and none should be built until a partner
exists: `experiments/adventure-packs/docs/SEGMENT_DECISION.md` puts institutional
tenancy after the first paid pack, and `PILOT_READINESS.md` item 6 names the
single-player schema as the blocker.

## What exists today

- One `users` row per account, `role` is `master` or `player`, and registration
  refuses a second player (`SELECT 1 FROM players LIMIT 1`).
- Every learner table is keyed by `player_id`; the Game Master routes resolve
  `SELECT * FROM players ORDER BY rowid LIMIT 1`, i.e. "the player", not "a
  player of mine".
- The economy, evidence review and consent are server-owned and assume one
  learner under one Game Master.

## What "organization" would have to mean

| Concept | Why it is needed | Shape |
|---|---|---|
| Organization | The billing and policy boundary: one institution, one data-processing agreement | `orgs(id, name, created, status)` |
| Membership | A person belongs to an org with a role | `org_members(org_id, user_id, role)` where role is `owner`, `instructor`, `learner` |
| Cohort | A class or intake inside an org, so an instructor sees only their students | `cohorts(id, org_id, name, term)` and `cohort_members(cohort_id, player_id)` |
| Ownership on learner rows | Every existing `player_id`-keyed table stays as it is; isolation comes from the player belonging to exactly one org | `players.org_id` plus a guard on every read |

The migration is additive: add `orgs`, `org_members`, `cohorts`, `cohort_members`,
and a nullable `players.org_id`. A null `org_id` keeps the current single-player
deployment working unchanged, which is also the rollback story (`PILOT_READINESS`
notes the schema is additive and guarded).

## The invariants a tenancy change must not break

1. **Server owns the economy.** No client computes XP, coins or credits, and no
   org-level setting may change that.
2. **Evidence review stays human.** An instructor reviews evidence inside their
   own cohort; a learner never approves their own.
3. **One Game Master per learner.** A player has exactly one owning org and one
   reviewing instructor, or the review queue becomes ambiguous.
4. **Export and deletion stay self-service per learner**, and an org admin's
   removal of a member must not silently delete the learner's own export right.
5. **Deploy stays single-tenant in its data path.** One database per org would be
   a second deploy surface; a shared database with `org_id` guards is the smaller
   change and the one this sketch assumes.

## Licensing shapes worth pricing

| Shape | What the partner buys | What this code would need |
|---|---|---|
| Per-seat annual | N learner accounts, one instructor seat | membership + seat count + an expiry check |
| Site license | Unlimited learners inside one org for a year | org status and a term date, no per-seat metering |
| Pilot agreement | 10–25 learners for one term, paid or free | the cohort model alone; no billing integration |

None of these requires a payment integration to prototype: an org with a term
date and a seat cap is enough for a pilot, and billing stays manual.

## Questions a partner must answer first

1. Who is the data controller — the institution or the learner — and whose DPA
   covers the students?
2. Does the institution require SSO (SAML/OIDC), and which directory?
3. Does the instructor need grade export in a specific format (LMS, SIS)?
4. What is the retention requirement after a term ends?
5. Who may delete a student's record, and what does the institution expect to keep?

## Recommendation

Do not build tenancy yet. Build it when a partner answers the five questions and
signs a pilot agreement; the schema sketch above is the starting point, and the
single-player tests (`tests/rate-limit.test.mjs`, `tests/deletion.test.mjs`)
become the tenancy tests with a second org added.
