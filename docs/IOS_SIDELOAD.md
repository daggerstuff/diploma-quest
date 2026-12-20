# iOS test builds through a sideload market

Apple only installs an app whose binary carries a signature from an account the device trusts.
There is no App Store listing and no paid Apple Developer membership for this project, so the
iOS client ships **unsigned** and a sideload market re-signs it on the phone with the player's
own free Apple ID. That is the whole route: build unsigned, publish the archive, let the market
sign it.

## Which market

| Market | Refresh | Computer needed | Notes |
|--------|---------|-----------------|-------|
| **SideStore** (recommended) | automatic, every 7 days, over its own VPN | only once, to install SideStore itself | open source, no paid account, reads the same source file as AltStore |
| AltStore Classic | automatic while AltServer runs on a computer on the same Wi-Fi | yes, stays in the loop | the original; fine if AltServer already runs |
| TrollStore | never expires | only once | permanent installs, but only on iOS 14.0–17.0 and only via a supported exploit |

SideStore is the default recommendation because nothing has to keep running on a computer and
no certificate has to be bought. Do not use "signing services" (ESign, Scarlet, certificate
shops): they install with somebody else's shared certificate, Apple revokes those regularly, and
the service can see everything typed into the app.

A free Apple ID allows three sideloaded apps, ten new app IDs per week, and a seven-day
signature. SideStore refreshes the signature itself; if the phone stays off its VPN for more
than a week the app stops launching until it is refreshed again.

## What this repository publishes

| Surface | Purpose |
|---------|---------|
| `GET /ios` | the install guide: market comparison, source address, copy button, published build |
| `GET /altstore.json` | AltStore-compatible source JSON read by SideStore and AltStore (TrollStore does not read source feeds; see below) |
| `GET /ipa/diploma-quest-latest.ipa` | the direct download TrollStore and manual installs use |
| `GET /api/ios-release` | the same release metadata as JSON, anonymous, for the page and for checks |
| `GET /ipa/diploma-quest-<version>-<commit>.ipa` | the unsigned archive itself |
| `GET /ipa/diploma-quest-latest.ipa` | redirect to whichever build is published |

Nothing is advertised until the archive and its `release.json` agree on version, build, commit,
size and SHA-256; a mismatch makes the source list no app rather than a broken download.

## Build

Either start the `ios-unsigned-ipa` workflow in Codemagic (app `6b229e80ba2ba6a5dd5529e0`, mac_mini_m2, started from the UI on purpose — the owner owns that account, so nothing triggers it automatically), or on any Mac with Xcode:

```bash
ios/release/unsigned-ipa.sh
```

Both run `CODE_SIGNING_ALLOWED=NO`, so no team, certificate or provisioning profile is involved.
The script stages `Payload/DiplomaQuest.app`, zips it with `ditto`, and writes `release.json`
with the version, build number, full commit, byte size and SHA-256 it just measured. It refuses
to continue if the bundle lost its executable, its privacy manifest or its icon catalog.

The Swift side can be checked without a Mac: `ios/qa/swift_check.sh` (run by
`.github/workflows/native-lint.yml` with the pinned Swift 6.4.2 toolchain) parses every source and
type-checks the Foundation-only layer, which includes the origin rules — the device default and
its HTTPS check — that a sideloaded build opens with. It is a pre-filter, not an Xcode build.

The XCTest that guards that default (`testDeviceDefaultIsTheDeployedHTTPSOrigin`) lives in
`ios-simulator`, not in `ios-unsigned-ipa`: the unsigned run only proves the app compiles and
packs. `ios-simulator` is started automatically by `.github/workflows/ios-compile-gate.yml`
whenever `ios/**` or `codemagic.yaml` changes, and that workflow fails unless the build finished
green for the commit under test. It needs the repository secret `CODEMAGIC_API_TOKEN`; until that
exists the gate fails loudly with the setup steps, because an iOS change nobody compiled must not
look verified. `ios-unsigned-ipa` stays manual on purpose: it publishes an archive.

Bump `CFBundleShortVersionString` and `CFBundleVersion` in
`ios/DiplomaQuest/Resources/Info.plist` before a new release; markets compare versions, and a
build number that does not move is not offered as an update. The app's own update banner reads
`/api/ios-release` and compares `build` to `CFBundleVersion`; when the remote build is newer it
links to `/ios`, so the prompt never offers the Android APK.

## Publish

Copy the two files into the directory the server reads (`server/public/ipa` by default, or
`DQ_IPA_DIR`). On the VPS that directory is bind-mounted into the container, so no restart and
no rebuild is needed:

```bash
# on the VPS, as the dq-runner account that publishes the APK
install -m 644 dist/ios/*.ipa dist/ios/release.json /opt/dq/app/repo/server/public/ipa/

# or from a workstation, when SSH as that account is enabled on the host
scp dist/ios/*.ipa dist/ios/release.json <host>:/opt/dq/app/repo/server/public/ipa/

curl -fsS https://quest.pixelthis.app/api/ios-release
curl -fsS https://quest.pixelthis.app/altstore.json | head -c 400
```

The directory does not exist in a fresh clone (git cannot track an empty one), so the deploy
helper creates it and hands it to `dq-runner` before Compose starts the API. Without that step
Docker would create the mountpoint as `root:root` and the publisher could not write into it. If
the copy is ever refused with a permission error the directory drifted; repair it and copy again:

```bash
sudo -n /usr/bin/python3 /opt/dq/bin/dq-ops.py repair_permissions
```

Publishing before the first deploy of this change fails for the same reason, so deploy first,
then copy.

Verify before telling anyone to install:

```bash
python3 ios/qa/check_ios_release.py server/public/ipa
```

It repeats the server's checks (metadata agreement, SHA-256, size) and additionally inspects the
archive layout: every entry has to live under `Payload/DiplomaQuest.app/`, and the executable,
`Info.plist` and `PrivacyInfo.xcprivacy` have to be there.

The source advertises one app, keyed by its bundle identifier, so publishing a build with a
different identifier replaces that entry: phones that installed the old identifier stop being
offered updates from this source and have to install the new app from it. `unsigned-ipa.sh`
therefore refuses a team-owned identifier unless `DQ_IOS_BUNDLE_CHANGE=1` records that the switch
is deliberate.

## Install

### SideStore or AltStore

1. Install SideStore on the iPhone once, following its own setup (it needs a computer and a
   free Apple ID exactly once).
2. In SideStore: **Sources → + →** paste `https://quest.pixelthis.app/altstore.json`, or open
   `https://quest.pixelthis.app/ios` in Safari and use the buttons there.
3. Install **Diploma Quest** from that source. The market signs it with the Apple ID already in
   SideStore.

### TrollStore

TrollStore does not read AltStore source feeds. Open
<https://quest.pixelthis.app/ios> and use **Download the .ipa** (or open
https://quest.pixelthis.app/ipa/diploma-quest-latest.ipa directly), then share the file to TrollStore.
There is no source to add; the direct link is the whole flow.

### First launch, whichever market installed it

4. Open the app. The device default server is `https://quest.pixelthis.app`; if the phone has an
   older build stored in Settings, set the origin there and press **Save and test connection**.
5. Sign in with the account the Game Master created. A physical iPhone refuses plain HTTP on
   purpose, so the origin has to stay `https`.

## Failure modes worth knowing

- **"Unable to Verify App"** — the seven-day signature lapsed; open SideStore and refresh.
- **The app opens then closes immediately** — the certificate was revoked (shared or abused
  certificate) or the free Apple ID hit its app-ID limit for the week.
- **The source shows no app** — `release.json` and the archive disagree; re-run the checker.
- **The download opens a text page** — the source was fetched over a plain-HTTP origin that the
  server refused to advertise; set `DQ_PUBLIC_ORIGIN=https://quest.pixelthis.app` and reload.
- **TrollStore refuses the file** — the phone is outside iOS 14.0–17.0 or the exploit is not
  installed; use SideStore instead.

## Withdraw a build

Delete `release.json` from the publish directory. The source immediately advertises nothing,
the latest-IPA route answers 404, and already-installed copies keep working until their
signature expires. Never delete only the `.ipa`: the metadata would then point at a missing
file, which the server treats the same way but which is harder to notice.

## Boundaries

- This route is for a private test group, not for public distribution. A sideloaded build is
  unreviewed by Apple and unsandboxed by policy; treat it like any other dev build.
- Do not commit archives, `release.json` or signing material: `.gitignore` already excludes
  `server/public/ipa/*.ipa`, `server/public/ipa/release.json` and `dist/`.
- The signed TestFlight route stays separate (`ios/release/archive.sh`,
  `ios/release/TESTFLIGHT.md`); it needs a paid team and an App Store Connect app.
- Diploma Quest is not affiliated with USCI, and a sideloaded build changes nothing about the
  server's authority over XP, coins or credits.
