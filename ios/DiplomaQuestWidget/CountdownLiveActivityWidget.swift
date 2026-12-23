import ActivityKit
import SwiftUI
import WidgetKit

/// The real Dynamic Island / lock screen activity the old prototype only drew as a CSS card.
/// `Text(timerInterval:)` is rendered by the system, so the seconds keep moving while the phone
/// is locked and the app is not running.
/// The stored day count is only current until the next rollover in the countdown's own zone, and
/// ActivityKit cannot recompute it. Once the content is stale the number is withheld instead of
/// being presented as today's count; the timer text stays honest either way.
private func liveDayCount(_ days: Int, stale: Bool) -> String {
    stale ? "T—" : "T-\(days)D"
}

struct CountdownLiveActivityCard: View {
    let attributes: CountdownActivityAttributes
    let state: CountdownActivityAttributes.ContentState
    let isStale: Bool

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(state.title)
                    .font(.system(size: 10, weight: .bold, design: .monospaced))
                    .tracking(0.8)
                    .foregroundStyle(WidgetPalette.sky)
                    .lineLimit(1)
                Text(liveDayCount(state.days, stale: isStale))
                    .font(.system(size: 26, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(WidgetPalette.gold)
                    .invalidatableContent(true)
                Text(state.dateLabel)
                    .font(.system(size: 9.5, weight: .medium))
                    .foregroundStyle(WidgetPalette.slate)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            countdownTimer(attributes.target)
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(WidgetPalette.cream.opacity(0.9))
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }
}

struct CountdownLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CountdownActivityAttributes.self) { context in
            CountdownLiveActivityCard(attributes: context.attributes, state: context.state, isStale: context.isStale)
                .activityBackgroundTint(WidgetPalette.panel)
                .activitySystemActionForegroundColor(WidgetPalette.cream)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(liveDayCount(context.state.days, stale: context.isStale))
                        .font(.system(size: 18, weight: .heavy, design: .monospaced))
                        .foregroundStyle(WidgetPalette.gold)
                        .invalidatableContent(true)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    countdownTimer(context.attributes.target)
                        .font(.system(size: 12, weight: .semibold, design: .monospaced))
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.title)
                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        .foregroundStyle(WidgetPalette.cream)
                }
            } compactLeading: {
                Text(liveDayCount(context.state.days, stale: context.isStale))
                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                    .invalidatableContent(true)
            } compactTrailing: {
                Text(context.state.dateLabel)
                    .font(.system(size: 11, weight: .bold, design: .monospaced))
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } minimal: {
                Text(context.isStale ? "—" : "\(context.state.days)")
                    .font(.system(size: 11, weight: .heavy, design: .rounded))
                    // The rounded count is the smallest surface and the easiest one to read as
                    // current, so it carries the stale marking too; without it the day count sat
                    // in the island past its rollover while the lock screen had already withheld it.
                    .invalidatableContent(true)
            }
            .keylineTint(WidgetPalette.gold)
        }
    }
}
