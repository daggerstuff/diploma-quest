import ActivityKit
import Foundation
import os

/// The lock screen surface. iOS keeps `Text(timerInterval:)` ticking on its own, so the countdown
/// moves without a push server; the app only refreshes the day count when the server's target
/// changes. A downloaded wallpaper could never do this — it froze at export time.
@MainActor
enum CountdownLiveActivity {
    private static let logger = Logger(subsystem: "com.diplomaquest.app", category: "live-activity")

    static func sync(_ payload: CountdownPayload) async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled, let target = payload.targetInstant else { return }
        let zone = payload.zone.identifier
        let state = CountdownActivityAttributes.ContentState(
            days: payload.days ?? 0,
            title: payload.title ?? "GRADUATION DAY",
            dateLabel: payload.dateLabel ?? ""
        )
        // `days` is a stored value, and ActivityKit cannot recompute it: the timer keeps ticking but
        // the day count only changes when the app pushes a new state. The content therefore goes
        // stale at the next midnight in the countdown's own zone, which is the first moment the
        // stored number is wrong, so the surfaces can withhold it instead of showing yesterday's.
        let content = ActivityContent(state: state, staleDate: CountdownCalendar.nextMidnight(after: .now, in: payload.zone))
        var match: Activity<CountdownActivityAttributes>?
        for activity in Activity<CountdownActivityAttributes>.activities {
            if activity.attributes.target == target && activity.attributes.zone == zone {
                match = activity
            } else {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
        }
        if let match {
            await match.update(content)
            return
        }
        do {
            _ = try Activity.request(
                attributes: CountdownActivityAttributes(target: target, zone: zone),
                content: content,
                pushType: nil
            )
        } catch {
            logger.error("Could not start the countdown Live Activity: \(error.localizedDescription, privacy: .public)")
        }
    }

    static func end() async {
        for activity in Activity<CountdownActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
