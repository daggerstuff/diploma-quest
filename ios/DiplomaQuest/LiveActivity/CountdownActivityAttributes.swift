import ActivityKit
import Foundation

/// Compiled into the app (which requests the activity) and into the widget extension (which draws
/// it), so both sides always agree on the shape of the content state.
struct CountdownActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var days: Int
        var title: String
        var dateLabel: String
    }

    var target: Date
    var zone: String
}
