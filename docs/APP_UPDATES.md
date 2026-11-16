# Android update notices

Android 0.3.6 (version code 9) checks for a newer published APK on app resume
and every five minutes while open. An update banner opens the signed APK in
the browser for installation. The installed app's version code is compared
with `/api/app-release`; equal or older releases are ignored.

In **Server**, choose **Enable update alerts** and allow Android notifications.
This schedules an hourly network check through WorkManager. Android may defer
background work to save power. Each newer version produces one notification;
opening it starts the same download flow. Installation remains a user action.
Versions before 0.3.6 need one manual update to gain this capability.

The signed release workflow reads the version from the signed APK. After
exact-commit emulator verification, certificate pinning, artifact provenance,
and public byte verification, the publisher writes `public/apk/release.json`
atomically. This generated file is ignored by Git. The API announces only
validated metadata whose immutable APK file exists; unpublished builds are
not advertised. No account session or school access is needed for this check.

# Birthday present

The relocated Android and web Easter egg awards a birthday wish voucher with
no coin cost or fixed cash value. The server records one claim per player for
this present, even after repeated requests, and keeps it in reward history.
The Game Master fulfills it through the existing pending-claims controls.
The birthday hint schedule remains based on America/New_York.
