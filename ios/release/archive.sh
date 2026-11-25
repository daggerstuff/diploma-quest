#!/bin/bash
set -euo pipefail
# Run on macOS with Xcode and an Apple Development/Distribution team configured.
: "${DEVELOPMENT_TEAM:?Set DEVELOPMENT_TEAM from your Apple Developer account}"
: "${DQ_APP_BUNDLE_ID:?Set your unique App Store Connect bundle ID; the widget and test targets follow it}"
# Both bundles expand $(DQ_APP_GROUP) into their Info.plist, and the widget only shares the
# server URL when that group is a real identifier; the committed default keeps local builds working.
: "${DQ_APP_GROUP:=group.com.diplomaquest.app}"
cd "$(dirname "$0")/.."
xcodebuild -project DiplomaQuest.xcodeproj -scheme DiplomaQuest -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$PWD/build/DiplomaQuest.xcarchive" \
  DEVELOPMENT_TEAM="$DEVELOPMENT_TEAM" DQ_APP_BUNDLE_ID="$DQ_APP_BUNDLE_ID" \
  DQ_APP_GROUP="$DQ_APP_GROUP" \
  CODE_SIGN_STYLE=Automatic clean archive
printf '\nArchive built. In Xcode Organizer select Distribute App > App Store Connect > Upload.\n'
