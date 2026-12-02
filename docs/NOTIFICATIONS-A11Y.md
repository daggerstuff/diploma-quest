# Quest Notes: accessibility and motion audit

Linear: DQ-9. Run 2026-12-01 against `master` with the notification surface live on a seeded
local server (one player, three unread notes of three kinds).

This is the record DQ-9 asks for: what was measured, with what, what it found, and what
changed. Device-only checks that were **not** performed here are listed at the end rather
than implied by a green run.

## How to reproduce

```bash
# from the repo root
cd /tmp && mkdir -p dq-axe && cd dq-axe && bun add playwright-core axe-core@4.14.0
cd /home/chad/diploma-quest/server
CHROME_PATH=~/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome \
AXE_PATH=/tmp/dq-axe/node_modules/axe-core/axe.min.js \
NODE_PATH=/tmp/dq-axe/node_modules \
node tests/notifications-a11y.browser.mjs
```

The test seeds its own master and player, produces the notes, and drives Chromium. It is
wired into `.github/workflows/command-center-browser.yml`, which installs `playwright` and
`axe-core` ad hoc (the server has no dependencies) and sets `CHROME_PATH`/`AXE_PATH`.

Tooling: axe-core 4.14.0, Playwright Chromium 1254, rulesets `wcag2a`, `wcag2aa`,
`wcag21a`, `wcag21aa`. Viewports 1440×900 and 390×844, device scale 1.

## Results

All 18 checks pass at both viewports.

| Check | Result | Evidence |
| --- | --- | --- |
| Bell label reads "Quest notes, 1 unread" | PASS | `aria-label=Quest notes, 1 unread` |
| Badge shows the unread count, capped at `9+` | PASS | badge text `1`; cap covered by `QuestNotesTest` (Android) and the shared label helper |
| Bell exposes `aria-expanded` | PASS | `false` closed, `true` open |
| Banner stack is a polite live region | PASS | `role="status"`, `aria-live="polite"` |
| axe, banner stack visible, 1440×900 | PASS | 0 violations |
| axe, panel open, 1440×900 | PASS | 0 violations |
| axe, banner stack visible, 390×844 | PASS | 0 violations |
| axe, panel open, 390×844 | PASS | 0 violations |
| Escape returns focus to the bell | PASS | `document.activeElement` is the bell after close |
| No page errors during the run | PASS | — |
| Reduced motion keeps a banner on screen | PASS | still visible 9 s after arrival (timer would have removed it at 6.5 s) |
| Reduced motion disables the entry animation | PASS | `animation-name: none` |

`color-contrast` is part of `wcag2aa` and reported no violations in either state at either
viewport, which covers the tone rails and the gold titles on the panel background at the
rendered sizes.

## What the audit changed

1. **Banner auto-dismiss under reduced motion.** `server/public/notifications.js` chose a
   6.5 s timer regardless of the preference. With `prefers-reduced-motion: reduce` the
   banner now has no timer at all: it waits for the reader, and the pointer-leave re-arm
   is skipped. Motion itself was already removed by the global
   `@media(prefers-reduced-motion:reduce)` rule in `style.css`.
2. **Focus after close.** `closePanel()` hid the panel without moving focus, so a keyboard
   user who pressed Escape was left with focus inside a hidden subtree. It now returns
   focus to the bell when the panel held it.
3. **Two pre-existing label mismatches on the dashboard** (WCAG 2.5.3, axe
   `label-content-name-mismatch`, serious): the Ellie tip button carried
   `aria-label="Ask Ellie for a study tip"` over the visible text "A tip from Ellie ✦", and
   the primary command carried `aria-label="Start Study Session"` over a button whose
   visible text also includes "Continue your adventure". Both accessible names are now the
   visible text. The encourage handler no longer rewrites the label to something the button
   does not say.

## Native clients

Verified in source; not run on a device here.

- **Android** (`QuestNotes.kt`, `QuestViewModel.kt`): the bell sets
  `contentDescription = "Quest notes, N unread"` (or `"Quest notes"` when zero) and
  `stateDescription` `"Open"`/`"Closed"`; the panel is a `Dialog` with
  `usePlatformDefaultWidth = false`, a labelled close action, a per-note
  `"Dismiss <title>"` action and `Clear all`; the tone rail is decorative and the mark icon
  carries `contentDescription = null`. The badge caps at `9+` (`notificationBadgeLabel`).
  No focus trap: the dialog dismisses on outside tap and back.
- **iOS** (`QuestNotes.swift`): the bell sets an accessibility label from the same helper
  ("Quest notes, N unread") and a hint; the sheet is a standard `NavigationStack` sheet with
  a `Close` button, `Clear all`, a per-row `Dismiss <title>` action and a swipe action; rows
  combine their children into one element and expose a `Dismiss` accessibility action.
  Entry/exit motion is the system sheet animation, which SwiftUI already suppresses under
  Reduce Motion.

## Still device-pending

- A VoiceOver pass on iOS and a TalkBack pass on Android with the panel open, a note
  arriving, and the panel dismissed by keyboard/back.
- Contrast measured from a device screenshot rather than the browser rendering.

Neither is a code gap: both are the manual halves of the audit, and they are recorded here
so the ticket is not read as "device-verified".
