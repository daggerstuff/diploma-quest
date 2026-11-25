import ActivityKit
import SwiftUI
import WidgetKit

/// The real Dynamic Island / lock screen activity the old prototype only drew as a CSS card.
/// `Text(timerInterval:)` is rendered by the system, so the seconds keep moving while the phone
/// is locked and the app is not running.
struct CountdownLiveActivityCard: View {
    let attributes: CountdownActivityAttributes
    let state: CountdownActivityAttributes.ContentState

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(alignment: .leading, spacing: 2) {
                Text(state.title)
                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                    .foregroundStyle(WidgetPalette.sky)
                    .lineLimit(1)
                Text("T-\(state.days)D")
                    .font(.system(size: 24, weight: .heavy, design: .monospaced))
                    .foregroundStyle(WidgetPalette.gold)
                    .invalidatableContent(true)
                Text(state.dateLabel)
                    .font(.system(size: 9))
                    .foregroundStyle(WidgetPalette.slate)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            countdownTimer(attributes.target)
                .font(.system(size: 15, weight: .semibold, design: .monospaced))
                .foregroundStyle(WidgetPalette.cream)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }
}

struct CountdownLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: CountdownActivityAttributes.self) { context in
            CountdownLiveActivityCard(attributes: context.attributes, state: context.state)
                .activityBackgroundTint(WidgetPalette.panel)
                .activitySystemActionForegroundColor(WidgetPalette.cream)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text("T-\(context.state.days)D")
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
                Text("T-\(context.state.days)D")
                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                    .invalidatableContent(true)
            } compactTrailing: {
                countdownTimer(context.attributes.target)
                    .font(.system(size: 10, design: .monospaced))
            } minimal: {
                Text("\(context.state.days)")
                    .font(.system(size: 11, weight: .heavy, design: .rounded))
            }
            .keylineTint(WidgetPalette.gold)
        }
    }
}
