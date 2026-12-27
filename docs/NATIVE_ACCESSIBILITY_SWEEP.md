# Native accessibility sweep (DIP-201)

The code side of DIP-201 shipped with DIP-247: the registration and "course completed"
controls are `Modifier.toggleable(role = Role.Checkbox)`, the consent rows are
switches with their own labels, decorative nav icons carry `contentDescription = null`,
the arcade lever is 48 dp, and the notes row has `.isButton` plus an open action. On
iOS the palette moved to dark ink on violet: white on that violet still measures about
2.96:1, so the shipped button text is not white. What no test in this repository can do
is **hear** the result. This is the script for that hour.

## What is automated, and what is not

| Check | Automated | Where |
|---|---|---|
| Contrast ratios | yes | `scripts/check_native_contrast.py`, `native-text-contrast.yml` |
| Widget/notification copy and tones | partly | `server/tests/notifications-a11y.browser.mjs` (web) |
| Toggle roles, decorative-icon labels, target sizes in the Kotlin source | partly | `android/qa/check_android_sources.py` matches the five shipped constructs as parsed call expressions (consent row `toggleable` with `Role.Checkbox` plus a display-only `Checkbox`, course-completed row, both nav icons, the `ArcadeLever` function's own `.width(48.dp)`, the settings `IconButton`'s own 48dp size and name). A commented-out or renamed control fails the rule loudly and the rule is updated with it; scope across functions is not resolved - that is the kind of rule that produced eleven review rounds on #90 |
| What TalkBack/VoiceOver actually announce, focus order, gestures | **no** | this sweep |

## Before starting

- Android: a device or emulator with TalkBack enabled (Settings → Accessibility →
  TalkBack), then turn on "Speak passwords" off, "Verbosity" default.
- iOS: an iPhone with VoiceOver (Settings → Accessibility → VoiceOver), rotor set
  to "Actions".
- Sign in as the player on both, then as the Game Master for the review queue.
- Record each line as PASS/FAIL with what was announced, not with "looks fine".

## Android — TalkBack

| Screen | Control | Expected announcement | PASS/FAIL |
|---|---|---|---|
| Sign-in | Username / Password fields | "Username, edit box" / "Password, edit box" (there is no Show button on either native client) | |
| Sign-in | Invitation checkbox | one control: "I have read and agree…, checkbox, not checked", double-tap toggles | |
| Sign-in / Profile → Privacy | Consent rows | "Course progress, switch, off" — one switch per category, not a button plus a stray box | |
| Quests | Focus preset chips | label plus selected state ("Selected. 25m Classic. Check box" / "Not selected. 15m Sprint. Check box"); Material3 FilterChip announces role Check box | |
| Arcade | Settings button | "Arcade settings, button"; 48 dp target | |
| Arcade | Ticket and coin spin buttons | "FREE SPIN x10, button" / "SPIN · 20, button"; the ticket spin disables when no ticket is left, the coin spin when the arcade wallet is below the stake; each target at least 48 dp | |
| Records | A "course completed" row | "Course completed, checkbox, checked" | |
| Nav rail / bottom bar | Icons | the label once, never "image" before it | |
| Profile → Session | Two-step sign-in | reads the state sentence, then the form fields | |

## iOS — VoiceOver

| Screen | Control | Expected | PASS/FAIL |
|---|---|---|---|
| Sign-in | Code step (two-step) | "Code, text field"; the Continue button is reachable after it | |
| Settings | Two-step sign-in link | "Two-step sign-in, button" | |
| Quests | Focus presets | each chip reads its label and "selected" state | |
| Quest Notes | A note row | "button" trait and the "Open" action in the rotor | |
| Rewards | A reward | reads the price and the Redeem action, no double label | |
| Any sheet | Dismiss | Escape/two-finger scrub closes without trapping focus | |

## Recording the result

Record the result on DIP-201 (or in the private device-acceptance record, never in a
committed file), one line per screen, with the device, OS version and
TalkBack/VoiceOver version. If a line fails, open an issue with the announced text -
the fix is usually a `contentDescription`, a role or a target size, and the sweep is
the only check that proves it.
