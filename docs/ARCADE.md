# Ellie's arcade (Android 0.3.9)

Open **Quests → Enter the arcade** for the full-screen fortune machine. The
spin control stays on screen while the illustrated moonlit valley, rival camp
and raid board scroll. The camp visibly changes from intact to damaged,
critical and rubble. A destroyed camp remains on stage through the collapse
before its replacement arrives; a turn can both attack and open a raid.
On small windows, starting a turn brings the reels into view and an attack
returns the camera to the camp. Large text keeps a full-width phone spin
button and moves the allowance explanation into the scrolling content;
wide short windows use a compact control row.
Reels roll for at least 1.6 seconds, stop in sequence, and settle on the
server's exact symbols. Coin bursts, camp hammer strikes and sliding treasure
reveals accompany the turn. Original pixel scenery, fireflies, hammer wind-up,
debris, shock rings and celebration bursts give each result its own moment.
**Calm motion** and Android's disabled animator
setting skip travel effects without changing the result.

The API owns outcomes, spins, payouts, camp health and raid progress. Android
applies the receipt's casino snapshot and fetches bootstrap after every spin or
dig. A saved turn remains visible if that wallet refresh fails. The spin control is
disabled during an animation, request, active raid or empty spin balance.
Failed requests show an error and a read-only **Sync arcade** action; the
client never automatically retries a spend. Closing the arcade stops its
animation loops. Reopening fetches current server state without replaying a
previous result. The completed raid board stays visible through the final
treasure reveal, showing the actual awarded coins even when a weekly cap
reduces the treasure payout.

The gear opens separate **Sound effects**, **Haptic feedback** and **Calm
motion** preferences, saved across app restarts. Short original chiptune cues
mark reel stops, treasure, jackpots, hits, destruction and shields. Feedback
stops when the arcade is hidden or the activity backgrounds, respects quiet
system settings and releases its native audio resources on exit. **Try feedback**
previews the current settings. Ellie also honours reduced motion.

Ellie's server-provided clues appear immediately below the Home and Quests
headings after onboarding. Web scene headers also carry the clues. A failed
background birthday check preserves fetched clues while disabling stale
birthday eligibility. Dates remain governed by America/New_York on the server.

`CasinoJourneyTest` exercises jackpot, attack, shield counter, live balances,
three raid digs, return navigation, clue retention during an outage and calm
motion at maximum text size over HTTPS. The suite also runs animated and
200% text journeys at 320 dp width,
and a 200% text landscape journey using Android's native rotation.
`ArcadeSceneJourneyTest` checks
each camp damage state, destruction before replacement, mixed attack/raid
turns, capped final-dig awards, failed wallet sync without duplicate spending,
persisted settings and background/re-entry with system motion disabled.
`ArcadeFeedbackTest` exercises native SoundPool loading/play acceptance and
sound/haptic suppression. Physical vibration feel requires a real device.
The existing player journey covers
onboarding, clues, the concealed trigger and Tailer's chosen birthday wish.

Sign-in and registration use a regular scrolling form with keyboard insets.
All fields stay mounted while the keyboard opens, including the invitation
field at large text sizes. The player journey also verifies re-login after
signing out at normal, 150% and 200% text size.
