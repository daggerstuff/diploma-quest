import ActivityKit
import Foundation

/// The lock screen surface. iOS keeps `Text(timerInterval:)` ticking on its own, so the countdown
/// moves without a push server; the app only refreshes the day count when the server's target
/// changes. A downloaded wallpaper could never do this — it froze at export time.
@MainActor
enum CountdownLiveActivity {
    static func sync(_ payload: CountdownPayload) async {
        guard ActivityAuthorizationInfo().areActivitiesEnabled, let target = payload.targetInstant else { return }
        let state = CountdownActivityAttributes.ContentState(
            days: payload.days ?? 0,
            title: payload.title ?? "GRADUATION DAY",
            dateLabel: payload.dateLabel ?? ""
        )
        let content = ActivityContent(state: state, staleDate: target)
        if let activity = Activity<CountdownActivityAttributes>.activities.first {
            await activity.update(content)
            return
        }
        _ = try? Activity.request(
            attributes: CountdownActivityAttributes(target: target, zone: payload.timeZone ?? "America/New_York"),
            content: content,
            pushType: nil
        )
    }

    static func end() async {
        for activity in Activity<CountdownActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
    }
}
