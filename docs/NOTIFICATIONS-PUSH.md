# Quest Notes: system notifications (APNs / FCM / Web Push)

Linear: DQ-8 (spike + decision). Written 2026-12-01.

Decision: **system notifications mirror the inbox, and nothing else.** A push is a
transport for a note the server already produced, never a second stream with its own copy,
its own audience or its own timing. Push ships only after per-device opt-in, quiet hours
and the coalescing rule are enforced server-side, and the first surface to get it is
Android (FCM), then the installed PWA (Web Push), then iOS (APNs).

**No push code exists today and none was added by this spike.** This document is the
inventory, the decision and the cost/ops estimate DQ-8 asks for.

## Why mirror and not extend

The inbox already answers "what changed somewhere else in the account", with server-owned
copy, a clear watermark, per-kind opt-out and a quiet window (21:30–07:00 America/New_York).
A push that composed its own sentence would be a second voice, and a push that fired
independently of the inbox would be a second source of truth: dismissing the note on the
laptop would leave a notification on the phone that no longer means anything.

Mirroring also keeps the privacy rule intact. The notification body is the same ≤240
character sentence the panel shows, so the lock screen cannot leak more than the panel
does. Titles and bodies already avoid course names beyond the ones the learner sees in
their own ledger.

## Inventory: what each platform needs

| Platform | Credential | Where it lives | Existing state |
| --- | --- | --- | --- |
| Android | FCM project + service-account JSON | repo `.env` (dotenvx) for CI, `/opt/dq/secrets/` in production | none; `google-services.json` is not in the repo and would not be committed |
| iOS | APNs auth key (`.p8`, key id, team id) | Actions secret for CI, `/opt/dq/secrets/` for the API | none; the App ID is `com.diplomaquest.app` (placeholder for device builds) |
| Web / PWA | VAPID key pair | generated once, private half server-side only | none; the service worker exists but has no `pushManager` path |

Both native clients would also need one new table and one delivery log:

```sql
CREATE TABLE IF NOT EXISTS push_devices(
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK(platform IN ('android','ios','web')),
  token TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  last_error TEXT);
CREATE TABLE IF NOT EXISTS push_deliveries(
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL REFERENCES push_devices(id) ON DELETE CASCADE,
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK(state IN ('pending','sent','failed','dropped')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  updated TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '');
```

`push_devices.token` is the only secret-shaped value; it is a device capability, not a
credential, and it is deleted with the account by the existing deletion runbook (the table
is learner-keyed, so the deletion test's schema sweep will fail until it is added there —
that is the guard working).

## Delivery model

1. A note is produced exactly as it is today (`notifyUser`), including opt-out,
   coalescing and the quiet window. A held note has a `deliver_after` instant.
2. One dispatcher, not one per producer, reads notes whose `deliver_after` has arrived and
   that have not been delivered to a device yet. It writes `push_deliveries` rows and hands
   them to the platform client.
3. Delivery is at-most-once per (device, note). A failed send increments `attempts` and
   retries on a capped backoff; after the cap the row becomes `failed` and the note stays
   in the inbox, which is the fallback that always works.
4. Tapping a notification opens the app on the note's `action` screen, using the same
   action names the web panel already routes (`quests`, `import`, `shop`, `claims`,
   `master`, `map`, `dashboard`, `profile`).

### Hard requirements before any push merges

- **Per-device opt-in.** A device is registered only by an explicit action in
  Profile & Settings, with a visible "you are subscribed on this device" state and a
  one-tap unsubscribe that deletes the token server-side.
- **Quiet hours.** The existing window applies to pushes as well; a note produced at 23:00
  is not pushed at 23:00 because it does not exist as a visible note until 07:00.
- **One note per kind per hour.** Already enforced by coalescing; the dispatcher must not
  re-push the coalesced note on every event, so `push_deliveries` is keyed on the note id
  and the row's `updated` time gates a re-push.
- **No payload beyond the note.** No XP totals, no course names that are not already in the
  note body, no learner name.

## Cost and operations estimate

| Item | Cost | Notes |
| --- | --- | --- |
| FCM | $0 | no per-message charge |
| APNs | $0 | included in the Apple Developer program already required for TestFlight |
| Web Push | $0 | VAPID is self-generated; the browser vendor's push service is free |
| Dispatcher | ~0 | one interval in the existing Node process; no new host |
| Token storage | ~0 | a few hundred bytes per device in the existing SQLite file |
| Support | low | the failure mode is "no push, inbox still correct", which is the current state |

Operational risks worth naming before it ships:

- **Token churn.** Uninstalls and reinstalls mint new tokens; without pruning,
  `push_devices` grows and every send pays for dead tokens. FCM/APNs both report
  `UNREGISTERED`/`BadDeviceToken`, which must delete the row rather than retry.
- **Silent failure.** A misconfigured key fails only at send time. The delivery log is the
  only way to notice, so `failed` rows need to be visible in `dq-public-health` or a log
  line, not just in the table.
- **Store rules.** iOS requires a user-visible notification purpose; an app that asks for
  permission on first launch without context is a review risk. Opt-in lives behind
  Settings for that reason.
- **The privacy notice.** A push leaves the account's data on the lock screen. That is a
  data-category change recorded in `docs/STUDENT_RECORDS.md`, not only an engineering one.

## Sequencing

1. Android + FCM: the client already polls on resume, so the panel is the fallback.
2. PWA + Web Push: needs a subscription route and a `push` handler in `sw.js`.
3. iOS + APNs: the last, because the signing identity is still the committed placeholder
   for device builds and a push-enabled entitlement must not be added before that is
   resolved.

## Out of scope

- A second notification centre, badges on the app icon, or per-device mute of individual
  notes. All three are inbox features and belong in the panel.
- Any push from a producer directly. Producers write notes; only the dispatcher pushes.
