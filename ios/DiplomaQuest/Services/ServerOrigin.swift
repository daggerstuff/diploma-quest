import Foundation

// The rules that decide which server the app may talk to live here, apart from QuestAPI, so
// they stay free of Combine and SwiftUI. That keeps them compilable on Linux: ios/qa/swift_check.sh
// type-checks this file on every push, which is the only compile gate available without a Mac.
enum ServerOrigin {
    // The widget extension gets its own container, so a value only the app can read would leave the
    // widget on the compiled default forever. Both surfaces read this App Group suite instead.
    //
    // The group is a build setting (`DQ_APP_GROUP`), expanded into each bundle's Info.plist: a
    // literal here would keep a team-owned group from ever reaching the suite, and the widget
    // would then silently fetch the production origin while the app talks to its own server.
    static var appGroup: String {
        let committed = "group.com.diplomaquest.app"
        guard let expanded = Bundle.main.object(forInfoDictionaryKey: "DQAppGroup") as? String else {
            return committed
        }
        let trimmed = expanded.trimmingCharacters(in: .whitespacesAndNewlines)
        // An unexpanded build setting is not a group identifier; fall back rather than fail.
        return trimmed.isEmpty || trimmed.hasPrefix("$(") ? committed : trimmed
    }

    static let originKey = "dq.serverURL"

    // A sideloaded build lands on a physical iPhone with no local server to talk to, so the
    // device default is the deployed HTTPS origin; the simulator keeps its Mac-hosted loopback.
    static func defaultURL(simulator: Bool) -> String {
        simulator ? "http://127.0.0.1:3000" : "https://quest.pixelthis.app"
    }

    static func sharedStore() -> UserDefaults? {
        UserDefaults(suiteName: appGroup)
    }

    /// Validated through `apiURL` itself, so a stored origin cannot pass a laxer check than the one
    /// a request enforces. Simulator HTTP is allowed here because the value is also the simulator
    /// loopback; a device still refuses it when it builds the request.
    static func validatedOrigin(_ text: String?) -> String? {
        guard let text else { return nil }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              (try? apiURL(serverURL: trimmed, path: "countdown", allowSimulatorHTTP: true)) != nil else {
            return nil
        }
        return trimmed
    }

    /// The one answer both surfaces use: the shared App Group value, then a value left in the app's
    /// own defaults by an older build (migrated as it is read), then the compiled default.
    static func configuredURL(simulator: Bool) -> String {
        if let shared = validatedOrigin(sharedStore()?.string(forKey: originKey)) {
            return shared
        }
        if let legacy = validatedOrigin(UserDefaults.standard.string(forKey: originKey)) {
            sharedStore()?.set(legacy, forKey: originKey)
            return legacy
        }
        return defaultURL(simulator: simulator)
    }

    static func publish(_ origin: String) {
        sharedStore()?.set(origin, forKey: originKey)
        UserDefaults.standard.set(origin, forKey: originKey)
    }

    /// The identity of an origin, for anything stored under one: the countdown cache, a saved
    /// snapshot. Two spellings of one server (`https://quest.pixelthis.app` and
    /// `https://Quest.Pixelthis.App/`) are the same origin and must resolve to the same key - a
    /// raw-string key read the second spelling as a different server and blanked a surface that
    /// had just been filled. A default port is dropped for the same reason, and text that does not
    /// parse keeps its trimmed value so a key is never the bare prefix.
    static func canonicalKey(_ origin: String) -> String {
        let trimmed = origin.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: trimmed),
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased(), !host.isEmpty else {
            return trimmed
        }
        // `URLComponents.host` drops the brackets around a literal IPv6 address; they are part of
        // the authority and have to come back, or `[::1]` and a host named `::1` share one key.
        let authority = host.contains(":") ? "[\(host)]" : host
        var key = "\(scheme)://\(authority)"
        let isDefault = (scheme == "https" && parts.port == 443) || (scheme == "http" && parts.port == 80)
        if let port = parts.port, !isDefault {
            key += ":\(port)"
        }
        return key
    }

    static func apiURL(serverURL: String, path: String, allowSimulatorHTTP: Bool = false) throws -> URL {
        let text = serverURL.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let base = URL(string: text),
              let scheme = base.scheme?.lowercased(),
              ["https", "http"].contains(scheme),
              let host = base.host, !host.isEmpty,
              base.user == nil, base.password == nil, base.query == nil, base.fragment == nil,
              base.path.isEmpty || base.path == "/" else {
            throw APIError(message: "Enter a server origin, such as https://quest.example.com")
        }
        let loopback = ["localhost", "127.0.0.1", "::1", "[::1]"].contains(host.lowercased())
        if scheme == "http" && !(allowSimulatorHTTP && loopback) {
            throw APIError(message: "iPhone connections require HTTPS. HTTP is limited to simulator loopback.")
        }
        guard let result = URL(string: "/api/\(path)", relativeTo: base)?.absoluteURL else {
            throw APIError(message: "Invalid API URL")
        }
        return result
    }
}
