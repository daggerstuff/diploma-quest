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
