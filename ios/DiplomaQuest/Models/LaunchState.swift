import Foundation

// Launch and resume decisions for the iOS client (DIP-181, DIP-236, DIP-237).
//
// A cold launch used to render SignInView while the first bootstrap was still in flight,
// so a returning player saw a sign-in form and an offline player had no way back in.
// These rules are pure and Foundation-only so the gate can test every branch, and the
// persisted value is a single boolean: account data never touches the disk.

enum LaunchPhase: Equatable, Sendable {
    case loading
    case ready
    case failed
}

enum LaunchScreen: Equatable, Sendable {
    case splash
    case signedOut
    case offline
    case signedIn
}

enum LaunchRouter {
    static func screen(authenticated: Bool?, phase: LaunchPhase, lastAuthenticated: Bool) -> LaunchScreen {
        if authenticated == true { return .signedIn }
        switch phase {
        case .loading: return .splash
        case .ready: return .signedOut
        case .failed: return lastAuthenticated ? .offline : .signedOut
        }
    }
}

/// One boolean per server origin: "this device was signed in here last time". It is the
/// only launch state kept on disk, so an offline relaunch can show a reconnect screen
/// instead of an empty sign-in form without caching the player's account anywhere.
struct LastAuthFlag {
    let defaults: UserDefaults
    let origin: String

    private var key: String { "dq.lastAuthenticated.\(origin)" }

    var isSet: Bool { defaults.bool(forKey: key) }

    func set(_ value: Bool) {
        defaults.set(value, forKey: key)
    }
}
