import Foundation

/// Server-owned countdown payload (`GET /api/countdown`). Compiled into both the app and the
/// widget extension so the lock screen surfaces cannot drift from each other.
struct CountdownPayload: Codable {
    var title: String?
    var target: String?
    var targetDate: String?
    var timeZone: String?
    var days: Int?
    var hours: Int?
    var minutes: Int?
    var seconds: Int?
    var reached: Bool?
    var label: String?
    var clock: String?
    var dateLabel: String?

    /// The server serialises `target` with `Date#toISOString()`, which always carries milliseconds.
    /// A bare `ISO8601DateFormatter()` rejects those and returns nil, so the parse tries the
    /// fractional format first.
    var targetInstant: Date? {
        guard let target else { return nil }
        return CountdownCalendar.instant(target)
    }

    /// A zone the server cannot name falls back to the project zone instead of the device zone, so
    /// every surface keeps counting the same calendar days.
    var zone: TimeZone {
        TimeZone(identifier: timeZone ?? "") ?? CountdownCalendar.defaultZone
    }
}

/// The calendar rules `server/countdown.mjs` already uses: the project zone, calendar days rather
/// than elapsed 24-hour spans, and the ISO-8601 instant the API emits.
enum CountdownCalendar {
    static let zoneName = "America/New_York"

    static var defaultZone: TimeZone { TimeZone(identifier: zoneName) ?? .current }

    static func calendar(in zone: TimeZone) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = Locale(identifier: "en_US_POSIX")
        calendar.timeZone = zone
        return calendar
    }

    static func instant(_ text: String) -> Date? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = fractional.date(from: value) { return date }
        let plain = ISO8601DateFormatter()
        plain.formatOptions = [.withInternetDateTime]
        return plain.date(from: value)
    }

    static func nextMidnight(after now: Date, in zone: TimeZone) -> Date {
        let calendar = calendar(in: zone)
        let start = calendar.startOfDay(for: now)
        return calendar.date(byAdding: .day, value: 1, to: start) ?? now.addingTimeInterval(24 * 60 * 60)
    }

    /// Calendar days, not elapsed time: the server's `days` counts sleeps until the target, so a
    /// spring-forward night still counts as one day. Both ends are `startOfDay` values in the same
    /// zone, and a passed target clamps to zero exactly like the server does.
    static func daysUntil(_ target: Date, from now: Date, in zone: TimeZone) -> Int {
        let calendar = calendar(in: zone)
        let start = calendar.startOfDay(for: now)
        let end = calendar.startOfDay(for: target)
        return max(0, calendar.dateComponents([.day], from: start, to: end).day ?? 0)
    }
}

/// The last payload the server answered for one origin, kept in the App Group beside the origin.
/// A widget refresh and a midnight wake can each land while the phone is offline or the server is
/// restarting, and a failed fetch used to blank the surface to `NO DATA` - or leave the Live
/// Activity on yesterday's day count - even though the target had not moved.
///
/// Only a payload the server actually sent is stored: a first-ever run with no network has nothing
/// honest to show and still reads `NO DATA`.
///
/// Both the app and the widget extension read this, so it lives in the model layer they share
/// rather than in the widget, where a midnight refresh had no way to reach it.
enum CountdownCache {
    private static let prefix = "dq.countdown.cache."

    /// Keyed by the origin that answered, canonically, not by the feature: the app can be pointed
    /// at a different server, and one shared key replayed the previous server's countdown on the
    /// new one's first failed fetch, so a switch kept showing the countdown it promised to leave
    /// behind. Canonicalising keeps one server from filing two entries because the user typed the
    /// trailing slash or the host in another case.
    static func key(for server: String) -> String { prefix + ServerOrigin.canonicalKey(server) }

    /// The key an earlier build wrote, which was the raw configured string. It is read once and
    /// re-filed under the canonical key, so a user who already had a cached countdown keeps it.
    private static func legacyKey(for server: String) -> String { prefix + server }

    static func save(_ payload: CountdownPayload, for server: String) {
        guard let data = try? JSONEncoder().encode(payload) else { return }
        ServerOrigin.sharedStore()?.set(data, forKey: key(for: server))
    }

    static func load(for server: String) -> CountdownPayload? {
        guard let store = ServerOrigin.sharedStore() else { return nil }
        if let data = store.data(forKey: key(for: server)),
           let payload = try? JSONDecoder().decode(CountdownPayload.self, from: data) {
            return payload
        }
        // Only the raw spelling this caller uses can be the legacy entry, so the migration cannot
        // hand one origin's cache to another.
        guard let legacy = store.data(forKey: legacyKey(for: server)),
              let payload = try? JSONDecoder().decode(CountdownPayload.self, from: legacy) else {
            return nil
        }
        store.set(legacy, forKey: key(for: server))
        store.removeObject(forKey: legacyKey(for: server))
        return payload
    }
}
