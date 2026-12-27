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
  no longer regenerate on a timer.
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

## Testing

- `server/tests/casino.test.mjs` covers the allowance cap, ticket vs coin
  accounting, scatter payouts and the weekly reset; `world-boss.test.mjs` owns
  the boss cases; browser coverage lives in `server/tests/arcade.browser.mjs`.
- `ArcadeRevealTest` pins the banner-reveal geometry used by the calm path on
  short stacked windows; `CasinoJourneyTest` drives the journey end to end on
  the emulator profiles (calm, maximum text, 320 dp, landscape, short stacked
  window) including the compact scroll and banner visibility.
- `ArcadeRecordedTest` covers the 2xx-then-failed-bootstrap path for both
  spin kinds and the ticket purchase.
- Android `SessionStateTest` covers the full VM \u2192 bootstrap cycle; iOS has no
  journey test yet.
