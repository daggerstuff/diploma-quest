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

    var targetInstant: Date? {
        guard let target else { return nil }
        return ISO8601DateFormatter().date(from: target)
    }
}
