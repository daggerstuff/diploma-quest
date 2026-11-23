# iOS build and TestFlight checklist

**Status:** source/configuration prepared. Xcode build, signing, App Store Connect upload, and TestFlight invite require a Mac and the owner's Apple Developer team; none has been performed here.

1. Open `DiplomaQuest.xcodeproj` using a recent Xcode version supported by App Store Connect (verify Apple's current minimum).
2. In Signing & Capabilities, select your Apple team and replace the committed `com.diplomaquest.app` with a bundle identifier your team owns. Rerunning `create_project.py` restores the committed identifier.
3. Set `DEVELOPMENT_TEAM` and `BUNDLE_ID` and run `release/archive.sh` on macOS, or use Xcode Product > Archive.
4. Check Release build and real device network connectivity against an HTTPS-hosted, secured API.
5. Use Xcode Organizer > Distribute App > App Store Connect > Upload. Complete privacy, export compliance and beta metadata.
6. Invite internal testers first, then follow Apple's external beta review requirements for others.
7. Never add certificates, App Store Connect keys, or learner credentials to the project ZIP or source control.

The app uses an in-memory/OS-managed secure session cookie with `HttpOnly`, `SameSite=Strict`, `Secure` in HTTPS mode. This iteration does not yet have background-refresh or biometric re-authentication. Test re-login and revoked session handling on a physical phone before public distribution.
