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
| Organization | The billing and policy boundary: one institution, one data-processing agreement | `orgs(id, name, created, status, term_end, seat_cap)` - the term and cap the licensing shapes below price |
| Membership | A person belongs to an org with a role | `org_members(org_id, user_id, role)` where role is `owner`, `instructor`, `learner` |
| Cohort | A class or intake inside an org | `cohorts(id, org_id, name, term)` |
| Cohort membership | Which learners are in it, and who reviews them | `cohort_members(cohort_id, player_id)` plus `cohort_instructors(cohort_id, user_id)` - without the instructor link there is no review boundary to enforce |
| Ownership on learner rows | Isolation comes from the player belonging to exactly one org | `players.org_id`, and a scope applied in the data layer |

The migration is additive: add those tables and a nullable `players.org_id`. A null
`org_id` keeps the current single-player deployment working unchanged, which is also
the rollback story (`PILOT_READINESS` notes the schema is additive and guarded).

**Every learner table is not keyed the same way.** Most carry `player_id`, but
`notifications`, `notification_prefs`, `onboarding`, `birthday_events`,
`study_quizzes`, `study_questions`, `study_checkins` and the three MFA tables carry
`user_id`. The ownership plan therefore has two joins - `player_id` through
`players.org_id`, and `user_id` through `users.id = players.user_id` - and a tenancy
test has to cover both, or a notification list or an onboarding flag escapes the
scope.

**Guarding reads is not isolation.** Evidence review, membership removal, account
deletion, export, consent changes and every economy write are authorization-sensitive
too. Enforce the scope in the data layer - one `scopeFor(user)` that yields the org or
player predicate every query must carry - rather than at each call site, and add the
test that a second org's instructor gets 403/404 on every route, read and write alike.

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
| Pilot agreement | 10–25 learners for one term, paid or free | the full tenancy change - registration gate, ownership columns, scoped reads and writes, cohorts and instructor links - with billing still manual |

None of these requires a payment integration to prototype: an org with a term
date and a seat cap is enough for a pilot, and billing stays manual.

## Questions a partner must answer first

1. Who is the data controller — the institution or the learner — and whose DPA
   covers the students?
2. Does the institution require SSO (SAML/OIDC), and which directory?
3. Does the instructor need grade export in a specific format (LMS, SIS)?
4. What is the retention requirement after a term ends?
5. Who may delete a student's record, and what does the institution expect to keep?

## Permission matrix (proposed)

The acceptance asks for a permission matrix before implementation. **None of the
instructor or owner cells exist in the code today** - they describe the permissions a
tenancy change would have to add, so the review is about the shape rather than about an
implementation. The rows marked *today* are the current master/player split.

| Action | Learner | Instructor | Owner | Platform operator |
|---|---|---|---|---|
| Read own progress, drafts, notes, evidence (today) | yes | — | — | no |
| Read another learner's progress in the same cohort | no | yes, read-only | yes | no |
| Accept / reject evidence (today: the Game Master) | no | yes | yes | no |
| Award a milestone / mark a reward delivered (today: the Game Master) | no | yes, inside the funded reserve | yes | no |
| Fund a week (today: the Game Master) | no | no | yes | no |
| Create or remove a cohort, add a learner to one | no | no | yes | no |
| Export own data / delete own account (today) | yes | yes | yes | no |
| Export or delete a learner's data on their behalf | no | no (request it from the learner) | no (same) | **not available today**: no operator command exports or deletes a learner's data; deletion is the learner's own route |
| Read the operations panel / funnel (today) | no | no | no | yes (master-only routes) |
| Change the deployment (today) | no | no | no | yes, through the gated deploy |

Two rows are deliberately narrow: nobody but the learner deletes their own record, and
the platform operator touches learner data only through the audited operator path. A
tenancy change that widens either row needs its own decision.

## ADR: tenancy is deferred until a partner exists

**Context.** The single-player schema is the cheapest thing that works for one learner
and the most expensive thing to widen under pressure. `SEGMENT_DECISION.md` puts the
first paid pack ahead of institutions, and no partner has answered the five questions
above.

**Decision.** Do not add `org_id` or memberships now. When a partner signs a pilot
agreement, add the additive tables from the sketch, enforce the scope in the data
layer, and ship the cross-tenant test with the first change - a second org's instructor
must get 403/404 on every route, read and write.

**Consequences.** Every future learner table has to carry `player_id` or `user_id` so
the scope can reach it (the current tables do). The single-player tests become tenancy
tests with a second org. Three single-player resolutions change shape together: the
registration gate ("one player ever" becomes "one player per seat"), `getPlayer()`
resolving `ORDER BY rowid LIMIT 1` for the Game Master (it has to resolve a player of
*this* org), and the master-only review routes (they become instructor routes scoped to
a cohort).

## Recommendation

Do not build tenancy yet. Build it when a partner answers the five questions and
signs a pilot agreement; the schema sketch above is the starting point, and the
single-player tests (`tests/rate-limit.test.mjs`, `tests/deletion.test.mjs`)
become the tenancy tests with a second org added.
