import XCTest
@testable import DiplomaQuest

// DIP-181, DIP-236, DIP-237: which screen a launch shows, and the two rules behind it.
// Against the old RootView the first three tests fail: it rendered SignInView whenever
// `authenticated` was not yet true, so a cold launch and an offline relaunch both looked
// like a signed-out device.
final class LaunchStateTests: XCTestCase {
    func testLoadingShowsSplashEvenForAReturningPlayer() {
        XCTAssertEqual(
            LaunchRouter.screen(authenticated: nil, phase: .loading, lastAuthenticated: true),
            .splash
        )
    }

    func testFailedBootstrapWithTheFlagShowsOffline() {
        XCTAssertEqual(
            LaunchRouter.screen(authenticated: nil, phase: .failed, lastAuthenticated: true),
            .offline
        )
    }

    func testFailedBootstrapWithoutTheFlagShowsSignIn() {
        XCTAssertEqual(
            LaunchRouter.screen(authenticated: nil, phase: .failed, lastAuthenticated: false),
            .signedOut
        )
    }

    func testReadyWithoutASessionShowsSignIn() {
        XCTAssertEqual(
            LaunchRouter.screen(authenticated: false, phase: .ready, lastAuthenticated: false),
            .signedOut
        )
    }

    func testAnAuthenticatedSessionKeepsTheShellWhileOffline() {
        XCTAssertEqual(
            LaunchRouter.screen(authenticated: true, phase: .failed, lastAuthenticated: true),
            .signedIn
        )
    }

    func testLastAuthFlagIsPerOriginAndClearable() {
        let suite = "dq.launch.tests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        defer { defaults.removePersistentDomain(forName: suite) }
        let first = LastAuthFlag(defaults: defaults, origin: "https://quest.pixelthis.app/")
        let second = LastAuthFlag(defaults: defaults, origin: "https://staging.example/")
        XCTAssertFalse(first.isSet)
        first.set(true)
        XCTAssertTrue(first.isSet)
        XCTAssertFalse(second.isSet)
        first.set(false)
        XCTAssertFalse(first.isSet)
    }

    func testAPIErrorCarriesTheStatusAndTheServerMessage() {
        let refusal = APIError.from(status: 401, body: Data(#"{"error":"Sign in to continue"}"#.utf8))
        XCTAssertEqual(refusal.status, 401)
        XCTAssertEqual(refusal.message, "Sign in to continue")
        let bare = APIError.from(status: 503, body: Data())
        XCTAssertEqual(bare.status, 503)
        XCTAssertEqual(bare.message, "Server returned HTTP 503")
    }
}
