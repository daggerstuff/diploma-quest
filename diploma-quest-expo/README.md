# Diploma Quest (Expo)

Expo SDK 58 / React Native client for Diploma Quest. The Node server in
`../diploma-quest-v3` remains authoritative for XP, coins, credits, and
evidence; this client only renders server state.

## Requirements

- Node 24.22.3 (the version pinned in `eas.json`)
- An Expo account with access to `@pixel-this/diploma`
- EAS CLI, run as `npx eas-cli@latest`
- The local Android release keystore in `credentials/` (gitignored)

## Get started

```sh
npm install
npm run dev
```

`npm run dev` sets `APP_VARIANT=development` so the dev client uses the
`com.pixelthis.diploma.dev` identity. Plain `npx expo start` uses the
production identity.

## App variants

`app.config.ts` derives the app name, URL scheme, Android package, and iOS
bundle identifier from `APP_VARIANT`. Development and preview variants install
side by side with production.

| Variant | App name | Android package / iOS bundle ID | URL scheme |
| --- | --- | --- | --- |
| development | Diploma Quest (Dev) | `com.pixelthis.diploma.dev` | `diplomaquest-dev` |
| preview | Diploma Quest (Preview) | `com.pixelthis.diploma.preview` | `diplomaquest-preview` |
| production | Diploma Quest | `com.pixelthis.diploma` | `diplomaquest` |

## Build profiles

Run these commands from this directory. From the repository root, use
`../scripts/eas.sh ...` instead. EAS resolves `eas.json` from the current
directory, so running from the repository root fails with a project-directory
error.

`eas.json` defines the following profiles:

| Profile | Purpose | Android | iOS |
| --- | --- | --- | --- |
| `development` | Dev client against Metro | APK | Device build |
| `development-simulator` | Dev client for the simulator | - | Simulator `.app` |
| `preview` | Internal test build | APK | Ad hoc `.ipa` |
| `preview-simulator` | Internal test build for the simulator | - | Simulator `.app` |
| `production` | Store build, auto-incremented | AAB | App Store `.ipa` |

```sh
npx eas-cli@latest build --platform android --profile development
npx eas-cli@latest build --platform ios --profile development-simulator
npx eas-cli@latest build --platform android --profile preview
npx eas-cli@latest build --platform ios --profile preview-simulator
npx eas-cli@latest build --platform android --profile production
```

The simulator profiles need no Apple signing credentials. Device and
production iOS builds need a distribution certificate and provisioning
profile in `credentials.json`; the Android keystore is already configured
there. Both files are gitignored and are not uploaded with the project
archive.

`eas submit --platform android --profile production` also needs a Google Play
service account key uploaded to the Expo project, and iOS submission needs
App Store Connect credentials. Neither is configured yet.

## EAS Update

`expo-updates` is installed. The app uses the `appVersion` runtime policy and
the `development`, `preview`, and `production` channels configured on the
matching build profiles. Bump `expo.version` when native code changes.

```sh
npx eas-cli@latest update --channel preview --environment preview --message "Preview update"
npx eas-cli@latest update --channel production --environment production --message "Production update"
```

Publishing to production changes what installed builds receive; publish to
preview first.

## Checks

```sh
npm run typecheck
npx expo-doctor
npx expo install --check
npx eas-cli@latest build:inspect --platform android --stage archive --output ./eas-archive
```

## Learn more

- [Expo documentation](https://docs.expo.dev/)
- [Expo Router](https://docs.expo.dev/router/introduction/)
- [Expo Build](https://docs.expo.dev/build/introduction/)
- [Expo Update](https://docs.expo.dev/eas-update/introduction/)

## Implemented client (SDK 58)

The client is wired to the same Node API as the web and native apps. The server
is authoritative: after every mutation the app re-fetches `/api/bootstrap`
before rendering updated balances.

- `src/services/api.ts` — typed transport for every `/api` endpoint, HTTPS-only
  server URL, `dq_session` cookie captured from `Set-Cookie` when the platform
  exposes it (with the native cookie jar as fallback).
- `src/services/session.ts` — server URL and session cookie in
  `expo-secure-store` (encrypted at rest, matching the Android client).
- `src/state/quest.tsx` — single bootstrap model + `run()` helper that wraps
  mutations and refreshes.
- `src/app/` — routes: boot dispatch, server configure, setup/login/register,
  onboarding (avatar + intro completion), tabs (Home, Worlds, Quests, Rewards,
  Records, plus Game Master for the master role), course detail with practice,
  and the November 16 birthday celebration gated by server eligibility.
- `src/constants/theme.ts` + `game.ts` — palette/typography tokens mirroring
  `public/style.css`, and the world-group data mirrored from `public/app.js`.
- Ellie art is copied byte-identical from `diploma-quest-v3/public/art/`.

Run `npm run typecheck` and `npm run lint` before committing.
