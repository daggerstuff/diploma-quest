import SwiftUI
import WidgetKit

enum WidgetPalette {
    static let ink = Color(red: 0.067, green: 0.086, blue: 0.173)
    static let panel = Color(red: 0.153, green: 0.125, blue: 0.263)
    static let border = Color(red: 0.651, green: 0.42, blue: 0.157)
    static let gold = Color(red: 1, green: 0.831, blue: 0.424)
    static let cream = Color(red: 1, green: 0.953, blue: 0.847)
    static let sky = Color(red: 0.373, green: 0.878, blue: 0.859)
    static let slate = Color(red: 0.729, green: 0.686, blue: 0.816)
}

struct CountdownEntry: TimelineEntry {
    let date: Date
    let title: String
    let days: Int
    let dateLabel: String
    let target: Date
    let reached: Bool

    static let fallbackTarget = ISO8601DateFormatter().date(from: "2027-05-15T13:00:00Z") ?? Date.distantFuture
    static let fallback = CountdownEntry(
        date: .now,
        title: "GRADUATION DAY",
        days: 0,
        dateLabel: "MAY 15, 2027 · 9:00 AM EDT",
        target: fallbackTarget,
        reached: false
    )

    init(date: Date, title: String, days: Int, dateLabel: String, target: Date, reached: Bool) {
        self.date = date
        self.title = title
        self.days = days
        self.dateLabel = dateLabel
        self.target = target
        self.reached = reached
    }

    init(payload: CountdownPayload) {
        let target = payload.targetInstant ?? Self.fallbackTarget
        self.init(
            date: .now,
            title: payload.title ?? "GRADUATION DAY",
            days: payload.days ?? 0,
            dateLabel: payload.dateLabel ?? "",
            target: target,
            reached: payload.reached ?? (target <= .now)
        )
    }
}

enum CountdownFeed {
    static func entry() async -> CountdownEntry {
        guard let payload = await fetch() else { return .fallback }
        return CountdownEntry(payload: payload)
    }

    static func nextMidnight() -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/New_York") ?? .current
        let start = calendar.startOfDay(for: .now)
        return calendar.date(byAdding: .day, value: 1, to: start) ?? Date().addingTimeInterval(3600)
    }

    private static func fetch() async -> CountdownPayload? {
        #if targetEnvironment(simulator)
        let server = ServerOrigin.defaultURL(simulator: true)
        let loopback = true
        #else
        let server = ServerOrigin.defaultURL(simulator: false)
        let loopback = false
        #endif
        guard let url = try? ServerOrigin.apiURL(serverURL: server, path: "countdown", allowSimulatorHTTP: loopback),
              let (data, response) = try? await URLSession.shared.data(from: url),
              let http = response as? HTTPURLResponse,
              (200..<300).contains(http.statusCode),
              let payload = try? JSONDecoder().decode(CountdownPayload.self, from: data) else { return nil }
        return payload
    }
}

struct CountdownProvider: TimelineProvider {
    func placeholder(in context: Context) -> CountdownEntry { .fallback }

    func getSnapshot(in context: Context, completion: @escaping (CountdownEntry) -> Void) {
        Task { completion(await CountdownFeed.entry()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CountdownEntry>) -> Void) {
        Task {
            let entry = await CountdownFeed.entry()
            completion(Timeline(entries: [entry], policy: .after(CountdownFeed.nextMidnight())))
        }
    }
}

/// `Text(timerInterval:)` keeps counting inside a widget and a Live Activity without any refresh.
func countdownTimer(_ target: Date, now: Date = .now) -> Text {
    let end = max(target, now)
    return Text(timerInterval: now...end, countsDown: true).monospacedDigit()
}

struct CountdownWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CountdownEntry

    var body: some View {
        switch family {
        case .accessoryInline:
            Text(entry.reached ? "GRADUATION DAY" : "T-\(entry.days)D")
        case .accessoryCircular:
            VStack(spacing: 0) {
                Text("\(entry.days)").font(.system(size: 20, weight: .heavy, design: .rounded))
                Text("DAYS").font(.system(size: 7, weight: .semibold))
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title).font(.system(size: 11, weight: .semibold, design: .monospaced))
                Text(entry.reached ? "THE DAY IS HERE" : "T-\(entry.days)D").font(.system(size: 16, weight: .heavy, design: .monospaced))
                if !entry.reached { countdownTimer(entry.target).font(.system(size: 10, design: .monospaced)) }
            }
        default:
            VStack(spacing: 4) {
                Text(entry.title)
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundStyle(WidgetPalette.sky)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(String(format: "%03d", entry.days))
                    .font(.system(size: 40, weight: .heavy, design: .monospaced))
                    .foregroundStyle(WidgetPalette.gold)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(entry.reached ? "THE DAY IS HERE" : "DAYS TO GO")
                    .font(.system(size: 8, weight: .semibold, design: .monospaced))
                    .foregroundStyle(WidgetPalette.cream)
                if entry.reached {
                    Text(entry.dateLabel)
                        .font(.system(size: 9))
                        .foregroundStyle(WidgetPalette.slate)
                } else {
                    countdownTimer(entry.target)
                        .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        .foregroundStyle(WidgetPalette.cream)
                }
                Text(entry.dateLabel)
                    .font(.system(size: 8))
                    .foregroundStyle(WidgetPalette.slate)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(10)
        }
    }
}

struct CountdownLockWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "QuestCountdownWidget", provider: CountdownProvider()) { entry in
            CountdownWidgetView(entry: entry)
                .containerBackground(WidgetPalette.ink, for: .widget)
        }
        .configurationDisplayName("Quest countdown")
        .description("Days left until graduation day, refreshed every midnight.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}
