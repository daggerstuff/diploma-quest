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
| Project generator | `create_project.py` | rewrites `DiplomaQuest.xcodeproj/project.pbxproj` from globbed Swift files |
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
- Edit `create_project.py` for build/scheme changes, then regenerate both committed outputs. It retains app resources and the XCTest target; manual project/scheme edits are overwritten. The default ID remains `com.diplomaquest.app`.
- Keep evidence approval disabled until the file has been inspected; do not bypass that gate.

## COMMANDS
```bash
# macOS only
python3 create_project.py                  # regenerate project.pbxproj
open DiplomaQuest.xcodeproj                # Xcode 16, iOS 17+ simulator
DEVELOPMENT_TEAM=... BUNDLE_ID=... release/archive.sh
# Linux: no xcodebuild/swiftc/plutil; only syntax-level validation is possible
```

## NOTES
- `DiplomaQuestTests` covers bootstrap decoding and `QuestAPI.apiURL` origin rules. `.github/workflows/ios.yml` runs an unsigned simulator build/test on macOS; local structural validation does not establish an Xcode pass.
- The resources phase includes `Assets.xcassets` (opaque 1024px Ellie icon) and `PrivacyInfo.xcprivacy` (UserDefaults CA92.1). Icon artwork sign-off and distribution validation remain pending.
- `DiplomaQuest/Resources/Info.plist` sets only `NSAllowsLocalNetworking`; there is no `NSAllowsArbitraryLoads`.
- Easter egg: seven quick taps on the dashboard avatar reveal "I love you, Tailer".
- Committed project and generator both use `com.diplomaquest.app`; regeneration is byte-identical. Use a team-owned ID for device builds.
- The icon is packaged from the existing approved Ellie master; owner approval of the icon composition remains required before TestFlight.
