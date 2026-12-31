# Hyperplan Insight Bundle: Diploma Quest — gameplay & visual improvement plan

Adversarial team: skeptic, validator, researcher, architect, creative — 3 rounds, 2026-12-27.
Source artifacts (committed 2026-12-27 in 8744944): docs/AUDIT_GAMEPLAY_2026-12-27.md, docs/AUDIT_VISUAL_2026-12-27.md, docs/IMPROVEMENT_PLAN_2026-12-27.md; this bundle is the Phase 5 distillation that the committed plan (docs/IMPROVEMENT_PLAN_2026-12-27.md) was formalized from. The plan keeps a historical-input banner, and this bundle carries the D14 coverage table below, so every audit finding is traceable without any ignored `.omo` path.
Tree at commit f77c37b. Product: single-player study companion, 1:1 household (one learner + one Game Master); server-authoritative economy; web + Android + iOS.

## Original User Request

Run two audits on the repo. One for gameplay, one for the visual aesthetic and appeal. Look for issues able to fix, but more importantly, on how to improve either side. Compare against what large fan bases / user groups ARE looking for, as per updated and modern user studies. Then run those plans / ideas you come up against `hyperplan` skill (fix any model issues if they arise first).

## Hard Constraints (Survived Adversarial Review)

- **Wallet separation is absolute.** Study coins never buy arcade value; arcade coins never buy study value (docs/ARCADE-REFERENCES.md:18; plan guardrail #2). Creative's milestone-tied cosmetics died on this. — creative #4 attack; researcher/architect.
- **No near-miss exploitation, no autoplay, no variable-ratio lures** (docs/ARCADE-REFERENCES.md house position).
- **Selection test for any surviving item:** (a) fixes a failure the current player can see, (b) adds no new server contract or storage, (c) touches one renderer. Tier 0 mostly passes; most Tier 1 fails. — skeptic #1 (refined; the arbitrary "at most two" was withdrawn).
- **Existing tests pin exact payouts and boss math.** focus-session.test.mjs / evidence-flex.test.mjs pin a fresh player's payout (coins:10, xp:30) and exercise focus/start|complete|cancel, offline path, unknown-preset 400, daily cap; world-boss.test.mjs asserts damage ∈ [3,5] and bounty === min(40, room). Any change to payouts or boss damage must update those tests explicitly or not ship. — validator #3 (narrowed after concession), researcher #3.
- **Never store one-time payout state in the `onboarding` table.** Onboarding is row-presence (user_id, completed_at), deleted wholesale by the ops reset (server.mjs:479); a "one-time" bonus stored there re-arms after every ops reset. The idempotent one-time pattern is `milestone_claims` / claims (server.mjs:1266). — validator #4, architect #3.
- **Focus protocol is server-owned:** one focus_sessions row per player, server-owned ends_at, -30s completion grace (server.mjs:694-695); `payFocus` refuses a third rewarded session per day (economy.mjs:30-31). — architect #4, researcher.
- **Season policy is binary and Christmas-specific** (`christmasStatus` returns season:'christmas' inside a Dec 1–Jan 6 window, christmas.mjs:34-43; exposed as `christmas` in bootstrap, server.mjs:553). No non-christmas season value has ever been parsed by Android org.json or iOS Codable. — validator #5.
- **Design contract is enforced by tokens:** design/tokens.css:27-30 defines --font-display / --font-body / --font-pixel; style.css already uses var(--font*) ~160 times, but the active `dq-adventure` skin hardcodes Georgia in 28 rules (app.js:375 is the active shell). Skin/scene rules must reference var(--font-*) only; the lint enforces tokens, not just a string count. — architect #5 (defended), skeptic #2 (refined).
- **Evidence must be committed** (docs/AGENTS.md: committed evidence only): the three audit docs are untracked (`??`), screenshots exist only in /tmp/dq-shots/, docs/README.md has no entry. Screenshot-dependent items (V2/V4/V5/V7/V11) are unfalsifiable from the tree as delivered. — researcher #7 (defended), skeptic, validator, architect. (Resolved 2026-12-28: the three audit docs + 22 pre-fix screenshots were committed in 8744944 with the docs/README index; post-fix QA screenshots in 229a1f9.)
- **The user's stated comparison requires community/fan-base evidence.** The audits cite 15+ peer-reviewed DOIs (4/4 sampled resolve via Crossref) and zero fan-base sources (app-store review mining, subreddit surveys, Steam/Duolingo community research). — researcher #6 (defended).
- **Model provenance must be stated:** actual lane models — skeptic deepseek-v4.1-flash-1017, validator qwen3.8-27b (fallback from gpt-oss-120b via glm-5.3), researcher deepseek-v4.1-flash-1017, architect deepseek-v4.1-flash-1017 (fallback from gpt-oss-120b via glm-5.3 / qwen3.8-27b), creative gemma-4-26b-a4b-it. Forward rule: if a lane's model changes mid-round, say so before its output is used as a verdict. — validator #2 (refined).
- **Repo conventions hold:** no git commit unless the user asks; no new external dependencies; no new PII; minor-appropriate data handling; the concealed easter-egg trigger stays out of onboarding and user-facing labels; personal voice (Tay, Ellie) preserved.

## Decisions (Converged Through Debate)

- **D1 — Cut line: Tier 0 + a very short verified Tier 1 set.** Tier 0 items that are mechanical/verifiable: typography fix (Georgia → Outfit via tokens + lint), role-aware scene CTA (app.js:336), hide Daily Battle when unavailable (app.js:705-707) + disabled coin-spin reason, arcade desktop 2-column layout + ember accent for World Boss, contrast/focus pass, grain opacity with 4× zoom measurement, seasonal label cap (2 accents/screen). — skeptic #1 refined, validator, researcher, architect.
- **D2 — Item 11 (first-quest bonus) is CUT.** `FOCUS_PRESETS.sprint` already ships a 15-minute sprint at 20 XP/6 coins/6 spins (economy.mjs:13-17); the cheapest fix is rewriting the intro line that tells the player to "record a completed 25-minute session" (intro.js:4) to point at the existing sprint. A 10-minute preset would be a new preset row + eligibility + payout branch + tests (focusPreset() throws 400 on unknown presets, economy.mjs:18-25); if ever built, it must use the claims-table idempotent pattern, never onboarding. — skeptic #2 refined, validator #4, architect #3, researcher #1.
- **D3 — Item 12 (interactive first run) is CUT.** Onboarding semantics collide (app.js:416 → server.mjs:684-687) and the single real account has already completed onboarding; creative's "transformative narrative" was conceded as unbuildable/out of scope. — validator #4, creative #3 conceded, architect.
- **D4 — Item 20 (focus sparkline) is CUT.** `focusGarden()` already renders focusPlots (grown/withered, preset, course, date) on the Chapter Map (app.js:942, called :988); the audit's "no prominent surface" premise was wrong. At most a one-line link from the Quest Board to the workspace; no chart. — skeptic #5 (partial concede), researcher #5 refined, validator, architect.
- **D5 — Tier 0 #5 (toast overflow) is RE-SCOPED, not re-proposed.** The stack already caps at 2 banners and auto-dismisses at 6.5 s (4.2 s once read) with a drawer badge (notifications.js:9-10,143-144). Persistence is real only for the prefers-reduced-motion cohort (timer deliberately disabled, notifications.js:144). Fix = banner geometry so the two banners never cover the lock card / scene CTA in that cohort. — researcher #2 refined, validator.
- **D6 — Item 16 (streak pill) is a one-word copy fix, not a feature.** Repair costs 20 study coins, not 30 (STREAK_REPAIR_COINS=20, economy.mjs:37, charged :107-108). Show the correct number, or drop the item. — researcher #3 defended, skeptic, validator, architect.
- **D7 — Item 13 (next step) = expose the existing server-side priority, do not build an engine.** `nextStudyTarget` (study.mjs:90-105) already ranks due reviews before the next untouched module and is consumed at study.mjs:146 and :213; it is simply absent from /api/bootstrap. Add one payload field + render one line on the Quest Board; no new client-derived ordering, no new rules. Fix the wording to "funded-session not started" (audit G5), not "unfunded session" — an unfunded week still pays XP and spins, only study coins are funding-gated (economy.mjs:27-36, 20-21). — skeptic #7 refined, researcher #4 refined, architect #2 refined.
- **D8 — Item 1 (results) is a server change on both surfaces, not client-only.** The quiz view already renders ✓/✗ + question + explanation (app.js:775) but never the options; the client holds s.answers and q.options but never receives correctIndex (study.mjs:84 strips it; quizScore returns only correct+explanation). battleStart strips correctIndex too (economy.mjs:327-328; battleAnswer returns only {correct, explanation}, :342). Fix: add correctIndex to the existing results array in both responses (no new endpoint) and render chosen-vs-correct in the existing results view. — researcher #1 refined, skeptic, validator, architect.
- **D9 — Item 14 (victory beats): ONE beat at the most frequent site first.** Build a single celebration for session-complete (the daily site) on web, prove it in play, then generalize to jackpot / world unseal / crest if warranted. No shared layer before one call site exists; no native parity until web proves it. Native parity shipped (`c67bb01`) after the web beat proved: Android and iOS show the same beat (Ellie celebrate pose, payout numbers, reduced-motion aware). The other named moments (jackpot / four of a kind, world unseal, crest claim) shipped in `4643634` on all three clients. — skeptic #4 refined, architect.
- **D10 — Item 15 (boss raid scene) is CUT or DEFERRED.** `bossStrike` deals uniform `3 + crypto.randomInt(3)` damage with no strike identity (economy.mjs:601-614) — "named strikes" is new server content, not a label; world-boss.test.mjs asserts damage ∈ [3,5] and bounty === min(40, room). If ever built, add labels without changing damage math and update the test explicitly. — validator #7 refined, researcher, skeptic, architect #7.
- **D11 — Item 21 (four seasonal skins + pomodoro) is CUT.** Four skins = a multi-valued season policy, four windows, and a non-christmas value Android org.json and iOS Codable have never parsed (christmas.mjs:34-43; bootstrap server.mjs:553); the pomodoro is dead anyway — a 25/5/25 cycle consumes the whole 2-rewarded-sessions/day budget (economy.mjs:30-31) and the receipt protocol is server-owned (server.mjs:694-695). — validator #5 refined, architect #4 refined, skeptic #3 refined, researcher.
- **D12 — Items 18/19/22 split.** 22 (arcade cosmetic sink) is CUT (new spend path, no evidence of need) - reversed on 2026-12-28 by owner request and shipped as an earn-only arcade-coin gear sink (`c67bb01`). 18 (master-editable reward names) and 19 (master cheer) are capacity decisions, not deletes: 18 needs new storage (the 5 rewards are a hardcoded constant, server.mjs:234); 19 needs a NEW master-facing notification kind + a new master-initiated endpoint (`notifyMaster` exists, server.mjs:408, but the plan named only notifyPlayer) + a DQ-11 entry in docs/NOTIFICATIONS.md (DQ-1..DQ-10 at lines 75-233) + Android MasterScreen and iOS master-view rendering. — skeptic #6 refined, validator #6 defended, architect.
- **D13 — G8 and V12 survive as cheap label/data changes; G9 is recorded as REJECT.** G8: sealed worlds show their course/first lesson (world names already exist in worlds.mjs). V12: album stamp pills get world names (album payload already carries names, app.js:959-960; stamps show only s.courseId visibly at :960). G9 (near-mastery retry) needs retry economics: REVIEW_DAILY_CAP=3, battle version-hash 409 on re-answer, quiz retry costs one Ellie generation turn (study.mjs:84) — record as reject, not rescope. — creative #1/#2 refined, researcher, validator, architect #6 refined.
- **D14 — Traceability: add a coverage table** (accept / defer / reject per audit finding: G1–G10, V1–V12, P1–P9) so silent drops cannot recur (G8/G9/V12 were silently missing from the input plan). — architect #6, skeptic.
- **D15 — Scope header + native-parity column.** Both audits are explicitly web-scoped (line 3 of each), so items 1-10 inherit web scope; the plan must still declare a one-line scope header and a native-parity column for the ~4 cross-client items (14, 21, and any notification/native-touching survivor). World-map parity (scripts/check_world_map.py) and check_docs_truth.py do not apply to this plan (worlds don't change; check_docs_truth.py validates only PILOT_READINESS/PILOT_RUNBOOK). — architect #1 refined, researcher.
- **D16 — Verification: name the gates that actually apply.** Five browser scripts assert on app.js DOM (arcade.browser.mjs, command-center.browser.mjs, christmas.browser.mjs, notifications-a11y.browser.mjs, workspace.browser.mjs); nothing in the input plan named a check for the next-step line, the celebration beat, or the boss scene. Each shipped item gets an explicit check (existing suite run + new assertion or documented manual check). — architect #7 refined, researcher, validator.
- **D17 — Research base: add fan-base/community sources** (app-store review mining, subreddit surveys, Steam/Duolingo community research) before Tier 1 is chosen, or state the gap explicitly in the plan. — researcher #6 defended.
- **D18 — Commit the evidence** (the three docs + screenshots, docs/README.md entry) so V-items are falsifiable — subject to the user's say-so (no commit without the user asking). — researcher #7 defended, skeptic, validator, architect.

## Coverage Table (D14) — audit finding to disposition

Disposition is **accept** (shipped, commit named), **defer** (kept for a later pass) or
**reject** (cut, decision named). Finding ids are the audits' own: G1-G10 and P1-P9 in
`AUDIT_GAMEPLAY_2026-12-27.md`, V1-V12 in `AUDIT_VISUAL_2026-12-27.md`. The visual audit's
P1-P6 are twins of rows here and inherit the same disposition (its P1 → P2, P2 → P7,
P3 → item 13, P4 → V1, P5 → V4, P6 → V11).

| Finding | Disposition | Where it landed |
| --- | --- | --- |
| G1 lost learning moment | accept | `892f02a`: `correctIndex` on the existing results arrays + chosen-vs-correct view |
| G2 unavailable renders as broken | accept | `892f02a`: Daily Battle hidden until available, coin-spin reason line |
| G3 master sees player CTA | accept | `892f02a`: role-aware scene CTA (same as V10) |
| G4 25 minutes of dead air | accept in part | the finish celebration shipped as the one session-complete beat (`892f02a`, Android + iOS parity `c67bb01`); the jackpot, world unseal and crest beats shipped in `4643634`; the ambient room and 25/5 pomodoro were cut with D11 |
| G5 no next best action | accept | `892f02a`: `nextStudyTarget` exposed in the payload + one line, "funded-session not started" |
| G6 fixed reward catalog | accept | `8602ffc`: master-editable reward names, price points server-fixed |
| G7 streak net invisible until needed | accept | `892f02a`: copy fix reading the server-provided 20-coin repair cost |
| G8 sealed-world door | accept | `892f02a`: sealed worlds show their course + first lesson |
| G9 all-or-nothing quiz mastery | reject | D13: retry needs new economics (`REVIEW_DAILY_CAP`, battle version-hash 409, a quiz generation turn) |
| G10 preset economics hidden | accept | `1ac010f`: each focus preset chip shows its XP, study coins and tickets |
| V1 Georgia typography | accept | `892f02a`: token fonts + `scripts/check_design_tokens.mjs` lint |
| V2 toasts cover primary UI | accept, re-scoped | D5: banner geometry for the reduced-motion cohort (`892f02a`); the 701-1199px band moves the scene below the stack (`c67bb01`); the stack was already capped and timed |
| V3 seasonal over-branding | accept | `892f02a`: two seasonal accents per screen |
| V4 grain reads as noise | accept | `892f02a` + `fa18c8c`: grain lowered and measured inside the 2-3/255 band |
| V5 scene CTA collision | accept | `892f02a`: CTA gets its own band above 700px |
| V6 arcade desktop layout | accept | `892f02a`: two columns above 1100px |
| V7 boss card looks like an error | accept | `892f02a`: ember accent instead of the red-orange border |
| V8 disabled coin spin | accept | `892f02a`: one-line reason under the disabled button |
| V9 Daily Battle empty state | accept | `892f02a`: hidden until available (same as G2) |
| V10 master sees player CTA | accept | `892f02a`: role-aware scene CTA (same as G3) |
| V11 low-contrast fine print | accept | `892f02a`: contrast pass over the glass layer |
| V12 bare album stamp pills | accept | `892f02a`: stamp pills carry the world short name |
| P1 10-minute first quest | reject | D2: the 15-minute sprint already pays a first win; intro copy fixed (`892f02a`) |
| P2 juice three moments | accept, reduced | D9: one session-complete beat on web (`892f02a`); Android + iOS parity shipped (`c67bb01`); jackpot, world unseal and crest beats shipped (`4643634`) |
| P3 boss as a raid scene | reject | D10: named strikes are new server content and would move pinned damage math |
| P4 interactive first run | reject | D3: onboarding semantics collide; the one real account has onboarded |
| P5 competence receipts | accept | results view shipped (`892f02a`); the "mastered this week" dashboard line shipped (`1ac010f`) |
| P6 arcade cosmetic sink | accept (owner-requested) | shipped `c67bb01`: earn-only arcade-coin gear sink (3 catalog items), no study-economy effect; D12 cut reversed on request |
| P7 cozy room as always-on state | reject | D11: multi-valued season policy + native payload changes + pomodoro cap collision |
| P8 master's one-tap cheer | accept | `8602ffc`: DQ-11, `notifyMaster` prompt then `notifyPlayer` cheer, no free text |
| P9 focus plot visibility | reject | D4: `focusGarden()` already renders focusPlots on the Chapter Map |

## Risks & Mitigations

- Naive first-quest bonus breaks payout-pinning tests (coins:10, xp:30) → do not ship it; if ever built, use the claims-table idempotent pattern and update the tests explicitly. — validator #3 narrowed, researcher.
- One-time payout in the onboarding row re-arms after the ops reset (server.mjs:479) → never store payout state in onboarding; use milestone_claims/claims (server.mjs:1266). — validator #4, architect #3.
- Item 15's named strikes change boss damage math and break world-boss.test.mjs → cut/defer; if kept, add labels only and keep damage ∈ [3,5], bounty === min(40, room). — validator #7, researcher.
- Four-season skins break Android org.json / iOS Codable (no non-christmas season value ever parsed) → cut; if ever done, extend the policy and version the payload. — validator #5.
- Pomodoro hits the 2-rewarded-sessions/day cap (economy.mjs:30-31) → delete the pomodoro. — architect #4, researcher.
- Celebration beats diverge across three clients; no cross-client parity test covers reduce-motion branches (Android ArcadeScreen.kt:130 reads ANIMATOR_DURATION_SCALE; iOS SlotsView.swift:124 uses accessibilityReduceMotion) → web-first at one site; parity QA later. — validator #7 refined.
- The 28 Georgia rules are the skin's one bypass of the design system → same 28 edits + lint enforcing var(--font-*) tokens (not just a string count). — architect #5 defended, skeptic.
- Next-step wording "unfunded session" steers the player to a 0-study-coin session (an unfunded week still pays XP + spins) → copy fix to "funded-session not started". — researcher #4 refined, validator, architect.
- Research base does not answer the user's comparison → add community/fan-base sources or state the gap. — researcher #6.
- Docs untracked, screenshots in /tmp → commit docs + screenshots + docs/README index (user's say-so). — researcher #7.
- Model fallbacks mid-round → state per-lane actual model in the plan/synthesis; forward rule: announce a lane's model change before its output is used as a verdict. — validator #2 refined.

## Open Questions (Unresolved Debate) — pre-implementation snapshot, 2026-12-27

Recorded as they stood before implementation. Every question below has since been resolved
by the shipped revision; the resolutions record status, not a new decision by this
document.

- **Cut line — which Tier 1 items actually ship?** The team converged on the criterion (visible failure, no new server contract/storage, one renderer) but did not pick the final committed set. Candidates that pass the criterion: G8 label, V12 album names, item 13 (payload exposure + one line), item 14 (one session-complete beat), item 16 (copy fix). The user should confirm the committed subset before implementation. **Resolved:** shipped set is Tier 0 items 1-10 plus items 13, 14, 16, 18, 19, G8 and V12; items 11, 12, 15, 20, 21, 22 were cut and 17 deferred (coverage table above).
- **Capacity decision for 18 (named rewards) and 19 (master cheer):** capacity decisions, not deletes; do they make the cut? The user decides. **Resolved:** both shipped (`8602ffc`).
- **Community/fan-base evidence:** does the user want the plan to gather fan-base sources (app-store reviews, subreddit surveys, Steam/Duolingo community research) before Tier 1 is chosen, or accept the current academic-only base? **Resolved:** gathered in `COMMUNITY_EVIDENCE_2026-12-27.md` as dated research cited by URL, not committed snapshots.
- **Item 14 scope:** web-only, or must the one beat include Android and iOS in the same pass? **Resolved:** web first (`892f02a`); Android and iOS parity shipped (`c67bb01`); the remaining named moments shipped (`4643634`).
- **Commit the audit docs/screenshots?** The lead must not commit without the user's say-so; the user should decide (docs/AGENTS.md committed-evidence rule). **Resolved:** committed in `8744944` with the docs index; post-fix captures in `229a1f9`.

## Adversarial Provenance

- skeptic findings that survived: 7 (all refined; partial concede on #5)
- validator findings that survived: 5 (#2, #4, #5, #6, #7; #1 and #3 conceded)
- researcher findings that survived: 7 (4 refined, 3 defended)
- architect findings that survived: 7 (5 refined, 2 defended)
- creative findings that survived: 2 (#1, #2 refined; #3, #4, #5 conceded)
- Total findings filtered out (conceded/destroyed): 5 outright (validator #1, validator #3, creative #3, creative #4, creative #5) plus conceded clauses inside surviving findings (skeptic #5's "move the panel", researcher #4's "earns nothing", validator #7's "no native reduce-motion API").
