import Foundation

// The rules that decide which server the app may talk to live here, apart from QuestAPI, so
// they stay free of Combine and SwiftUI. That keeps them compilable on Linux: ios/qa/swift_check.sh
// type-checks this file on every push, which is the only compile gate available without a Mac.
enum ServerOrigin {
    // A sideloaded build lands on a physical iPhone with no local server to talk to, so the
    // device default is the deployed HTTPS origin; the simulator keeps its Mac-hosted loopback.
    static func defaultURL(simulator: Bool) -> String {
        simulator ? "http://127.0.0.1:3000" : "https://quest.pixelthis.app"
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
