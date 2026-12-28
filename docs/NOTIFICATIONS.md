# Quest Notes — the notification system

Quest Notes is the one place Diploma Quest speaks without being asked. It has to be
quick, quiet and identical everywhere: the same note, the same wording, the same
lifecycle on web, PWA, Android and iOS. This document is both the design contract and
the ticket set. `scripts/create-linear-tickets.mjs` parses the `## DQ-n · Title`
sections below and creates them in Linear, so this file stays the single source of truth.

## Why it looks like this

- **Snappy, not loud.** At most two notes on screen, auto-dismissed after ~6.5s, paused
  while the pointer or keyboard focus is on them. No sound, no modal, no confetti.
- **Subtle by construction.** A note exists only when something changed *somewhere else*
  in the account. A study session the player just recorded never notifies the player.
  The panel never becomes a receipt log.
- **One inbox, many devices.** The server owns the list, the copy and the state. Clients
  render and report back. Clearing on the phone clears the laptop and the tablet.
- **Beautiful, in the existing language.** Pixel borders, parchment ink, one tone rail
  (sky/good/warn/celebrate), hand-drawn SVG marks, Ellie's voice. No new visual system.
- **Straight, then playful.** One sentence per note, under 240 characters. Warm, never
  cute for its own sake, never marketing.

## Contract

| Route | Method | Body | Result |
|---|---|---|---|
| `/api/notifications` | GET | — | `{items, unread, clearedAt, serverTime}` |
| `/api/cheer` | POST | — (master-only; any free-text field is refused) | `{ok, line}` — one tap sends the next prewritten cheer to the player |
| `/api/notifications/stream` | GET | — | SSE, `event: notifications`, same payload |
| `/api/notifications/read` | POST | `{ids?}` | marks read; no ids marks all |
| `/api/notifications/dismiss` | POST | `{id}` or `{ids}` | hides those notes only |
| `/api/notifications/clear` | POST | — | clears the account's inbox |
| `/api/bootstrap` | GET | — | includes `notifications: {items, unread, clearedAt}` |

A note is `{id, kind, title, body, tone, action, created, read, readAt}`. `action` is a
screen name (`quests`, `import`, `shop`, `master`) so every client can route a tap
without inventing its own mapping.

### The clear watermark

`notification_clears.cleared_at` is a per-user timestamp. Clearing writes the watermark
and stamps `dismissed_at` on existing rows. Reads are always filtered by
`dismissed_at IS NULL AND created >= cleared_at`, which means:

- a device that was offline during the clear cannot resurrect an older note;
- a note created after the clear still arrives;
- clear is one write, not a race between concurrent per-row deletes.

### Sync transports

- **Web / PWA:** `EventSource` on `/api/notifications/stream`; falls back to a 30s poll if
  the stream fails; refreshes on `focus` and `visibilitychange`.
- **Android / iOS:** the inbox ships in `/api/bootstrap`, then a re-fetch on resume plus
  a 60s poll while foregrounded. Same payload, no second contract.
- **Offline:** the last payload is shown read-only with a "not synced" hint. Nothing is
  queued client-side; the server remains the only writer.

## Shipped in this change

- `server/notifications.mjs` — server-owned copy for every kind, plus the client view.
- `server/schema.mjs` + `server/notifications-service.mjs` + `server/server.mjs` — inbox schema, watermark, four routes, SSE hub, and the producers
  (`week-funded`, `evidence-accepted`, `evidence-rejected`, `schedule-verified`,
  `schedule-flagged`, `reward-redeemed`, `reward-fulfilled`, `milestone-reached`,
  `birthday-claimed`, `birthday-wish`, `streak-at-risk`, `weekly-goal`, `power-granted`,
  `session-cheer`, `cheer`, plus a `system` escape hatch); the `cheer` line is chosen from
  the server-owned `CHEER_LINES` list, never typed by a client.
- `server/public/notifications.js` — bell, badge, banner stack, panel, SSE client,
  per-user offline cache and read-only "Not synced" state.
- `server/public/sw.js` — app-shell cache so the installed PWA still opens without a
  connection; API and APK requests stay network-only.
- `server/public/style.css` — the Quest Notes block.
- `server/tests/notifications.test.mjs` — copy bounds, per-account isolation, cross-device
  read/dismiss/clear, watermark, SSE first frame, served module.
- `server/tests/pwa-offline.test.mjs` — offline cache, service worker and read-only guards.

## Tickets

## DQ-1 · Server inbox contract and persistence
**Priority:** Urgent
**Estimate:** 3
**State:** Done

The inbox itself: schema, watermark, view model, and the four routes every client shares.

- `notifications` and `notification_clears` tables, created idempotently at boot.
- `notificationView()` normalises rows to the client shape; `action` defaults to `null`.
- `GET /api/notifications`, `POST read`, `POST dismiss`, `POST clear`, `GET stream`.
- `summarize()` includes the inbox so the first frame of any client is already correct.
- Reads are per account: a read on one device is a read on every device.

**Acceptance:** unauthenticated requests get 401; unknown ids are harmless; a clear on
device B is invisible to device A on its next read; a note created after the clear still
arrives; the SSE first frame carries the same payload as the plain endpoint.

## DQ-2 · Event producers and server-owned copy
**Priority:** Urgent
**Estimate:** 3
**State:** Done

Copy is authored once on the server so four clients cannot drift into four voices.

- Kinds: `week-funded`, `evidence-accepted`, `evidence-rejected`, `schedule-verified`,
  `schedule-flagged`, `reward-redeemed`, `reward-fulfilled`, `milestone-reached`,
  `birthday-claimed`, `birthday-wish`, `streak-at-risk`, `weekly-goal`, `power-granted`, `system`.
- Titles ≤ 80 chars, bodies ≤ 240 chars, no emoji, one sentence.
- Tone is semantic (`info`, `good`, `warn`, `celebrate`), never a colour literal.
- Producers fire once per state change and never for the actor's own action.

**Acceptance:** rejecting evidence produces exactly one `evidence-rejected` note for the
player; accepting produces one `evidence-accepted` with the XP that was granted; funding
a week produces one `week-funded`; no producer runs twice for the same row.

## DQ-3 · Web and PWA surface
**Priority:** Urgent
**Estimate:** 5
**State:** Done

- Bell in the Command Center HUD with a single unread count (`9+` past nine).
- Banner stack: max two, 6.5s, pause on hover/focus, tone rail, action link, dismiss.
- Panel: newest first, relative time, per-note dismiss, `Clear all`, "All quiet" empty state.
- Opening the panel marks everything read; Escape and outside-click close it.
- `prefers-reduced-motion` removes entry/exit motion.

**Acceptance:** the badge paints from bootstrap without a second request; a note created on
another device appears without a reload; clearing on a phone empties the desktop panel;
keyboard-only users can open, read, dismiss and clear.

## DQ-4 · PWA offline and installed-app behaviour
**Priority:** Medium
**Estimate:** 3
**State:** Done

The manifest already installs as a standalone app, but there is no service worker. Decide
and implement what an installed app shows when it has no connection.

- Cache the last `/api/notifications` payload in `localStorage` (per user id) and render it
  read-only with a "Not synced" chip while offline.
- On reconnect, replace the cache and suppress banners for notes whose ids were already
  shown in this session (the `dq_notes_seen` set already does this — verify it survives).
- Document why Web Push is deferred to DQ-8 rather than bolted on here.

Web Push stays deferred to DQ-8 on purpose: this ticket only makes the already-installed
app honest when it has no connection. Push needs VAPID keys, subscription storage,
quiet-hours/opt-in policy and a delivery log; adding a half-built `pushManager` path here
would create a second notification contract before DQ-8 decides the real one.

**Acceptance:** airplane mode → app opens, shows the last known notes, no duplicate
banners after reconnect; no unhandled promise rejections in the console.

## DQ-5 · Android native panel
**Priority:** High
**Estimate:** 5
**State:** Done

Parity with web inside the existing single-activity Compose app.

- `QuestApi`: `notifications()`, `readNotifications(ids)`, `dismissNotification(id)`,
  `clearNotifications()`; `HttpURLConnection` + cookie handling untouched.
- `QuestViewModel`: `notifications` mirrors the bootstrap payload, refresh on resume and
  every 60s while `STARTED` (the loop stops at `ON_STOP`, so nothing polls in background).
- `QuestNotes.kt`: bell with unread badge in the top bar, bottom-anchored pixel panel with a
  tone rail per note, per-note dismiss and `Clear all`, "All quiet" empty state.
- `action` routes through the existing `tab` switch (`quests`→Quests, `import`→Records,
  `shop`→Rewards, `master`→Master, `dashboard`/`profile`→Home, `map`→Worlds).

**Acceptance:** a note created on web appears within one sync; clearing on web empties the
Android panel; dismissing on Android removes it on web; no notification when the app is
backgrounded (no push in this ticket); `check_android_sources.py` and unit tests pass.

## DQ-6 · iOS native panel
**Priority:** High
**Estimate:** 5
**State:** Done

Same contract, SwiftUI implementation.

- `QuestAPI`: the four calls, `snake_case` decoding kept verbatim where the server uses it.
- `AppState` / a `@MainActor` store seeded from bootstrap; refresh on `scenePhase == .active`.
- Bell in the HUD, sheet with the note list, swipe or button to dismiss, `Clear all`.
- Honour `accessibilityReduceMotion` for entry/exit.

**Acceptance:** parity with DQ-5; SwiftLint clean; simulator pass recorded in the iOS compile gate run
(`.github/workflows/ios-compile-gate.yml` → Codemagic `ios-simulator`).

## DQ-7 · Quiet-hours, coalescing and per-kind opt-out
**Priority:** Medium
**Estimate:** 5
**State:** Done

The system is quiet by design, but nothing yet prevents a burst (three evidence rows
rejected at once, a master doing a review sweep).

- Server-side coalescing: at most one note per `(user, kind)` per hour; the second event of
  the same kind updates the existing note's body instead of adding a row.
- Per-kind opt-out stored per user (`notification_prefs`), respected at produce time.
- Never notify between 21:30 and 07:00 America/New_York unless the kind is marked urgent
  (currently none are); fold the night's notes into the first morning sync.

**Acceptance:** ten rejected rows in one minute produce one note that says "3 records need
another look"; opting out of `week-funded` stops the note but not the funding; a note
produced at 23:00 is delivered on the next morning sync.

## DQ-8 · System notifications (APNs / FCM / Web Push) spike
**Priority:** Low
**Estimate:** 8
**State:** Done

Out-of-app notifications are the only thing this design deliberately does not do yet. They
need infrastructure that does not exist in this repo, so this is a spike plus a decision.

- Inventory: APNs key (iOS), FCM project (Android), VAPID keys (PWA), device-token table,
  delivery log, and a retry policy.
- Decide the delivery model: system notification mirrors an inbox note, never an
  independent stream. Tapping opens the app on the note's `action` screen.
- Hard requirements before any push ships: opt-in per device, quiet hours, one note per
  kind per hour, and a visible "you are subscribed" state in Profile & Settings.
- Deliverable: `docs/NOTIFICATIONS-PUSH.md` with the decision and a cost/ops estimate.

**Acceptance:** the spike doc is reviewed; no push code merges without opt-in and quiet hours.

## DQ-9 · Accessibility and motion audit
**Priority:** Medium
**Estimate:** 3
**State:** Done

- Verify `role="status"` / `aria-live="polite"` behaviour with VoiceOver and TalkBack.
- Badge label reads "Quest notes, 2 unread" and the bell exposes `aria-expanded`.
- Contrast of the tone rails and gold titles on `#241a3e` against WCAG AA at the rendered
  sizes; fix with the existing palette, not new colours.
- Reduced motion: no translate/fade, no auto-dismiss shorter than 10s.
- Keyboard trap check inside the panel; focus returns to the bell on close.

**Acceptance:** a documented pass on web + both native clients, with the axe results and
the VoiceOver/TalkBack notes attached to this ticket.

## DQ-10 · Docs, telemetry and release notes
**Priority:** Low
**Estimate:** 2
**State:** Done

- Record each client's acceptance evidence here, with the run ID that shows it.
- Counters only, no payloads: notes produced per kind, notes read, notes cleared. Log to
  the existing JSON console lines; never log titles or bodies (they can name a course).
- Release note copy for 0.4.0: "Quest Notes — one quiet inbox for every device."

**Acceptance:** handoff claims match reality; counters appear in the server log with no PII;
release notes drafted.

## DQ-11 · Master cheer
**Priority:** High
**Estimate:** 3
**State:** Done

When the player finishes a focus session, the Game Master gets a one-tap prompt; one tap sends
a prewritten cheer back. There is no free text anywhere: the lines are server-owned, so every
client renders the same voice and the panel never grows a typing field.

- New kinds in `notifications.mjs`: `session-cheer` (master-facing, tone `good`, action `master`,
  fired from `POST /api/focus/complete` naming the preset's minutes) and `cheer` (player-facing,
  tone `celebrate`, action `quests`, body is the chosen line).
- `CHEER_LINES`: the prewritten Ellie-delivered cheer lines, next to the notification copy. The
  rotation is global to the player's cheer history: `POST /api/cheer` sums the `event_count` of
  every `cheer` note already sent to that player and picks `CHEER_LINES[sent % 5]`. The first
  cheer ever sent is line 1; the next one, in any later master session, is line 2, wrapping back
  to line 1 after five. Coalesced cheers still advance the count, because the sum counts events
  rather than notes. Nothing resets per session.
- `POST /api/cheer` (master-only; the player gets 403): accepts no text input — a posted `line`,
  `text`, `message` or `cheer` field is refused with 400 — and replies `{ok, line}`.
- Game Master screen (web): a "Send a cheer" button posts `/api/cheer`, re-fetches bootstrap and
  shows the line that went out; the native master screens wire the same control to the same route.
- Both kinds join `NOTIFICATION_KINDS`, so per-kind opt-out, quiet hours and the one-note-per-kind
  per hour coalescing apply exactly as for every other kind.

**Acceptance:** finishing a session writes one `session-cheer` note to the master's inbox;
`POST /api/cheer` as the player is 403; as the master it sends one `cheer` note whose body is one
of `CHEER_LINES`; a posted line or text field is refused with 400; both kinds appear in the
per-user prefs list.
