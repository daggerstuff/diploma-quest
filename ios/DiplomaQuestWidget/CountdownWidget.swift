import SwiftUI
import WidgetKit

enum WidgetPalette {
    static let ink = Color(red: 8 / 255, green: 6 / 255, blue: 18 / 255)
    static let panel = Color(red: 35 / 255, green: 30 / 255, blue: 62 / 255).opacity(0.86)
    static let border = Color.white.opacity(0.14)
    static let lineGold = Color(red: 1, green: 0.831, blue: 0.424).opacity(0.30)
    static let gold = Color(red: 1, green: 0.831, blue: 0.424)
    static let cream = Color.white
    static let mint = Color(red: 101 / 255, green: 215 / 255, blue: 175 / 255)
    static let sky = Color(red: 95 / 255, green: 224 / 255, blue: 219 / 255)
    static let slate = Color(red: 166 / 255, green: 158 / 255, blue: 189 / 255)
}

struct CountdownEntry: TimelineEntry {
    let date: Date
    let title: String
    let dateLabel: String
    let zone: TimeZone
    let target: Date?

    static let placeholder = CountdownEntry(
        date: .now,
        title: "GRADUATION DAY",
        dateLabel: "",
        zone: CountdownCalendar.defaultZone,
        target: nil
    )

    init(date: Date, title: String, dateLabel: String, zone: TimeZone, target: Date?) {
        self.date = date
        self.title = title
        self.dateLabel = dateLabel
        self.zone = zone
        self.target = target
    }

    init(payload: CountdownPayload, now: Date) {
        self.init(
            date: now,
            title: payload.title ?? "GRADUATION DAY",
            dateLabel: payload.dateLabel ?? "",
            zone: payload.zone,
            target: payload.targetInstant
        )
    }

    var reached: Bool { target.map { $0 <= date } ?? false }
    var unavailable: Bool { target == nil }
    var days: Int? { target.map { CountdownCalendar.daysUntil($0, from: date, in: zone) } }
    var daysNumber: String { days.map { String($0) } ?? "—" }
    var daysPadded: String { days.map { String(format: "%03d", $0) } ?? "—" }
    var timerTarget: Date? {
        guard let target, target > date else { return nil }
        return target
    }
}

enum CountdownFeed {
    static let horizonDays = 8
    static let refreshInterval: TimeInterval = 15 * 60

    static func entry(now: Date = .now) async -> CountdownEntry {
        guard let payload = await fetch() else { return unavailable(now: now) }
        return CountdownEntry(payload: payload, now: now)
    }

    /// WidgetKit may skip a refresh, so every midnight in the payload's own zone is precomputed and
    /// the day count turns over without the network. The target instant is added so `reached` flips
    /// on time as well.
    static func timeline(now: Date = .now) async -> Timeline<CountdownEntry> {
        guard let payload = await fetch() else {
            return Timeline(entries: [unavailable(now: now)], policy: .after(now.addingTimeInterval(refreshInterval)))
        }
        var entries = [CountdownEntry(payload: payload, now: now)]
        var boundary = now
        for _ in 0..<horizonDays {
            boundary = CountdownCalendar.nextMidnight(after: boundary, in: payload.zone)
            entries.append(CountdownEntry(payload: payload, now: boundary))
        }
        if let target = payload.targetInstant, target > now {
            entries.append(CountdownEntry(payload: payload, now: target))
            entries.sort { $0.date < $1.date }
        }
        // Replenishment is bounded on its own instead of following the last entry: the eight
        // midnight entries only cover a reload WidgetKit skips, so waiting for the last one would
        // keep an old server target (or an old title) on screen until a date months away.
        return Timeline(entries: entries, policy: .after(now.addingTimeInterval(refreshInterval)))
    }

    static func unavailable(now: Date) -> CountdownEntry {
        CountdownEntry(date: now, title: "GRADUATION DAY", dateLabel: "", zone: CountdownCalendar.defaultZone, target: nil)
    }

    private static func fetch() async -> CountdownPayload? {
        #if targetEnvironment(simulator)
        let simulator = true
        #else
        let simulator = false
        #endif
        let server = ServerOrigin.configuredURL(simulator: simulator)
        // A hung endpoint must not hold the widget's refresh open; the cache answers instead.
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 10
        config.timeoutIntervalForResource = 15
        guard let url = try? ServerOrigin.apiURL(serverURL: server, path: "countdown", allowSimulatorHTTP: simulator),
              let (data, response) = try? await URLSession(configuration: config).data(from: url),
              let http = response as? HTTPURLResponse,
              (200..<300).contains(http.statusCode),
              let payload = try? JSONDecoder().decode(CountdownPayload.self, from: data) else { return CountdownCache.load(for: server) }
        CountdownCache.save(payload, for: server)
        return payload
    }
}

struct CountdownProvider: TimelineProvider {
    func placeholder(in context: Context) -> CountdownEntry { .placeholder }

    func getSnapshot(in context: Context, completion: @escaping (CountdownEntry) -> Void) {
        Task { completion(await CountdownFeed.entry()) }
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CountdownEntry>) -> Void) {
        Task { completion(await CountdownFeed.timeline()) }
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

    private var dayLine: String {
        entry.unavailable ? "NO DATA" : entry.reached ? "THE DAY IS HERE" : "T-\(entry.daysNumber)D"
    }

    var body: some View {
        switch family {
        case .accessoryInline:
            Text(entry.unavailable ? "NO DATA" : entry.reached ? "GRADUATION DAY" : "T-\(entry.daysNumber)D")
        case .accessoryCircular:
            VStack(spacing: 0) {
                Text(entry.daysNumber).font(.system(size: 20, weight: .heavy, design: .rounded))
                Text("DAYS").font(.system(size: 7, weight: .semibold))
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title).font(.system(size: 11, weight: .semibold, design: .monospaced))
                Text(dayLine).font(.system(size: 16, weight: .heavy, design: .monospaced))
                if let timer = entry.timerTarget { countdownTimer(timer).font(.system(size: 10, design: .monospaced)) }
            }
        case .systemMedium:
            HStack(spacing: 14) {
                Text(entry.daysPadded)
                    .font(.system(size: 54, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(WidgetPalette.gold)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                VStack(alignment: .leading, spacing: 4) {
                    Text(entry.title)
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .tracking(0.8)
                        .foregroundStyle(WidgetPalette.sky)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text(entry.unavailable ? "NO DATA" : entry.reached ? "THE DAY IS HERE" : "DAYS TO GO")
                        .font(.system(size: 9, weight: .semibold, design: .monospaced))
                        .tracking(1.2)
                        .foregroundStyle(WidgetPalette.cream.opacity(0.65))
                    if entry.reached {
                        if !entry.dateLabel.isEmpty {
                            Text(entry.dateLabel).font(.system(size: 10, weight: .semibold)).foregroundStyle(WidgetPalette.slate)
                        }
                    } else if let timer = entry.timerTarget {
                        countdownTimer(timer)
                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                            .monospacedDigit()
                            .foregroundStyle(WidgetPalette.cream.opacity(0.88))
                    } else if !entry.dateLabel.isEmpty {
                        Text(entry.dateLabel).font(.system(size: 10, weight: .semibold)).foregroundStyle(WidgetPalette.slate)
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .padding(12)
        default:
            VStack(spacing: 4) {
                Text(entry.title)
                    .font(.system(size: 9, weight: .bold, design: .monospaced))
                    .tracking(0.8)
                    .foregroundStyle(WidgetPalette.sky)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(entry.daysPadded)
                    .font(.system(size: 42, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(WidgetPalette.gold)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(entry.unavailable ? "NO DATA" : entry.reached ? "THE DAY IS HERE" : "DAYS TO GO")
                    .font(.system(size: 8, weight: .semibold, design: .monospaced))
                    .tracking(1.2)
                    .foregroundStyle(WidgetPalette.cream.opacity(0.65))
                if entry.reached {
                    if !entry.dateLabel.isEmpty {
                        Text(entry.dateLabel)
                            .font(.system(size: 9))
                            .foregroundStyle(WidgetPalette.slate)
                    }
                } else if let timer = entry.timerTarget {
                    countdownTimer(timer)
                        .font(.system(size: 11, weight: .semibold, design: .rounded))
                        .foregroundStyle(WidgetPalette.cream.opacity(0.88))
                }
                if !entry.reached, !entry.dateLabel.isEmpty {
                    Text(entry.dateLabel)
                        .font(.system(size: 8.5, weight: .medium))
                        .foregroundStyle(WidgetPalette.slate)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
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
