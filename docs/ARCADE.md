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
- A **World Boss** can be funded by the Game Master; striking it costs one
  ticket per hit (3-5 damage, 40-coin bounty, a fixed 30 HP). A strike is refused
  while the weekly vault is empty, so a ticket is never spent on a 0-coin hit.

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
guard.

## Testing

- `server/tests/casino.test.mjs` covers the allowance cap, ticket vs coin
  accounting, scatter payouts and the weekly reset; `casino-retention.test.mjs`
  owns the visit gift, cache accrual/cap and offer-claim cases;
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
