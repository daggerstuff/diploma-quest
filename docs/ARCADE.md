# Ellie's arcade

One machine, three clients. Open **Quests → Enter the arcade** (web and
Android) or the **Arcade** tab (iOS) for the full-screen cabinet. The old raid
camps, rival vaults, digs, gamble doubles and the separate High Roller are
gone; the server owns every outcome.

## The machine

- **5 reels x 3 rows, 20 paylines**, wilds and a scatter (three or more stars
  anywhere in view award 10 tickets, topped up instantly).
- **Two ways in.** Study earns tickets (focus sessions, practice, weekly vault,
  accepted courses) and each ticket is one free spin that pays out of a
  **4,000-coin weekly allowance** (doubled while the Vault-surge power is active).
  The allowance is sized to the expected payout of a week of study tickets (about
  235 tickets at the ticket spin's ~17-coin expected value), so a normal week's
  tickets all pay. Arcade coins buy real spins at 1/2/5/10 per line on 1/5/10/20
  lines, with no weekly cap.
- **When the allowance runs out** the ticket button reads VAULT EMPTY and is
  disabled; tickets stay banked until the Monday refill. While the vault is
  empty the server refuses a ticket spin or a boss strike with 409, so no ticket
  is spent for nothing; a losing spin while the vault is open still costs its
  ticket, like any spin.
- Ticket spins are fixed at 1 x 20; coin spins stake whatever the player picks.
- Study coins never enter the arcade. Arcade coins only buy 5-ticket bundles
  (20 coins per ticket, 100 coins for five) at the ticket window and pay out at
  the machine — the same ~85% return as a coin spin, so the bundle is a sink
  rather than a way to print coins.
- The weekly allowance refills every week (America/New_York). Spins themselves
  still never regenerate on a timer — tickets stay study-earned only.
- **Log-in pulses (arcade coins only).** Opening the machine settles a once-per
  New York day **House Gift** (50 coins the first visit, 15 after) plus a
  **Coin Cache** trickle (1 coin per hour unclaimed, capped at 12 per claim),
  through `POST /api/casino/visit`. Up to two **Study Offers** per day pay
  arcade coins — and at most one offer pays tickets — for study actions the
  player can still do that day (`POST /api/casino/offer/claim`); generation is
  deterministic from player id + day and progress is derived from real
  activity rows, so no client can mint an offer or claim one twice.
- **Vault Jackpot (DIP-357).** Any 5-of-a-kind on a line (~0.042% of spins)
  pays the whole pool. The pool seeds at 50 coins, is capped at 10,000, and
  grows by 50% of whatever weekly allowance went unspent at each week
  rollover — the cap that applied to the ended week is persisted on the row,
  so a mid-week Vault-surge grant or expiry does not rewrite history. It pays
  arcade coins on both spin modes, outside `week_coins`, and the Game Master
  can seed it for testing via `POST /api/casino/jackpot/seed`.
- **Bonus chest (DIP-358).** Any 4-of-a-kind (~0.46% of spins, ~1 per 217)
  opens a chest of three server-decided prizes — coins, tickets, banked free
  respins, or the Scholar's question. Only one chest waits at a time: a
  4+-kind spin while a chest or an unanswered Scholar's question is pending
  does not open a new one. The three prizes stay hidden until the pick
  (`casinoView` exposes only the option count before the pick); picking one
  reveals and claims that option via `POST /api/casino/bonus/pick`. Free
  respins replay the next spin with no cost (coin bets are not debited, ticket
  spins do not consume a spin).
- **Scholar's Bonus (DIP-359).** Picking the Scholar's chest deals one review
  question from the player's `review_sets`, preferring modules already due in
  the spaced queue. `POST /api/casino/bonus/answer` scores it server-side —
  correct pays the chest's base coins ×2 (`CASINO_SCHOLAR_MULT`), wrong pays
  the base; it shares the 3/day review budget with battles via the `scholar`
  activity kind and refreshes the module's spaced-review marker when the
  module has prior practice. A changed (or deleted) review set voids the
  question on the version hash and settles it with no payout; if the daily
  review budget is spent after selection the question settles for the base
  prize only.
- **World machines (DIP-360/361).** The reel engine is parameterized per
  machine (`server/machines.mjs`): themed symbol ids, a paytable over the same
  ranks, and a glyph map for reskinned art. Every machine is a reskin over the
  proven 5x3 math — the classic machine's engine config is byte-identical, and
  `scripts/check_slots_ev.mjs` enumerates every registered machine's engine
  config, asserting each EV matches the classic machine. Machines unlock
  through study: the Number Forge (Mathematics world) opens once the player
  has a Mathematics trail step, and `casinoView` lists every machine with its
  lock state and unlock hint. `POST /api/casino/machine` switches the stored
  selection; a spin body may also carry `machine` to switch-and-spin. A locked
  or unknown machine is refused with 409/400 before anything spends, and a
  persisted `last_round` keeps its own machine id so a stale board never
  renders under the wrong glyphs (untagged legacy rounds belong to the classic
  machine).
- **Arcade level (DIP-362).** Spins, chests, Scholar's answers, jackpots and
  study-offer claims award XP (`server/economy.mjs` `arcadeXpAdd`): 2 per
  spin, 20 chest, 10 scholar, 100 jackpot, 15 offer. Each crossed level pays
  a flat 25-coin gift once — flat rather than level-scaled so the faucet stays
  linear against linear XP (~0.27 coins/spin typical, ~1.3% of the minimum
  coin bet). `casinoView` exposes `level` ({level, xp, xpForLevel,
  intoLevel, needed}); spin receipts carry `levelUp` when a boundary crossed.
- A **World Boss** can be funded by the Game Master; striking it costs one
  ticket per hit (3-5 damage, 40-coin bounty, a fixed 30 HP). A strike is refused
  while the weekly vault is empty, so a ticket is never spent on a 0-coin hit.
- **Ellie events (DIP-367).** `game_events` windows carry arcade effects
  beyond the original casino multiplier and quest bonus: `vault_mult` (1-3)
  scales the weekly ticket-spin allowance — this is the Vault Rush template.
  The week's cap is a high-water mark: a boost that ends mid-week keeps the
  room it already granted until Monday rollover, so a lapsed event or power
  can never strand coins the player already spun against —
  `jackpot_floor` (0-10,000) raises the displayed/effective jackpot pool for the
  window without touching the stored pool, `spotlight_machine` +
  `spotlight_xp` (0-100) marks one machine `featured` in the picker and pays
  bonus arcade XP per spin on it, and `cache_mult` (1-4) scales the Coin Cache
  rate — each hourly tick is priced by the event window covering the tick
  instant, so a surge never boosts hours banked before it started and stops
  paying exactly at `ends_at`. `createEvent` validates every field (the
  spotlight machine must exist; `spotlight_xp` requires a machine; supplied
  template values must be integers in range), windows are capped at 14 days,
  and one event window may not overlap another. The jackpot floor is applied
  at read/spin time via `jackpotPoolEffective` and is never stored, so it
  expires cleanly with the window; a jackpot hit during a floored window still
  resets the stored pool to the 50-coin seed. All effects stack with the
  Vault-surge power and with each other, and every client renders the same
  one-line effect summary on the event banner and the Game Master panel.

## Clients

- **Web** (`server/public/arcade.js`): the cabinet, ticket button, bet/lines
  pickers, allowance meter and plaque row render from the
  `/api/bootstrap` `casino` object; the spin posts to `/api/casino/spin`.
- **Android** (`ArcadeScreen.kt`): same layout, 5x3 board with the `high_roller_symbols`
  atlas, staggered reel stops (or calm instant reveal), wired to the same endpoints.
- **iOS** (`SlotsView.swift`, `ArcadeView`): same machine in SwiftUI; reduce-motion
  falls back to an instant settled board.

The server receipt (`/api/casino/spin`) carries the reels, wins, `ticketsWon`,
the remaining ticket count and the refreshed `casino` block; clients render it
directly and never compute outcomes. A failed wallet sync after a 2xx spin is
reported as "saved, sync to refresh" — the bet is not silently re-offered.

## Numbers (generated — do not hand-edit)

`node scripts/check_slots_ev.mjs` computes the exact EV from the live
`server/high-roller.mjs` constants (uniform 65-slot strips, star overlay
P=1/`HR_STAR_MODULUS` per cell, exact enumeration — no Monte Carlo).
Regenerate and paste
the table back when the paytable, strips or casino constants change;
`--self-check` fails in CI if the house edge or the bundle-sink property
breaks.

| Measure | Value |
|---|---|
| Coin spin RTP (20 lines, any bet) | 89.37% |
| Ticket spin EV (coin payout, 1×20) | 17.88 coins |
| Ticket value incl. scatter awards | 18.15 coins |
| 5-ticket bundle (100 coins) return | 90.7% |
| P(≥3 stars → 10 tickets) per spin | 0.151% |
| P(≥2 stars) per spin | 2.240% |
| P(any 4+ kind across 20 lines, independence estimate) | ~0.46% |
| P(any 5-kind across 20 lines, independence estimate) | ~0.042% |
| Bonus-trigger ceiling estimate (3+ stars or any 4+ kind) | ~0.61% |
| Bonus chest trigger estimate (any 4+ kind, independence upper bound) | ≤0.46%/spin |
| Bonus chest mean prize | ~58 coins-equiv eligible / ~50 ineligible → EV ≤0.27 / 0.23 coins/spin |
| Jackpot trigger estimate (any 5-kind, independence upper bound) | ≤0.042%/spin |
| Jackpot EV/spin (upper bound) | ≤0.021 coins at seed 50; ≤4.19 at cap 10,000 (20.9% of min coin bet) |
| Arcade level | 200 XP/level, +25 coins per level → ~93 spins/level, ~0.27 coins/spin gift (1.3% of min bet) |
| World Boss net EV per kill | −87.5 coins (55.8 back vs ~143 ticket cost) |
| Reference-week vault demand | ~4,247 coins vs 4,000 allowance |

Two honest deltas vs the sizing comments in `server/economy.mjs`: the coin
RTP measures 89.4% (comment says "~85%") and a reference week of 234 tickets
at the scatter-inclusive 18.15-coin ticket value demands ~4,247 coins — about
6.2% over the 4,000-coin weekly allowance, so the vault can empty late in a
heavy week. Both are measurements, not tuning changes.

The per-line trigger rows come from the exact line enumeration
(`scripts/check_slots_ev.mjs`, DIP-353); the any-line rows are independence
estimates over the 20 shared-reel paylines (an upper-ish bound for sizing only,
not payout math). The star scatter alone fires on ~0.15% of spins — far too
rare to carry a bonus round — while the estimated "3+ stars or any 4+ kind"
ceiling lands near ~0.6%, roughly one bonus per 165 spins. That estimated
ceiling is what any future bonus-round trigger must respect.
`scripts/economy-model.mjs` sizes the retention faucet: even in the welcome
week at the worst-case ceiling (welcome plus daily gift, hourly cache claims,
every offer claimed daily including the focus offer's tickets) the indirect
vault pull is ~915 coins/week, ~23% of the allowance — inside the model's 25%
guard. The same script's arcade-features block prices the M2 additions using
the independence upper-bound trigger rates: the chest adds ≤~0.27 coins/spin
of EV for an eligible player (≤~0.23 when the Scholar prize is unavailable)
and the jackpot's worst case (cap-funded pool paying on every coin spin) stays
under a 25%-of-minimum-bet guard. The arcade-level gift is flat per level (not
level-scaled) so its faucet stays linear against linear XP; the model includes
the Scholar-answer XP (its 25% chest-prize share) and guards the gift under
10% of the minimum coin bet.

## Testing

- `server/tests/casino.test.mjs` covers the allowance cap, ticket vs coin
  accounting, scatter payouts and the weekly reset; `casino-retention.test.mjs`
  owns the visit gift, cache accrual/cap and offer-claim cases;
  `casino-m2.test.mjs` owns the jackpot rollover/payout, chest pick and
  Scholar's answer paths; `casino-m3.test.mjs` owns the machine registry view,
  locked-machine refusal, forge reels, selection persistence and the XP
  level-up gift; `casino-events.test.mjs` owns the event templates (Vault Rush
  allowance scaling, Jackpot Week floor, Machine Spotlight XP/featured flag,
  Coin Cache Surge, validation and stacking);
  `world-boss.test.mjs` owns the boss cases; browser coverage lives in
  `server/tests/arcade.browser.mjs`.
- `ArcadeRevealTest` pins the banner-reveal geometry used by the calm path on
  short stacked windows; `CasinoJourneyTest` drives the journey end to end on
  the emulator profiles (calm, maximum text, 320 dp, landscape, short stacked
  window) including the compact scroll and banner visibility.
- `ArcadeRecordedTest` covers the 2xx-then-failed-bootstrap path for both
  spin kinds and the ticket purchase.
- Android `SessionStateTest` covers the full VM \u2192 bootstrap cycle; iOS has no
  journey test yet.
