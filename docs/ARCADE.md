# Ellie's arcade (Android 0.3.8)

Open **Quests → Enter the arcade** for the full-screen fortune machine. The
spin control stays on screen while the rival camp and raid board scroll.
Reels roll for at least 1.6 seconds, stop in sequence, and settle on the
server's exact symbols. Coin bursts, camp hammer strikes and sliding treasure
reveals accompany the turn. **Calm motion** and Android's disabled animator
setting skip travel effects without changing the result.

The API owns outcomes, spins, payouts, camp health and raid progress. Android
applies the refreshed bootstrap after every spin or dig. The spin control is
disabled during an animation, request, active raid or empty spin balance.
Failed requests show an error and a read-only **Sync arcade** action; the
client never automatically retries a spend. Closing the arcade stops its
animation loops. Reopening fetches current server state.

Ellie's server-provided clues appear immediately below the Home and Quests
headings after onboarding. Web scene headers also carry the clues. A failed
background birthday check preserves fetched clues while disabling stale
birthday eligibility. Dates remain governed by America/New_York on the server.

`CasinoJourneyTest` exercises jackpot, attack, shield counter, live balances,
three raid digs, return navigation, clue retention during an outage and calm
motion at maximum text size over HTTPS. The existing player journey covers
onboarding, clues, the concealed trigger and Tailer's chosen birthday wish.

Sign-in and registration use a regular scrolling form with keyboard insets.
All fields stay mounted while the keyboard opens, including the invitation
field at large text sizes. The player journey also verifies re-login after
signing out at normal, 150% and 200% text size.
