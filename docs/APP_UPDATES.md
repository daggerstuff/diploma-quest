# Android update notices

Android 0.3.6 (version code 9) checks for a newer published APK on app resume
and every five minutes while open. An update banner opens the signed APK in
the browser for installation. The installed app's version code is compared
with `/api/app-release`; equal or older releases are ignored.

Starting with 0.3.7 (version code 10), update checks are enabled by default,
including on upgrades from 0.3.6. The app automatically requests notification
permission once after sign-in and onboarding. Android requires the player's
consent to show notifications; **Server > Notification settings** opens the
system settings if permission was declined. Foreground banners remain active.
The app schedules an hourly network check through WorkManager. Android may defer
background work to save power. Each newer version produces one notification;
opening it starts the same download flow. Installation remains a user action.
Versions before 0.3.6 need one manual update to gain this capability.

The signed release workflow reads the version from the signed APK. After
exact-commit emulator verification, certificate pinning, artifact provenance,
and public byte verification, the publisher writes `public/apk/release.json`
atomically. This generated file is ignored by Git. The API announces only
validated metadata whose immutable APK file exists; unpublished builds are
not advertised. No account session or school access is needed for this check.

# iOS sideload releases

The iOS client checks `/api/ios-release`, compares the remote `build` to `CFBundleVersion`,
and opens `/ios` when a newer build is published; it never offers the Android APK.

There is no App Store listing. `ios/release/unsigned-ipa.sh` on a Mac, or the Codemagic
`ios-unsigned-ipa` workflow, produces an unsigned `.ipa` plus the `release.json` that describes
it. Copying both into the publish directory makes `/altstore.json`, `/ios` and
`/ipa/diploma-quest-latest.ipa` offer the build to SideStore, AltStore and TrollStore, which
re-sign it on the phone with the installer's own Apple ID. As with the APK, the server announces
only metadata whose archive agrees on version, build, commit, size and SHA-256; unpublished or
mismatched builds are withdrawn instead of advertised. Runbook: `docs/IOS_SIDELOAD.md`.

# Lock screen countdown

`lock.pixelthis.app` is a Cloudflare Workers custom domain for the static `quest-to-the-cap`
landing and wallpaper-export page (the submodule), not the API host. The target date lives on
the server (`/api/countdown` on `quest.pixelthis.app`), and four clients read it: the
installable `/lock/` page on the quest host (ticks every second, survives offline through a
service worker), the Android `Quest countdown` widget (re-renders at local midnight from an
AlarmManager wake plus a WorkManager sync), the iOS WidgetKit widget, and an iOS Live Activity
with a Dynamic Island card. Changing
`DQ_COUNTDOWN_TARGET`/`DQ_COUNTDOWN_TITLE`/`DQ_COUNTDOWN_TIME_ZONE` and recreating the api container
(`docker compose up -d api`, not `restart`, which keeps the old environment) moves
every surface at once; no client release is involved. `/api/countdown.png` still renders the
card server-side for the one case a still image is unavoidable — a daily Shortcuts automation
that fetches it and re-sets the wallpaper, which is why the page hands out a URL instead of a
file. The old `docs/lockscreen-prototype.html` export is retired and must not be redeployed.

Each surface is verified where it can actually run. `npm test` covers the payload and the HTTP
surfaces, and one of those tests reads the field names back out of `QuestCountdownWidget.kt` and
`Models/Countdown.swift`, so renaming a key fails on Linux instead of leaving a blank widget on a
phone. The widget itself is covered by `CountdownWidgetTest` in the instrumented suite: it inflates
the RemoteViews at the size the provider declares, draws them, and asserts the rendered day count,
the zero padding, that nothing is ellipsized or pushed outside the frame, and that the digits
really painted — then leaves PNG captures that the emulator workflow uploads as
`widget-captures`. `ios/qa/check_ios_project.py` fails if the app target stops depending on or
embedding `DiplomaQuestWidget.appex`, because a build that never compiles the extension still
reports success. Compiling the Swift itself happens only on macOS, so `.github/workflows/ios-compile-gate.yml`
starts Codemagic's `ios-simulator` through the API for the commit under test and fails unless that
build finished green — the compile is no longer a step somebody has to remember to start in the
Codemagic UI. That gate needs a repository secret, `CODEMAGIC_API_TOKEN` (a Codemagic personal API
token with `apps` scope), and `CODEMAGIC_APP_ID` only to override the app; without the token it
fails with the setup steps instead of passing, because a compile gate that greens itself without
compiling is the same bug the checks above were written to catch. The reference captures of the
Android widget are in `docs/lock-widget/`.

# Birthday present

The relocated Android and web Easter egg awards a birthday wish voucher with
no coin cost or fixed cash value. The server records one claim per player for
this present, even after repeated requests, and keeps it in reward history.
The wish is entirely Tailer's choice. After claiming the voucher, she can
write and save her wish in Rewards, and change it until fulfillment. Her Game
Master sees her saved choice and fulfills it through pending-claims controls.
Existing vouchers gain the choice field without issuing a second present.
The birthday hint schedule remains based on America/New_York.
