# Release notes

Draft copy for the next web/server release. The Android app carries its own version
(`0.3.10`, version code 13) and its own signed-release pipeline; these notes describe the
web and API release, which is deployed from `master`.

## 0.4.0 — Quest Notes

**Quest Notes — one quiet inbox for every device.**

A note now exists only when something changed somewhere else in the account: the week was
funded, evidence was reviewed, a schedule was verified, a reward was redeemed or delivered,
a milestone landed, a birthday event fired. A study session you just recorded never
notifies you. The panel is not a receipt log.

### What is new

- **One inbox, four surfaces.** The server owns the copy, the read state and the clear
  watermark, so clearing a note on the laptop empties it on the phone at the next sync.
  Web and PWA render it live over SSE (with a 30-second poll fallback); Android and iOS read
  it from the first bootstrap frame and re-read on resume.
- **Quiet hours.** Nothing arrives between 21:30 and 07:00 America/New_York. A note
  produced overnight waits for the first morning sync instead of waking a phone.
- **One note per kind per hour.** A burst — three rejected rows at once — becomes one note
  that says how many, not a stack of identical rows.
- **Per-kind opt-out.** Profile & Settings turns a kind off without turning off the event
  behind it: the week is still funded, the evidence is still reviewed, and no note is
  written.
- **iOS panel.** The bell, the unread badge, the sheet, per-note dismiss, `Clear all` and
  tap-to-open routing now exist on all three clients.

### Accessibility

- The panel passes an axe-core 4.14.0 run (WCAG 2.1 AA rulesets) at 1440×900 and 390×844
  with zero violations, in both the banner-stack and panel-open states.
- Under Reduce Motion a banner no longer auto-dismisses; it waits for the reader.
- Closing the panel with Escape returns focus to the bell.
- Two pre-existing dashboard label mismatches were fixed (WCAG 2.5.3).
  Details and the reproduction command: `docs/NOTIFICATIONS-A11Y.md`.

### Not in this release

- **No push notifications.** Out-of-app delivery is a separate decision with its own
  inventory and cost estimate: `docs/NOTIFICATIONS-PUSH.md`. Nothing ships until per-device
  opt-in and quiet hours are enforced for it.
- **No antivirus for uploads, no alerting, no multi-learner support.** The pilot blockers
  are unchanged: `docs/PILOT_READINESS.md`.

### Upgrading

The schema changes are additive and guarded (`PRAGMA table_info` plus `ALTER TABLE`), so an
older binary still runs against the new database. Two columns (`deliver_after`,
`event_count`) and one table (`notification_prefs`) are added on boot. A rollback that
removes them is not reversible without a backup, so take one before the deploy as usual.
