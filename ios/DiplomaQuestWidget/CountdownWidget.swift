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

    /// The last payload the server answered, kept in the App Group beside the origin. A widget
    /// refresh can land while the phone is offline or the server is restarting, and a failed fetch
    /// used to blank the surface to `NO DATA` even though the target had not moved; replaying the
    /// last answer keeps the countdown counting until a live one replaces it.
    ///
    /// Only a payload the server actually sent is stored: a first-ever run with no network has
    /// nothing honest to show and still reads `NO DATA`.
    enum CountdownCache {
        private static let prefix = "dq.countdown.cache."

        /// Keyed by the origin that answered, not by the feature: the app can be pointed at a
        /// different server, and one shared key replayed the previous server's countdown on the
        /// new one's first failed fetch, so a switch kept showing the countdown it promised to
        /// leave behind.
        static func key(for server: String) -> String { prefix + server }

        static func save(_ payload: CountdownPayload, for server: String) {
            guard let data = try? JSONEncoder().encode(payload) else { return }
            ServerOrigin.sharedStore()?.set(data, forKey: key(for: server))
        }

        static func load(for server: String) -> CountdownPayload? {
            guard let data = ServerOrigin.sharedStore()?.data(forKey: key(for: server)) else { return nil }
            return try? JSONDecoder().decode(CountdownPayload.self, from: data)
        }
    }

    private static func fetch() async -> CountdownPayload? {
        #if targetEnvironment(simulator)
        let simulator = true
        #else
        let simulator = false
        #endif
        let server = ServerOrigin.configuredURL(simulator: simulator)
        guard let url = try? ServerOrigin.apiURL(serverURL: server, path: "countdown", allowSimulatorHTTP: simulator),
              let (data, response) = try? await URLSession.shared.data(from: url),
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
        default:
            VStack(spacing: 4) {
                Text(entry.title)
                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                    .foregroundStyle(WidgetPalette.sky)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Text(entry.daysPadded)
                    .font(.system(size: 40, weight: .heavy, design: .monospaced))
                    .foregroundStyle(WidgetPalette.gold)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text(entry.unavailable ? "NO DATA" : entry.reached ? "THE DAY IS HERE" : "DAYS TO GO")
                    .font(.system(size: 8, weight: .semibold, design: .monospaced))
                    .foregroundStyle(WidgetPalette.cream)
                if entry.reached {
                    Text(entry.dateLabel)
                        .font(.system(size: 9))
                        .foregroundStyle(WidgetPalette.slate)
                } else if let timer = entry.timerTarget {
                    countdownTimer(timer)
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
