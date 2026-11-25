#!/bin/bash
set -euo pipefail
# Build the unsigned .ipa that a sideload market re-signs on the phone.
#
# SideStore, AltStore and TrollStore all install an app by replacing its signature with one
# the device trusts, so this build needs no Apple Developer team, no certificate and no
# provisioning profile: CODE_SIGNING_ALLOWED=NO produces an app bundle with no signature at
# all, and the market supplies its own. That is why an unsigned build is the right artifact
# for this route and a signed archive (release/archive.sh) is the right one for TestFlight.
#
# Run on macOS with Xcode, from anywhere:
#   ios/release/unsigned-ipa.sh
# It writes dist/ios/diploma-quest-<version>-<commit>.ipa plus dist/ios/release.json. Copy
# both into the server's publish directory (server/public/ipa, or DQ_IPA_DIR) and the source
# at /altstore.json lists the build immediately; nothing needs a restart.

IOS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ROOT="$(cd "$IOS_DIR/.." && pwd)"
APP_NAME="DiplomaQuest"
SCHEME="${SCHEME:-$APP_NAME}"
OUT="${DQ_IPA_OUT:-$ROOT/dist/ios}"
DERIVED="${DQ_DERIVED:-$ROOT/dist/ios-derived}"
# The sideload source advertises one bundle identifier, so the build has to carry the same one
# or the installed app is a different app as far as refreshes and updates are concerned. The
# committed identifier ships as-is; a team-owned device build must say so explicitly.
EXPECTED_BUNDLE="${DQ_EXPECTED_BUNDLE:-com.diplomaquest.app}"

for tool in xcodebuild plutil ditto shasum; do
  command -v "$tool" >/dev/null || { echo "$tool is required; install the Xcode command line tools" >&2; exit 1; }
done

COMMIT="$(git -C "$ROOT" rev-parse HEAD)"
if [ -n "$(git -C "$ROOT" status --porcelain)" ]; then
  echo "warning: the working tree is dirty, so this build does not match $COMMIT exactly" >&2
fi

rm -rf "$DERIVED" "$OUT/Payload"
mkdir -p "$OUT"
xcodebuild -project "$IOS_DIR/$APP_NAME.xcodeproj" -scheme "$SCHEME" -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$DERIVED" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" \
  build | tail -n 20

APP="$DERIVED/Build/Products/Release-iphoneos/$APP_NAME.app"
[ -d "$APP" ] || { echo "no app bundle was produced at $APP" >&2; exit 1; }
[ -x "$APP/$APP_NAME" ] || { echo "the app bundle carries no executable" >&2; exit 1; }
[ -f "$APP/PrivacyInfo.xcprivacy" ] || { echo "the app bundle is missing PrivacyInfo.xcprivacy" >&2; exit 1; }
plutil -lint "$APP/Info.plist" >/dev/null

VERSION="$(plutil -extract CFBundleShortVersionString raw "$APP/Info.plist")"
BUILD="$(plutil -extract CFBundleVersion raw "$APP/Info.plist")"
BUNDLE="$(plutil -extract CFBundleIdentifier raw "$APP/Info.plist")"
case "$BUILD" in ''|*[!0-9]*) echo "CFBundleVersion has to be an integer (got '$BUILD')" >&2; exit 1 ;; esac
[ "$(plutil -extract CFBundleIconName raw "$APP/Info.plist")" = "AppIcon" ] \
  || { echo "the icon catalog did not reach the bundle" >&2; exit 1; }
if [ "$BUNDLE" != "$EXPECTED_BUNDLE" ]; then
  echo "error: the bundle is $BUNDLE but the sideload source advertises $EXPECTED_BUNDLE" >&2
  echo "a build with a different identifier installs as a different app and never updates; set DQ_EXPECTED_BUNDLE for a team-owned build" >&2
  exit 1
fi
# The source lists one app entry keyed by bundle identifier, so publishing a different identifier
# replaces it: phones that installed the previous identifier stop being offered updates from this
# source and have to install the new app from it. A team-owned build is therefore a deliberate
# choice, not a side effect of pointing the build at another team.
if [ "$BUNDLE" != "com.diplomaquest.app" ] && [ "${DQ_IOS_BUNDLE_CHANGE:-0}" != "1" ]; then
  echo "error: publishing $BUNDLE replaces the com.diplomaquest.app entry in the sideload source" >&2
  echo "phones on the old identifier stop receiving updates; set DQ_IOS_BUNDLE_CHANGE=1 to publish it deliberately" >&2
  exit 1
fi

# An .ipa is a zip whose only top-level entry is Payload/<App>.app.
mkdir -p "$OUT/Payload"
cp -R "$APP" "$OUT/Payload/"
FILE="diploma-quest-$VERSION-${COMMIT:0:12}.ipa"
rm -f "$OUT/$FILE"
( cd "$OUT" && ditto -c -k --sequesterRsrc --keepParent Payload "$FILE" )
rm -rf "$OUT/Payload"

SIZE="$(stat -f%z "$OUT/$FILE")"
SHA="$(shasum -a 256 "$OUT/$FILE" | cut -d' ' -f1)"
cat > "$OUT/release.json" <<JSON
{
  "version": "$VERSION",
  "build": $BUILD,
  "commit": "$COMMIT",
  "bundleIdentifier": "$BUNDLE",
  "sha256": "$SHA",
  "size": $SIZE,
  "publishedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON

printf '\n%s\n  %s bytes\n  sha256 %s\n  %s\n\n' "$OUT/$FILE" "$SIZE" "$SHA" "$OUT/release.json"
printf 'Publish both files into the directory the IPA route reads (on the VPS as dq-runner):\n'
printf '  install -m 644 "%s" "%s" /opt/dq/app/repo/server/public/ipa/\n' "$OUT/$FILE" "$OUT/release.json"
printf 'The deploy helper creates and owns that directory, so deploy this commit before the first copy.\n'
printf 'Then check https://<host>/altstore.json and https://<host>/ios.\n'
