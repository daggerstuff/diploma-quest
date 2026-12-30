# Release notes

Release notes for the 0.6.0 release from `master`. The Android app carries the
same version (`0.6.0`, version code 21) through the signed-release pipeline; the iOS client
ships `0.6.0` (build 10) as an unsigned sideload IPA. Artifact run ids and hashes belong in
`deployment/release-request.txt` once the release is requested.

## 0.6.0 — New Year Mode, arcade evolution and deployment parity

**The Christmas seasonal skin is replaced by a server-owned New Year Mode focused on one small self-improvement step at a time, and every deployment style is documented and version-aligned on one page.**

- **New Year Mode.** `server/newyear.mjs` runs December 26 through January 7 in America/New_York with an `eve` countdown phase before January 1 and a `celebration` phase after it; the countdown target is New York midnight on January 1. `/api/bootstrap`, `/api/newyear` and the public `/api/countdown` carry the active status, phase, target instant, greeting, tagline, hints and days left; `POST /api/newyear/promise` opens one daily **Ellie's New Year's Promise** with a deterministic self-improvement prompt and XP/arcade-coin reward (New Year's Day is the larger fixed 50 XP / 10 arcade-coin gift). Opening 12 promises unlocks the **New Year's Resolve** title (`title-resolve`) and **Midnight Fireworks** frame (`frame-fireworks`); the weekly arcade allowance is respected and study coins are never minted. The legacy `christmas_crackers` table stays for existing databases and account purge/export; active play uses `newyear_promises`. Gear earned in the retired Christmas Mode (`title-festive`, `frame-frost`) carries over to the New Year pair on the next boot, in both the grant ledger and the equipped loadout.
- **One visual language.** Web, the app shell and lock PWAs, Android, iOS and `quest-to-the-cap` share the New Year's Eve palette (midnight indigo, gold, sky, plum, cream), a generated confetti/starlight pattern tile and six New Year Ellie poses that preserve each canonical pose and her gold bow while adding a star headband and confetti. Web and Android share the six WebPs and `newyear-pattern.webp` byte-for-byte; iOS carries the welcome pose and pattern imagesets. Copy stays warm and personal, with self-improvement prompts and hints; pattern drift is disabled under `prefers-reduced-motion: reduce`.
- **PWA and lock parity.** The app shell bumps to `dq-shell-v11` and the lock PWA to `dq-lock-v5`, precaching the New Year art so both open offline with the seasonal skin. The lock PWA also reads a pre-rename cached `christmas` key for one release, so an offline boot from a `dq-lock-v4` payload keeps the New Year skin. `lock.pixelthis.app` (`quest-to-the-cap`) mirrors the Dec 26–Jan 7 window, palette, pattern, New Year welcome art and wallpaper export.
- **Deployment parity.** Production, staging and another-host docs now share Ubuntu 26.04 LTS (`ubuntu-2604-lts-amd64`), the `api` + `clamav` + `caddy` compose stack, the full `deployment/.env.example` contract and the `deployment_quest-data` volume. The lock section matches the Cloudflare Workers custom domain (`quest-to-the-cap`) rather than a Caddy vhost; `dq-ops.py` and compose comments no longer describe a lock vhost. `scripts/check_docs_truth.py` enforces release-version parity across web/API, Android, iOS app+widget, README/AGENTS/release notes and service-worker caches, plus compose/env, Ubuntu-image and lock-architecture parity.
- **Arcade evolution (since 0.5.2).** The M1–M5 Ellie's Arcade work (retention/streak surfacing, guided journey, unified casino, celebration layer and related docs/tests) is included in this release.
- **Version parity.** Web/API (`0.6.0`, code `21`), Android (`0.6.0`, versionCode `21`), iOS (`0.6.0`, build `10`), `dq-shell-v11`, `dq-lock-v5`.

## 0.5.2 — One casino, one machine

**Ellie's Slots replaces the raid/dig camp loop and the separate High Roller page with one 5x3, 20-line machine on the server, web, Android and iOS. Christmas Ellie loses the bow that clashed with her Santa hat.**

- **Server.** `/api/casino/spin` and `/api/casino/buy` are the single casino contract: ticket spins (earned by studying, free, paid from a 60-coin weekly allowance in the New York week, doubled by the Vault-surge power) and arcade-coin bets at 1/2/5/10 per line, 1–20 lines, uncapped. 3+ stars anywhere award 10 tickets. Raids, digs, gamble doubles, rival camps, shields, camp collection and the 3x3 cabinet are gone; the World Boss stays (Game Master funded, one ticket per strike). Retired High Roller free spins carry into tickets 1:1 once at boot.
- **Web.** `arcade.js` renders the one cabinet (ticket button, bet/lines, weekly allowance meter, vault, boss card); the raid CSS and screens are removed. The app shell bumps to `dq-shell-v10` and the lock PWA to `dq-lock-v4` for the redrawn Christmas art.
- **Android.** `ArcadeScreen.kt` and `ArcadeTheme.kt` replace `SlotsScreen`, `HighRollerScreen`, `ArcadeScene`, `ArcadePresentation` and `ArcadeModels`; `CasinoJourneyTest` drives the journey across five viewport and font profiles, and the plaque row no longer collapses the deck at large text.
- **iOS.** `SlotsView.swift` is the unified machine (same chrome, both spin buttons, plaques, vault meter); `HighRollerView.swift` is gone and `Models.swift`/`QuestAPI.swift` follow the unified `/api/casino/spin` contract.
- **Christmas Ellie.** All six Christmas sprites are redrawn without the gold bow, keeping the Santa hat and outfit; web and Android WebP bytes stay identical and the iOS welcome imageset is regenerated from the new welcome sprite.
- **Lock site.** `lock.pixelthis.app` (`quest-to-the-cap` `d96d749`) serves the same bowless Christmas welcome sprite.
- **Version parity.** Web/API (`0.5.2`, code `20`), Android (`0.5.2`, versionCode `20`), iOS (`0.5.2`, build `9`), `dq-shell-v10`, `dq-lock-v4`.

## 0.5.1 — Visual audit fixes everywhere

**Accessibility, layout and polish across every surface after a full UI audit (two passes: automated checks plus a rendered look at every page, plus native source audits).**

- **Web.** Every flagged control now meets a 44px hit target: the landing CTAs and footer legal links, the privacy/terms buttons and inline prose links, the iOS install link and `.btn.small` on phones. The base button is inline-flex with a 44px floor; a new `.btn[hidden]` guard keeps hidden buttons hidden; inline prose links use a hit-slop utility.
- **iOS.** Contrast on the primary violet CTAs (ink on violet); the countdown no longer claims a live zero before the server answers (placeholder, SYNCING, then LIVE; OFFLINE with retry on failure); the draft editor scrolls so its action row is reachable with the keyboard and in landscape; Birthday/Treasure/Onboarding no longer clip in landscape; bell and the arcade lever are 44pt targets (the lever also taps to spin and dims when spins are unavailable); Dynamic Type scaling on display text; consent toggles flip optimistically and serialize per category; the shared snow layer no longer sits on top of card text; consent and Forms use the dark theme; widget and Live Activity no longer double-print the date, the medium widget has its own layout, and the compact island carries the live timer.
- **Android.** The HUD yields the wordmark line on narrow screens so Server and Sync stay reachable; the phone tab bar is four tabs plus a More overflow (Rewards, Records) and Game Masters keep all five; the toast dialog no longer stacks on the level-up dialog and no longer says "Quest updated" for unrelated messages; the XP bar label is legible at any fill; jackpot plaques are hidden above the 1.25 font scale so the machine stays on screen (a compact strip is the planned follow-up); reward claims render catalog names instead of raw ids; workspace loading/error/ready states are distinguished; Game Master dialogs scroll and use the app container color; bell and note-dismiss are 44dp; hero picker chips show the avatar art.
- **Lock site.** `lock.pixelthis.app` buttons are 44px and the phone-mock battery pill no longer overflows (deployed as quest-to-the-cap `e68d8e1`).
- **Arcade raid prize.** The drawn chest is the collect button (TAP TO BANK) while the loot is unbanked, and the raid board and dig tiles are sized so the raid screen fits a phone viewport without page scrolling.
- **Release integrity.** The Android source gate now asserts every `tabIcon` call site is decorative rather than expecting exactly two; the player journey test opens the More menu for overflow destinations.
- **Version parity.** Web/API (`0.5.1`, code `19`), Android (`0.5.1`, versionCode `19`), iOS (`0.5.1`, build `8`), `dq-shell-v9`.

## 0.5.0 — Christmas Mode and Ellie's Christmas Cracker

**Christmas Mode arrives across the server, web, PWAs, Android and iOS with one server-owned season.**

- **Server-owned season.** `server/christmas.mjs` runs December 1 through January 6 in America/New_York; January dates stay with the December season year. `/api/bootstrap`, `/api/christmas` and the public `/api/countdown` expose the active status, copy, hints and days left. The device clock never decides whether the season is on.
- **Ellie's Christmas Cracker.** One cracker per New York day gives a deterministic XP and arcade-coin surprise, with a larger fixed gift on Christmas Day. Rewards respect the weekly arcade allowance and never mint study coins. Opening 12 in a season unlocks the permanent Christmas Spirit title and Frosted Holly frame; the Game Master sees the season but has no cracker.
- **One visual language across clients.** Web, the app shell and lock PWAs, Android and iOS add a subtle snow-pattern tile, evergreen and berry accents, seasonal copy and Santa-hat Ellie art. Web and Android share the six Christmas WebPs and snow tile byte-for-byte; iOS carries the welcome pose and snow tile in its asset catalog. Snow drift respects `prefers-reduced-motion`.
- **PWA releases.** The app shell bumps to `dq-shell-v8` and the lock PWA to `dq-lock-v3`, precaching the Christmas art so both open offline with the seasonal skin.
- **Lock page parity.** `lock.pixelthis.app` (`quest-to-the-cap`, submodule `c7f83f3`) mirrors the seasonal skin with the snow tile, evergreen/berry backdrop, Santa-hat Ellie and Christmas wallpaper export.
- **Version parity.** Web/API (`0.5.0`, code `18`), Android (`0.5.0`, versionCode `18`), and iOS (`0.5.0`, build `7`) move together so every surface's update banner and release metadata stay aligned.

## 0.4.3 — Lockscreen & casino parity across all surfaces

**Web, PWAs, Android, iOS, and the lock page now share the same Lockscreen nocturnal-glass craft and tactile casino feel.**

- **Lockscreen & PWA polish.** All web views (`/privacy`, `/terms`, `/ios`, onboarding, rewards, and dashboard), Android Compose cards/widgets, iOS SwiftUI views/Live Activity, and `lock.pixelthis.app` (`quest-to-the-cap`, self-hosted fonts & favicon) share the OLED `#080612` ground, frosted glass surfaces, gold gradient actions, and mint-to-gold progress bars. The app shell service worker bumps to `dq-shell-v7`.
- **Ellie's Arcade & High Roller parity.** Every client features Pig UP-inspired `GRAND`/`MAJOR`/`MINOR`/`MINI` prize plaques powered by the server `paytable`, fever lighting, staggered reel anticipation & stops, swipe/lever spin, live `nextSpinInSec` spin-refill countdown with auto-refresh across web, Android and iOS, tactile audio/haptic cues, and recent-turn results strips.
- **Version parity.** Web/API (`0.4.3`, code `17`), Android (`0.4.3`, versionCode `17`), and iOS (`0.4.3`, build `6`) move together so every surface's update banner and release metadata stay aligned.

## 0.4.2 — Lock theme across the clients

**The web client, both PWAs and the Android app now carry the lock page's design language.**

- **One visual language.** The dashboard, landing and auth, and every screen share the lock
  page's OLED ambient room (radial glows, a masked skyline and grain), frosted-glass cards with
  1px light borders, pill chrome, Outfit and Plus Jakarta Sans with Press Start 2P kept for
  labels, gold gradient primary buttons and mint-to-gold progress.
- **The dashboard countdown.** The dashboard gains the lock-style live countdown card. It reads
  the server's target and rolls the day at New York midnight with the clock, and it keeps the
  half credit a 0.5-credit course earns.
- **Panels no longer clip.** The dashboard's nine-slice panels had been painting the frame's
  inner lines over their own copy; the frame is now a slim 8px accent around the glass face.
- **Offline is complete.** Both service workers carry a new release: the app shell precaches the
  command-center near depth layer the hero renders, and the lock page precaches its fonts, crest
  and room scene so it opens fully offline. Installed clients refresh on their next visit.
- **iOS is in the tree.** The SwiftUI client carries the same palette, bundled fonts, ambient
  room, glass panels and countdown card; it ships when the next sideload IPA is cut.
- The web and API release marker moves to `0.4.2` (version code 16) so the in-app update notice
  and the version chip agree. The iOS sideload build moves to `0.4.2` (build 5) with the same theme.

## 0.4.1 — Android Profile & Settings

**The Android client now carries the same privacy controls as the web.**

- **Export and delete.** Profile & Settings has **Export my data** — the same zip the web
  produces, with `export.json` and the evidence bytes — and **Delete my account**, which
  requires the password and the typed word.
- **Consent and policy.** The policy acceptance and the per-kind consent are visible and
  editable on the phone; the coursework consent gates drafts and the workspace.
- **Sign out.** Sign-out moved off the Home screen into Profile & Settings, so the
  account actions live on one screen; the phone and the web share the consent, export,
  deletion and policy endpoints.
- The web and API release marker moves to `0.4.1` (version code 15) so the in-app update
  notice and the version chip agree. The iOS sideload build remains `0.4.0` (build 4).

## 0.4.0 — Pilot hardening and learner rights

**0.4.0 is the pilot-hardening release.** It closes the safety and privacy blockers that
stood between the game and an outside learner, brings every client to the same consent and
session behaviour, and makes a release verifiable end to end.

### Privacy and learner rights

- **Privacy notice, terms and consent.** `/privacy` and `/terms` are served pages at
  version 1. Registration requires `acceptPolicy: true`, the acceptance is recorded with
  its version in `policy_acceptance`, and bootstrap and `GET /api/policy` expose it.
  `POST /api/policy/accept` re-records it for an existing account after a revision. The web
  signup form, Android Join and the iOS toggle all ask before an account exists.
- **Export and delete.** Profile & Settings has **Export my data** — one zip with
  `export.json` (account, progress, ledger, notes, drafts, consent, evidence metadata) plus
  the evidence bytes — and **Delete my account**, which requires the password and the typed
  word, purges every learner row in the documented order, removes the evidence files and
  revokes the session.
- **Password change.** Players can change their password from Profile & Settings; the
  current session stays and every other session is revoked. The operator keeps a documented
  reset path in `deployment/gcp/README.md`.
- **Coursework consent.** Drafts and the workspace are gated on the `coursework` consent on
  web, Android and iOS; withdrawing it never traps stored work.

### Safety and operations

- **Evidence uploads are scanned before they are stored.** A `clamav/clamav:stable`
  sidecar speaks clamd INSTREAM; a flagged file is refused with 422 and an unreachable
  scanner refuses the upload with 503 rather than storing it unscanned.
- **Alerting.** `dq-watchdog` checks the public routes, the last backup, container state and
  disk every 15 minutes on the host; `dq-uptime` probes the origin and certificate from
  outside every six hours and treats a Cloudflare challenge as edge-up rather than a
  failure; `dq-runner-watchdog` checks every 15 minutes from a hosted runner that each
  release label has an online runner. Each opens and closes one issue per area on failure
  and recovery.
- **Backups fail closed and are proven.** SQLite is staged with the online backup API, the
  copy is integrity-checked, a partial WAL checkpoint aborts, and a weekly restore drill
  restores the newest archive and checks a row count. The off-box target moved to SFTP and a
  second copy goes to Cloudflare R2; the two legs run independently.
- **Edge rules.** `quest.pixelthis.app` is behind Cloudflare with TLS Full (strict), a
  custom ruleset for scanner paths and empty User-Agents on `/api`, a per-IP rate limit and
  Bot Fight Mode. The in-memory limiter stays as the per-account guard.
- **First-run setup token.** Initializing a fresh deployment requires the operator setup
  token, and the login path no longer leaks whether a username exists through timing.

### Quest Notes

**Quest Notes — one quiet inbox for every device.**

A note now exists only when something changed somewhere else in the account: the week was
funded, evidence was reviewed, a schedule was verified, a reward was redeemed or delivered,
a milestone landed, a birthday event fired. A study session you just recorded never
notifies you. The panel is not a receipt log.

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

### USCI connected learning

- **A replaceable read-only source layer.** The bridge normalizes exported records,
  classifies the result (`ok`, `edited`, `partial`, `empty`, `stale`, `unauthorized`,
  `expired`, `rate_limited`), refuses an older or shrunken batch unless the operator accepts
  it, and writes one audit row per attempt. There is no live USCI read and no submission.
- **A coursework workspace with manual handoff.** Curriculum, the pasted schedule copy,
  module checkpoints and lesson drafts join in one workspace; the portal link is
  HTTPS-origin-only and the handoff stays manual.
- **Drafts on every client.** Revision-checked autosave, discard tombstones, byte budgets
  and cross-device checkpoints, gated on coursework consent.
- **Cross-system reconciliation** for the USCI workspace, with idempotent re-application and
  an explicit conflict policy.

### Clients

- **Android.** Focus sessions survive process death and are restored on relaunch; every
  player surface clears on logout, a 401 or a server switch; recorded arcade actions are
  tracked. The server, web client and Android view model are split into focused modules
  without changing the API contract.
- **Web.** The version chip, navigation, progress and profile defects are fixed, and the
  shell's atmosphere follows the lock page while keeping the pixel base.
- **iOS.** `0.4.0` (build 4) ships as an unsigned sideload IPA through `/ios`,
  `/altstore.json` and `/ipa/`. It adds loading, offline and 401 states, the accessibility
  pass (contrast, touch targets, VoiceOver actions), draft autosave that flushes pending
  saves and confirms discard, the Quest Notes panel (bell, unread badge, sheet, dismiss,
  `Clear all`, tap-to-open), and an update prompt that reads `/api/ios-release`, compares
  its `build` to `CFBundleVersion`, and opens the iOS install guide instead of the Android
  APK.

### Release integrity

- Publication is gated on an APK↔server registration contract check, so an APK that cannot
  register against the server that will serve it is refused.
- The signed release manifest is bound with a keyless cosign signature to the workflow run
  that built it; the publisher verifies that bundle before trusting any field.
- The exact-commit emulator gate runs on a hosted runner, so a deploy host that is down
  cannot block a release.

### Accessibility

- The Quest Notes panel passes an axe-core 4.14.0 run (WCAG 2.1 AA rulesets) at 1440×900
  and 390×844 with zero violations, in both the banner-stack and panel-open states.
- Under Reduce Motion a banner no longer auto-dismisses; it waits for the reader.
- Closing the panel with Escape returns focus to the bell.
- Two pre-existing dashboard label mismatches were fixed (WCAG 2.5.3).
  Details and the reproduction command: `docs/NOTIFICATIONS-A11Y.md`.

### Not in this release

- **No push notifications.** Out-of-app delivery is a separate decision with its own
  inventory and cost estimate: `docs/NOTIFICATIONS-PUSH.md`. Nothing ships until per-device
  opt-in and quiet hours are enforced for it.
- **No multi-learner tenancy, data-processing terms, MFA/account recovery or external
  penetration test.** These remain the open pilot blockers: `docs/PILOT_READINESS.md`.

### Upgrading

The schema changes are additive and guarded (`CREATE TABLE IF NOT EXISTS`, `PRAGMA
table_info` plus `ALTER TABLE`), so an older binary still runs against the new database.
Since 0.3.10 the boot adds `policy_acceptance`, `consents`, `coursework_drafts`,
`coursework_checkpoints`, `usci_syncs`, `ext_records` and `ext_links`, plus the
`deliver_after`/`event_count` notification columns and the checkpoint `revision` column. A
rollback that removes them is not reversible without a backup, so take one before the
deploy as usual.
