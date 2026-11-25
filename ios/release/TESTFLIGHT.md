# iOS build and TestFlight checklist

**Status:** source/configuration prepared. Xcode build, signing, App Store Connect upload, and TestFlight invite require a Mac and the owner's Apple Developer team; none has been performed here.

1. Open `DiplomaQuest.xcodeproj` using a recent Xcode version supported by App Store Connect (verify Apple's current minimum).
2. In Signing & Capabilities, select your Apple team. Identity comes from the project, not from Xcode's per-target fields: the project-level `DQ_APP_BUNDLE_ID` is `com.diplomaquest.app`, and the targets build `$(DQ_APP_BUNDLE_ID)` (app), `$(DQ_APP_BUNDLE_ID).tests` (tests) and `$(DQ_APP_BUNDLE_ID).widget` (`com.diplomaquest.app.widget`). Both app and widget sign entitlements that declare the App Group `$(DQ_APP_GROUP)` = `group.com.diplomaquest.app`; register that group (or set your own `DQ_APP_BUNDLE_ID` and `DQ_APP_GROUP`) in the Apple Developer portal before archiving. Rerunning `create_project.py` restores the committed values.
3. Set `DEVELOPMENT_TEAM` and `DQ_APP_BUNDLE_ID` and run `release/archive.sh` on macOS, or use Xcode Product > Archive. The script passes only `DQ_APP_BUNDLE_ID`, so the widget extension keeps its `.widget` suffix, and it leaves `DQ_APP_GROUP` to the project setting: the committed `group.com.diplomaquest.app` stands unless you edited the project. To override the group for one build, export `DQ_APP_GROUP` before running the script; it is passed on the command line and both Info.plists and entitlements follow, because they expand `$(DQ_APP_GROUP)`.
4. Check Release build and real device network connectivity against an HTTPS-hosted, secured API.
5. Use Xcode Organizer > Distribute App > App Store Connect > Upload. Complete privacy, export compliance and beta metadata.
6. Invite internal testers first, then follow Apple's external beta review requirements for others.
7. Never add certificates, App Store Connect keys, or learner credentials to the project ZIP or source control.

The app uses an in-memory/OS-managed secure session cookie with `HttpOnly`, `SameSite=Strict`, `Secure` in HTTPS mode. This iteration does not yet have background-refresh or biometric re-authentication. Test re-login and revoked session handling on a physical phone before public distribution.
