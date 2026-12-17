# Native accessibility sweep (DIP-201)

The code side of DIP-201 shipped with DIP-247: the consent and "course completed"
rows are `Modifier.toggleable(role = Role.Checkbox)`, decorative nav icons carry
`contentDescription = null`, the arcade lever is 48 dp, the iOS violet was darkened
until white text clears 4.5:1, and the notes row has `.isButton` plus an open
action. What no test in this repository can do is **hear** the result. This is the
script for that hour.

## What is automated, and what is not

| Check | Automated | Where |
|---|---|---|
| Contrast ratios | yes | `scripts/check_native_contrast.py`, `native-text-contrast.yml` |
| Widget/notification copy and tones | partly | `tests/notifications-a11y.browser.mjs` (web) |
| Toggle roles, decorative-icon labels, target sizes in the Kotlin source | **no** | this sweep (the source checker does not grep for them on purpose: a syntactic rule for a modifier chain is the kind of rule that produced eleven review rounds on #90) |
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
| Sign-in | Username / Password fields | "Username, edit box" / "Password, edit box"; the Show button says "Show" | |
| Sign-in | Invitation checkbox | one control: "I have read and agree…, checkbox, not checked", double-tap toggles | |
| Profile → Privacy | Each consent row | "Course progress, switch, off" — a switch, not a button plus a stray box | |
| Quests | Focus preset chips | "15m Sprint, button, selected" for the chosen one | |
| Arcade | Lever | "Pull the lever, button"; 48 dp target means a thumb can hit it without zooming | |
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

Add one line per screen to the pilot acceptance notes with the device, OS version
and TalkBack/VoiceOver version. If a line fails, open an issue with the announced
text — the fix is usually a `contentDescription`, a role, or a target size, all of
which the source checker can then hold.
