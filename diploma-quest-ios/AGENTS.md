# diploma-quest-ios

## OVERVIEW
SwiftUI test client for the v3 API; not the primary client. iOS 17+, Xcode 16. Earned a file: distinct platform domain with its own API client, theme system, and release path.

## WHERE TO LOOK
| Task | Location | Notes |
|------|----------|-------|
| App entry | `DiplomaQuest/DiplomaQuestApp.swift` | `@StateObject QuestAPI`, injects `RootView` |
| API client | `DiplomaQuest/Services/QuestAPI.swift` | `@MainActor ObservableObject`; URLSession cookies |
| Models | `DiplomaQuest/Models/Models.swift` | `AppState` mirrors `/api/bootstrap`; `World.all` hardcodes 7 |
| Dashboard/worlds/course | `DiplomaQuest/Views/MainViews.swift` | auth gate, tabs, Easter egg taps |
| Auth/settings/quests/rewards | `DiplomaQuest/Views/MoreViews.swift` | sign-in, server URL, focus, shop |
| Records + Game Master | `DiplomaQuest/Views/RecordsAndMaster.swift` | evidence preview, review, funding |
| Theme/components | `DiplomaQuest/Views/Theme.swift` | `QuestTheme`, `QuestPanel`, `.questCanvas()` |
| Project generator | `create_project.py` | rewrites `DiplomaQuest.xcodeproj/project.pbxproj` from globbed Swift files; emits app + unit-test targets |
| Unit tests | `DiplomaQuestTests/` | model decoding and `QuestAPI.apiURL` origin rules |
| Release | `release/archive.sh`, `release/TESTFLIGHT.md` | xcodebuild archive + TestFlight checklist |

## CONVENTIONS
- `@MainActor` `ObservableObject` with `@Published` state; every `submit()` POSTs then refreshes the whole `AppState`.
- Snake_case JSON properties are kept verbatim (`course_id`, `amount_cents`, `reviewed_at`) instead of `CodingKeys`.
- Every screen ends `.questCanvas()` (dark background + forced dark scheme); reuse `MetricView`, `ActionButton`, `PageHeader`.
- Server URL is origin-only; plain HTTP is allowed only for `localhost`/`127.0.0.1`/`::1` (simulator). Physical devices require HTTPS.
- No local progress store: only `UserDefaults` key `dq.serverURL` plus the OS cookie jar.
- Curriculum comes from `GET /api/bootstrap`; nothing is bundled offline.

## ANTI-PATTERNS
- Do not expose the prototype server publicly; do not point a device at a plain-HTTP endpoint.
- Do not ship the committed `com.diplomaquest.app` identifier for device builds; replace it with a team-owned ID.
- Never commit certificates or signing material.
- Do not rerun `create_project.py` casually: it rewrites `DiplomaQuest.xcodeproj/project.pbxproj` and restores `com.diplomaquest.app`, discarding manual Xcode edits.
- Keep evidence approval disabled until the file has been inspected; do not bypass that gate.

## COMMANDS
```bash
# macOS only
python3 create_project.py                  # regenerate project.pbxproj
xcodebuild -scheme DiplomaQuest -destination 'platform=iOS Simulator,name=iPhone 16' test
open DiplomaQuest.xcodeproj                # Xcode 16, iOS 17+ simulator
DEVELOPMENT_TEAM=... BUNDLE_ID=... release/archive.sh
# Linux: no xcodebuild/swiftc/plutil; only syntax-level validation is possible
```

## NOTES
- `DiplomaQuestTests` covers model decoding and server-origin validation; the `ios.yml` macOS workflow builds and runs it.
- `Assets.xcassets` ships a single 1024px app icon and `PrivacyInfo.xcprivacy` declares the UserDefaults reason (CA92.1).
- `DiplomaQuest/Resources/Info.plist` sets only `NSAllowsLocalNetworking`; there is no `NSAllowsArbitraryLoads`.
- Easter egg: seven quick taps on the dashboard avatar reveal "CONCEALED_EGG_PHRASE".
- Committed project and generator both use `com.diplomaquest.app`; regeneration is byte-identical. Use a team-owned ID for device builds.
- The app icon comes from `Assets.xcassets`; distribution still needs the owner's artwork sign-off.
