# Gameplay Audit — 2026-12-27

Scope: the full player loop on the web client (Command Center, Quest Board, Chapter Map,
Reward Vault, Arcade, Records, Profile) plus the server-owned economy it talks to.
Method: reading `server/*.mjs` and `server/public/*.js`, rendering every screen against a
fresh seeded server (Chromium 1255, desktop 1440×900 and mobile 390×844), and comparing
the result against current user-research literature on game motivation, gamified learning,
slot/casino feature preference, cozy games, onboarding, and game feel ("juice").
Research sources are listed at the end; the visual side is audited in
`AUDIT_VISUAL_2026-12-27.md`.

## What is working (do not break)

1. **Real study is the currency.** The server owns clocks, budgets and balances
   (`server/economy.mjs`); the client only renders results. That anti-fabrication stance is
   the product's core promise and it is executed consistently (focus blocks checked against
   the server clock, daily battle seeded and scored server-side, evidence reviewed by a
   human master).
2. **Two wallets are cleanly separated** — study coins redeem for real value
   (4 study coins = $1, `server.mjs` fund route splits $25 into $15 regular / $7.50
   milestone / $2.50 mystery), arcade coins are play money and never cross over. This
   matches the house rule in `docs/ARCADE-REFERENCES.md`: "Never substitute study coins."
3. **Spaced repetition is genuinely evidence-based**: practice → review due 7 days later
   (`REVIEW_AFTER_DAYS=7`), capped at 3 reviews and 10 practices per day, quiz mastery on
   3/3. This is the strongest *learning* feature in the app.
4. **Retention scaffolding is layered, not single-track**: daily quest (rotating 5 types:
   sprint/practice/quiz/ask/spin, +20 XP), weekly contract (master-set XP target + bonus
   coins with carry-over), streak with shields and coin repair, review battle, seeded
   daily battle, world boss, study trail → crests → album stamps, powers, gear/titles,
   seasonal Christmas cracker, events with casino multipliers. No other single-player
   study game has this depth.
5. **The long north star is real**: the 139-day graduation countdown with 0/24 verified
   credits is an actual external deadline, surfaced on web, lock screen, and native
   widgets. External real-world anchors outperform self-imposed ones in habit research.
6. **The co-op master layer** (fund week, set goal, grant powers/gear, review evidence,
   fulfill rewards) is a genuine relatedness axis for the 1:1 household this game targets.

## A. Fixable issues (concrete, with evidence)

- **G1 — Lost learning moment after battles and quizzes.** `battleAnswer`
  (`server/economy.mjs:332-355`) already returns per-question `results` with `correct`
  and `explanation`, but the client's `submitBattle`/`submitEllieQuiz`
  (`server/public/app.js`) only pop up a score ("2/3 correct · +25 XP"). The player never
  sees which answer was right or why — the single best competence signal a review game can
  give. *Fix: a results view listing each question, the chosen vs correct option, and the
  explanation. Client-only; the server payload already exists.*
- **G2 — Unavailable features render as broken cards.** With an empty review pool, the
  Quest Board shows "DAILY BATTLE — The pool is still growing" as a full panel
  (`dailyBattleCard`, `app.js`), and the arcade shows a disabled grey "SPIN · 20" under a
  working green "FREE SPIN". A first-time reader can't tell "not yet" from "broken".
  *Fix: hide the daily-battle card until `available`, and attach a one-line reason to the
  disabled coin spin ("arcade coins buy coin spins — earn them in the machine").*
- **G3 — The master's dashboard shows the player's CTA.** The scene renders
  "Start Christmas Study Session" for any signed-in role (`app.js:336` has no role check);
  the master screenshot confirms it. *Fix: role-aware scene CTA (master gets "Open Quest
  Board"/"Review evidence" as the primary action).*
- **G4 — 25 minutes of dead air.** The focus timer is the heart of the economy
  (10 tickets per classic session) but the 25-minute block has zero on-screen presence
  beyond a text countdown; the player leaves the tab and comes back. The long unattended
  stretch is where the habit loop leaks. *Fix options: an ambient focus scene (the
  existing room art + season), an optional 25/5 pomodoro split, and a finish celebration —
  see P2/P7 below. Keep the server clock authoritative; nothing here changes economics.*
- **G5 — No "next best action".** The Quest Board stacks eight board areas of equal
  weight (daily quest, weekly contract, review battle, daily battle, coursework, focus,
  spaced review, weekly days). The project's own arcade design test
  (`docs/ARCADE-REFERENCES.md`: "Before spinning, can Tay say what the current objective
  is?") applies to the whole board.
  *Fix: one "Next step" line at the top computed from actual state (due reviews > daily
  quest unmet > funded-session not started > explore a chapter), replacing the generic
  "A little progress today is enough." subhead with the concrete action.*
- **G6 — Reward catalog is fixed and generic.** `server.mjs:234` hardcodes five rewards
  ("Little Treat" … "Big Reward"); the master cannot name what Tay actually wants. For a
  parent–child reward contract, *the specific named reward is the motivation* — a $2.50
  "movie night pick" beats an abstract "Little Treat". *Fix: master-editable reward names
  (price points stay server-fixed), persisted like the rest of the master config.*
- **G7 — Streak safety net is invisible until needed.** Shields and repair
  (`streakRepair`, `server/economy.mjs`) only surface once a streak is at risk. Streak
  research (below) shows the pressure of a long streak drives some users *off*; the
  existing mitigation (repair/shields) is the right one but it teaches at the worst moment.
  *Fix: show "your 14-day streak has 1 shield · repairs cost 20 coins" permanently on the
  streak pill so the safety net is known before it's needed.*
- **G8 — World 1's door looks locked on day one.** With 0 verified credits, five of seven
  worlds are sealed (screenshot); the final Wildcard Realm stays open by design, so day one
  is five locked cards around an open last one, not a fully closed board. That's honest,
  but the map's first impression is still a wall of grey. *Fix: show what each sealed
  world contains in one line (its course + first lesson) so the locked thing is still
  legible, and let the *current* world's trail be the obvious default.*
- **G9 — Quiz mastery is all-or-nothing, one path.** `study/quiz` masters a module only on
  3/3; a 2/3 gives XP/coins and nothing else. Competence research says near-mastery needs a
  *visible* next step. *Fix: "2/3 — review those two, retry tomorrow" with the missed
  questions saved (same payload work as G1).*
- **G10 — Focus presets hide the economics.** The board shows minutes, not what each preset
  pays (15m = 20 XP/6 coins/6 tickets vs 45m = 55 XP/14 coins/15 tickets,
  `economy.mjs:14-16`). The player can't optimize the choice. *Fix: one line of
  reward-per-preset on the chip row.*

## B. Improvement plan (research-grounded)

Each item: what, why (the research), how, and rough effort (S/M/L).

- **P1 — Time-to-first-win: a 10-minute "first quest" (M).**
  *What:* new players get a one-time 10-minute first sprint worth the classic-session
  payout plus a guaranteed small arcade win (e.g., 5 extra tickets), then the normal loop.
  *Why:* mobile-game onboarding studies find an explicit tutorial/early win improves
  flow and continued-use intention for non-experts; time-to-first-reward is the classic D1
  driver. The current first win requires 15–25 minutes of real study plus a timer to
  expire — the slowest possible first loop in the game.
  *How:* server flag on `onboarding_complete`, one-time bonus in `payFocus`; client: intro
  slide 2 points at it.
- **P2 — Juice the three big moments: session complete, jackpot spin, world unseal (M).**
  *What:* dedicated celebration beats (Ellie celebrate pose + particle/scene change +
  number pop), not a toast. CHI 2024 work on juicy feedback shows embellished feedback
  raises effectance/competence perceptions — the exact axis a study game needs; the
  project's own ARCADE-REFERENCES notes ("a hammer should change the scene, not just flash
  a number") already concluded this for the raid.
  *How:* web: a scene-level animation layer + `prefers-reduced-motion` off-switch
  (already present in CSS); native: the same three moments in Compose.
- **P3 — Make the boss a raid, not a card (M).**
  *What:* The Citation Kraken today is a panel with a red border and a "Strike · 1 ticket"
  button. Give it its own scene: a health bar with named strikes, a strike animation, a
  victory beat with the bounty. Slot-preference literature (bonus rounds / free-spin
  features) consistently finds a *second, distinct feature scene* drives preference far
  more than the base game alone — and the project's own reference analysis already decided
  "give a raid a different scene and action from the reels".
  *How:* the economy already models boss HP/strikes/bounty server-side
  (`bossFund`/`bossStrike`); this is mostly a presentation layer in `arcade.js` + scene
  art.
- **P4 — Interactive first-run instead of four text slides (M).**
  *What:* turn the 4-slide intro into a guided first session: pick avatar (exists) → start
  the 10-minute first quest (P1) → record it → take the first free spin → see where coins
  land. Tutorials-present research (MDPI Games 2021; FTUX 2018) is consistent that
  *doing* beats reading for non-experts.
  *How:* `intro.js` is small and already staged; gate each step on the matching state
  rather than "Next".
- **P5 — Competence receipts (S–M).**
  *What:* after each review/battle, show what was missed + explanation (G1/G9); on the
  dashboard, surface "you now know: 3 modules mastered this week" from the existing
  `moduleSummary`. The gamification meta-analyses (2023–2025) repeatedly find
  autonomy/relatedness gains but *minimal* competence gains — the design fix is to make
  mastery *visible*, which the data already exists for.
- **P6 — A soft second currency goal for the arcade (S).**
  *What:* arcade coins currently have no sink that isn't "buy 5 tickets". A small,
  cosmetic-only sink (Ellie outfits / cabinet skins) gives the arcade its own arc without
  touching the study economy or the house rule that arcade coins never buy study value.
  (Cosmetic gear already exists in `gear` — extend the catalog, not the mechanics.)
- **P7 — Cozy room as the always-on state (S).**
  *What:* cozy-game research (2024–2025) identifies safety, softness and "being somewhere"
  as the load-bearing feeling. The app only has "somewhere" during Christmas. Make the
  base scene the same room with seasonal skin swaps (fireplace in winter, garden in
  spring) and let Ellie sit in it on the focus screen (G4) — the infrastructure is the
  existing `.dq-scene` layer; this is content, not architecture.
- **P8 — Relatedness: the master's one-tap cheer (S).**
  *What:* when a player completes a session, the master gets a note with a "cheer" action
  (prewritten Ellie-delivered lines, not free text) that lands as a notification.
  Relatedness is the SDT axis this single-player game has least of; the notification
  plumbing (`notifyPlayer`, study-notes quiet hours) already exists.
- **P9 — Focus plot visibility (S).**
  *What:* `focusPlots` already exists in the bootstrap payload but has no prominent
  surface. A tiny 14-day sparkline ("your week, at a glance") on the Quest Board turns
  invisible accumulation into a visible trend — the cheapest competence signal available.

## C. Guardrails (what the plan must NOT do)

1. No near-miss exploitation, no autoplay, no variable-ratio lures: the house position in
   `docs/ARCADE-REFERENCES.md` (and the slot near-miss literature) is explicit — the game
   must not borrow the mechanisms that make real slots harmful.
2. Study coins never buy arcade value and arcade coins never buy study value.
3. The server stays authoritative; nothing in P1–P9 may let a client mint or move money.
4. No new spendable balance without a weekly cap (the `CASINO_WEEKLY_BONUS` pattern is the
   model).
5. Keep the "evidence is manually inspected, not school-authenticated" disclaimers
   untouched.

## Research sources

- Self-determination / game-need literature: *Adolescents' videogame play, need
  satisfaction, and self-esteem* (Curr 2024, doi 10.1007/s12144-024-05933-6); *Basic Needs
  in Games Model of Video Game Play and Mental Health* (Interacting with Computers
  2026, OUP); *The Basic Needs in Games Scale (BANGS)* (Int J Human-Computer Studies
  2024, doi 10.1016/j.ijhcs.2024.103289); *When game design backfires: unintended
  consequences on psychological needs* (Behaviour & IT 2025, doi
  10.1080/0144929X.2025.2492699).
- Gamification meta-analyses: *Gamification enhances student intrinsic motivation,
  perceptions of autonomy and relatedness, but minimal impact on competency* (Educ
  Technology Research & Development 2023, doi 10.1007/s11423-023-10337-7); Zeng et al.,
  *BJET 2024* (doi 10.1111/bjet.13471); *Impact of different combinations of game
  elements* (Studies in Higher Education 2025, doi 10.1080/03075079.2024.2416498);
  2025 meta-analysis of gamification implementation (doi
  10.59787/2413-5488-2025-51-3-131-142).
- Streaks: *On or Off Track: How (Broken) Streaks Affect Consumer Decisions* (JCR 2023,
  doi 10.1093/jcr/ucac029); *Streaking to success* (hdl.handle.net/20.500.12820/728);
  HJ thesis on Duolingo gamification (urn.kb.se diva-68539); *What drives language
  learners to keep using Duolingo* (LU 9238652).
- Game feel: *How does Juicy Game Feedback Motivate? Testing Curiosity, Competence, and
  Effectance* (CHI 2024, doi 10.1145/3613904.3642656); *Juicy Game Design* (ACM
  10.1145/3311350.3347171); *The effects of juiciness in an action RPG* (EntCom 2020,
  doi 10.1016/j.entcom.2020.100359).
- Slot feature preference: *Realistic Free-Spins Features Increase Preference for Slot
  Machines* (J Gambling Studies 2017, doi 10.1007/s10899-016-9630-x); *The effect of
  embedded bonus rounds on slot machine preference* (JABA, doi 10.1002/jaba.365);
  *Near-Misses and Stop Buttons in Slot Machine Play* (doi 10.1007/s10899-017-9699-x).
- Cozy games: *Cozy games and their impact* (2024 exploration study, diva2:1881616);
  *Curled up with a good game* (Eludamos 2025); *Coziness in Games: Second Homes,
  Audiences, and Esthetics* (PMC13197054).
- Onboarding: *Demystifying the First-Time Experience of Mobile Games* (MDPI Games 2021,
  2414-4088/4/3/41); *First Time User Experiences in mobile games* (EntCom 2018, doi
  10.1016/j.entcom.2018.04.004); *Evaluating the Onboarding Phase of Free-toPlay Mobile
  Games* (ACM 10.1145/3116595.3125499).
