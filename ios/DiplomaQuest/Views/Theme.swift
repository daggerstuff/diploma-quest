import SwiftUI

private struct QuestChristmasKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var questChristmas: Bool {
        get { self[QuestChristmasKey.self] }
        set { self[QuestChristmasKey.self] = newValue }
    }
}

// The lock page's design language, carried to the iOS client: one OLED night, three ambient
// lights, a masked skyline and grain, frosted glass with 1px light borders, pill chrome,
// Outfit for titles and Plus Jakarta Sans for copy, with Press Start 2P kept for labels.
// Every value mirrors `server/public/style.css` (`--lock-*` and `--radius-*`), so the web
// client, the countdown PWA and this client read as the same surface.
enum QuestTheme {
    /// Contrast swatches stay the source of truth for ink-on-violet; the tests assert them.
    static let background = Color(red: QuestContrast.canvas.red, green: QuestContrast.canvas.green, blue: QuestContrast.canvas.blue)
    static let violet = Color(red: QuestContrast.violet.red, green: QuestContrast.violet.green, blue: QuestContrast.violet.blue)
    static let ink = Color(red: QuestContrast.ink.red, green: QuestContrast.ink.green, blue: QuestContrast.ink.blue)
    static let gold = Color(red: 1, green: 0.831, blue: 0.424)

    static let room = Color(red: 8 / 255, green: 6 / 255, blue: 18 / 255)
    static let roomMid = Color(red: 16 / 255, green: 15 / 255, blue: 36 / 255)
    static let roomCrown = Color(red: 59 / 255, green: 35 / 255, blue: 99 / 255)
    static let roomViolet = Color(red: 42 / 255, green: 26 / 255, blue: 77 / 255)
    static let roomBlue = Color(red: 24 / 255, green: 48 / 255, blue: 80 / 255)

    static let card = Color(red: 35 / 255, green: 30 / 255, blue: 62 / 255)
    static let line = Color.white.opacity(0.14)
    static let lineGold = gold.opacity(0.30)
    static let sheen = Color.white.opacity(0.12)
    static let fg = Color.white
    static let fgDim = Color(red: 0.953, green: 0.937, blue: 1)
    static let muted = Color(red: 0.651, green: 0.620, blue: 0.741)

    static let mint = Color(red: 0.396, green: 0.843, blue: 0.686)
    static let sky = Color(red: 0.373, green: 0.878, blue: 0.855)
    static let goldDeep = Color(red: 0.961, green: 0.620, blue: 0.043)
    static let danger = Color(red: 1, green: 0.58, blue: 0.52)
    static let christmasPine = Color(red: 47 / 255, green: 143 / 255, blue: 111 / 255)
    static let christmasBerry = Color(red: 217 / 255, green: 74 / 255, blue: 74 / 255)
    static let christmasFrost = Color(red: 232 / 255, green: 247 / 255, blue: 1)

    static let glass = LinearGradient(
        colors: [Color(red: 42 / 255, green: 35 / 255, blue: 74 / 255).opacity(0.62), Color(red: 16 / 255, green: 15 / 255, blue: 34 / 255).opacity(0.86)],
        startPoint: .top, endPoint: .bottom
    )
    static let goldGradient = LinearGradient(colors: [gold, goldDeep], startPoint: .topLeading, endPoint: .bottomTrailing)
    static let progressGradient = LinearGradient(colors: [mint, gold], startPoint: .leading, endPoint: .trailing)
    static let crownGlow = RadialGradient(colors: [roomCrown.opacity(0.85), .clear], center: .top, startRadius: 0, endRadius: 620)

    static let cardRadius: CGFloat = 20
    static let controlRadius: CGFloat = 12
}

/// `Font.custom` falls back to the system face when a file is missing from the bundle, so a
/// registration slip degrades the type instead of crashing a screen.
enum QuestFont {
    static func display(_ size: CGFloat, weight: Font.Weight = .bold) -> Font {
        .custom(displayName(weight), size: size, relativeTo: .title)
    }

    static func body(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        .custom(bodyName(weight), size: size, relativeTo: .body)
    }

    static func pixel(_ size: CGFloat) -> Font {
        .custom("PressStart2P-Regular", size: size, relativeTo: .caption)
    }

    private static func displayName(_ weight: Font.Weight) -> String {
        switch weight {
        case .black, .heavy, .bold: return "OutfitThin-Bold"
        case .semibold, .medium: return "OutfitThin-SemiBold"
        default: return "OutfitThin-Regular"
        }
    }

    private static func bodyName(_ weight: Font.Weight) -> String {
        switch weight {
        case .black, .heavy, .bold: return "PlusJakartaSans-Bold"
        case .semibold: return "PlusJakartaSans-SemiBold"
        case .medium: return "PlusJakartaSans-Medium"
        default: return "PlusJakartaSans-Regular"
        }
    }
}

struct AmbientRoom: View {
    @Environment(\.questChristmas) private var christmas
    var body: some View {
        ZStack {
            QuestTheme.room
            QuestTheme.crownGlow
            RadialGradient(colors: [QuestTheme.roomViolet.opacity(0.65), .clear], center: UnitPoint(x: 0.04, y: 0.18), startRadius: 0, endRadius: 430)
            RadialGradient(colors: [QuestTheme.roomBlue.opacity(0.55), .clear], center: UnitPoint(x: 0.98, y: 0.84), startRadius: 0, endRadius: 470)
            LinearGradient(colors: [Color(red: 21 / 255, green: 17 / 255, blue: 41 / 255), QuestTheme.room], startPoint: .top, endPoint: .bottom).opacity(0.55)
            SkylineShape()
                .fill(QuestTheme.roomCrown.opacity(0.55))
                .mask(LinearGradient(colors: [.clear, .black.opacity(0.9)], startPoint: .top, endPoint: .bottom))
                .frame(maxHeight: .infinity, alignment: .bottom)
                .allowsHitTesting(false)
            GrainField()
            if christmas {
                RadialGradient(colors: [QuestTheme.christmasPine.opacity(0.34), .clear], center: UnitPoint(x: 0.92, y: 0.12), startRadius: 0, endRadius: 360)
                RadialGradient(colors: [QuestTheme.christmasBerry.opacity(0.20), .clear], center: UnitPoint(x: 0.06, y: 0.86), startRadius: 0, endRadius: 420)
                Rectangle()
                    .fill(ImagePaint(image: Image("SnowPattern"), scale: 0.5))
                    .opacity(0.16)
                    .blendMode(.screen)
                    .allowsHitTesting(false)
            }
        }
        .ignoresSafeArea()
    }
}

/// Deterministic pseudo-random so the room looks identical on every launch.
private struct SeededRandom {
    private var state: UInt64
    init(seed: UInt64) { state = seed | 1 }
    mutating func next() -> Double {
        state = state &* 6364136223846793005 &+ 1442695040888963407
        return Double((state >> 33) & 0xFFFF) / Double(0xFFFF)
    }
}

private struct SkylineShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        var random = SeededRandom(seed: 0x51CE)
        var x = rect.minX
        while x < rect.maxX {
            let width = 16 + random.next() * 44
            let height = 30 + random.next() * 140
            path.addRect(CGRect(x: x, y: rect.maxY - height, width: width, height: height))
            x += width + 4 + random.next() * 12
        }
        return path
    }
}

private struct GrainField: View {
    var body: some View {
        Canvas { context, size in
            var random = SeededRandom(seed: 0x5EED)
            let count = min(1800, Int(size.width * size.height / 2600))
            for _ in 0..<count {
                let x = random.next() * size.width
                let y = random.next() * size.height
                let alpha = 0.02 + random.next() * 0.045
                context.fill(Path(CGRect(x: x, y: y, width: 1, height: 1)), with: .color(.white.opacity(alpha)))
            }
        }
        .blendMode(.overlay)
        .allowsHitTesting(false)
    }
}

struct QuestPanel<Content: View>: View {
    @Environment(\.questChristmas) private var christmas
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                ZStack {
                    RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous).fill(QuestTheme.glass)
                    if christmas {
                        RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous)
                            .fill(ImagePaint(image: Image("SnowPattern"), scale: 0.5))
                            .opacity(0.08)
                            .blendMode(.screen)
                    }
                }
            )
            .overlay(
                RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous)
                    .strokeBorder(QuestTheme.line, lineWidth: 1)
            )
            .shadow(color: .black.opacity(0.55), radius: 24, x: 0, y: 18)
    }
}

struct MetricView: View {
    let caption: String
    let number: String
    let icon: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        QuestPanel {
            Image(systemName: icon).foregroundStyle(QuestTheme.gold)
            Text(number).font(QuestFont.display(24, weight: .bold)).monospacedDigit().foregroundStyle(QuestTheme.fg).lineLimit(1).minimumScaleFactor(0.6).contentTransition(.numericText())
                .animation(reduceMotion ? nil : Animation.easeOut(duration: 0.6), value: number)
            Text(caption).font(QuestFont.body(12)).foregroundStyle(QuestTheme.muted)
        }
    }
}

struct ActionButton: View {
    let title: String
    let symbol: String
    var disabled = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(QuestFont.body(15, weight: .bold))
                .frame(maxWidth: .infinity, minHeight: QuestContrast.minimumTarget)
                .padding(.horizontal, 16)
                .background(
                    Capsule().fill(disabled ? AnyShapeStyle(Color.white.opacity(0.10)) : AnyShapeStyle(QuestTheme.goldGradient))
                )
                .overlay(Capsule().strokeBorder(disabled ? QuestTheme.line : QuestTheme.gold.opacity(0.9), lineWidth: 1))
                .foregroundStyle(disabled ? QuestTheme.muted : QuestTheme.ink)
                .shadow(color: QuestTheme.gold.opacity(disabled ? 0 : 0.35), radius: 16, x: 0, y: 6)
        }
        .disabled(disabled)
    }
}

/// borderedProminent labels violet white (~3:1, failing); this style pairs ink on violet like the rest of the theme.
struct QuestVioletButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(QuestFont.body(15, weight: .bold))
            .foregroundStyle(QuestTheme.ink)
            .padding(.horizontal, 18)
            .frame(minHeight: QuestContrast.minimumTarget)
            .background(isEnabled ? QuestTheme.violet : QuestTheme.violet.opacity(0.35), in: RoundedRectangle(cornerRadius: 12))
            .opacity(configuration.isPressed && isEnabled ? 0.85 : 1)
    }
}

struct PageHeader: View {
    let eyebrow: String
    let title: String
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(eyebrow.uppercased())
                .font(QuestFont.pixel(9))
                .tracking(1.2)
                .foregroundStyle(QuestTheme.sky)
                .padding(.horizontal, 11)
                .padding(.vertical, 5)
                .background(Capsule().fill(QuestTheme.sky.opacity(0.10)))
                .overlay(Capsule().strokeBorder(QuestTheme.sky.opacity(0.28), lineWidth: 1))
            Text(title)
                .font(QuestFont.display(34, weight: .bold))
                .foregroundStyle(QuestTheme.fg)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct QuestProgress: View {
    var value: Double
    var total: Double
    var height: CGFloat = 9
    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.black.opacity(0.45))
                Capsule().strokeBorder(Color.white.opacity(0.10), lineWidth: 1)
                Capsule()
                    .fill(QuestTheme.progressGradient)
                    .frame(width: max(0, min(1, total > 0 ? value / total : 0)) * geometry.size.width)
                    .shadow(color: QuestTheme.mint.opacity(0.45), radius: 8)
            }
        }
        .frame(height: height)
    }
}

/// The dashboard's live countdown card. Every number is the server's: `days` is recomputed
/// with the same calendar rule the app already uses at midnight, and the clock counts down to
/// the server's target instant in the countdown's own zone, never the device zone.
struct LockCountdownCard: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var payload: CountdownPayload?
    @State private var loadFailed = false
    @State private var reloading = false

    private func reload() async {
        reloading = true
        defer { reloading = false }
        payload = CountdownCache.load(for: api.serverURL)
        await api.refreshCountdown()
        payload = CountdownCache.load(for: api.serverURL)
        loadFailed = payload == nil
    }

    private func days(at now: Date) -> Int {
        guard let payload else { return 0 }
        guard let target = payload.targetInstant else { return payload.days ?? 0 }
        return CountdownCalendar.daysUntil(target, from: now, in: payload.zone)
    }

    private var credits: Double { api.state.player?.credits ?? 0 }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                badge
                Spacer(minLength: 8)
                if payload == nil {
                        Text(loadFailed ? "OFFLINE" : "SYNCING").font(QuestFont.pixel(8)).tracking(1).foregroundStyle(QuestTheme.muted)
                } else {
                    HStack(spacing: 6) {
                        Circle().fill(QuestTheme.mint).frame(width: 8, height: 8)
                            .shadow(color: QuestTheme.mint, radius: 5)
                        Text("LIVE").font(QuestFont.pixel(8)).tracking(1).foregroundStyle(QuestTheme.mint)
                    }
                }
            }
            count
            if let label = payload?.dateLabel, !label.isEmpty {
                Text(label).font(QuestFont.body(12)).foregroundStyle(QuestTheme.muted).frame(maxWidth: .infinity, alignment: .center)
            }
            QuestProgress(value: min(24, credits), total: 24)
            if api.state.player == nil {
                Text("Loading your ledger…")
                    .font(QuestFont.body(11.5)).foregroundStyle(QuestTheme.fgDim.opacity(0.78))
                    .frame(maxWidth: .infinity, alignment: .center)
            } else {
                Text("\(formattedCredits) / 24 credits earned \u{00B7} \(Int((min(24, credits) / 24 * 100).rounded()))%")
                    .font(QuestFont.body(11.5)).foregroundStyle(QuestTheme.fgDim.opacity(0.78))
                    .frame(maxWidth: .infinity, alignment: .center)
            }
            gate
        }
        .padding(20)
        .background(QuestTheme.glass, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .strokeBorder(QuestTheme.lineGold, lineWidth: 1)
        )
        .background(
            RadialGradient(colors: [QuestTheme.roomCrown.opacity(0.35), .clear], center: .top, startRadius: 0, endRadius: 260)
                .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        )
        .shadow(color: .black.opacity(0.55), radius: 26, x: 0, y: 20)
        .task { await reload() }
    }

    private var badge: some View {
        HStack(spacing: 7) {
            Image(systemName: "graduationcap.fill").font(.system(size: 11))
            Text("GRADUATION DAY").font(QuestFont.pixel(9)).tracking(1)
        }
        .foregroundStyle(QuestTheme.fg)
        .padding(.horizontal, 13)
        .padding(.vertical, 6)
        .background(Capsule().fill(Color.white.opacity(0.08)))
        .overlay(Capsule().strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
    }

    @ViewBuilder private var count: some View {
        // Both numbers live in the timeline: across midnight the day must roll with the clock,
        // not keep yesterday's value until the view happens to be rebuilt.
        if payload == nil {
            VStack(spacing: 6) {
                Text("--")
                    .font(QuestFont.display(66, weight: .bold))
                    .foregroundStyle(QuestTheme.gold.opacity(0.35))
                Text("DAYS").font(QuestFont.pixel(8)).tracking(2).foregroundStyle(Color.white.opacity(0.55))
                if loadFailed {
                    Button(reloading ? "Retrying…" : "Couldn't reach the countdown. Retry") { Task { await reload() } }
                        .font(QuestFont.body(12, weight: .semibold))
                        .foregroundStyle(QuestTheme.gold)
                        .frame(minHeight: QuestContrast.minimumTarget)
                        .disabled(reloading)
                        .padding(.top, 4)
                }
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .accessibilityLabel(loadFailed ? "Countdown unavailable" : "Countdown loading")
        } else {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            HStack(alignment: .lastTextBaseline, spacing: 14) {
                VStack(spacing: 6) {
                    Text("\(days(at: context.date))")
                        .font(QuestFont.display(66, weight: .bold))
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.55)
                        .foregroundStyle(QuestTheme.gold)
                        .shadow(color: QuestTheme.gold.opacity(0.22), radius: 16, x: 0, y: 8)
                    Text("DAYS").font(QuestFont.pixel(8)).tracking(2).foregroundStyle(Color.white.opacity(0.55))
                }
                Text(remaining(context.date))
                    .font(QuestFont.display(20, weight: .semibold))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.55)
                    .foregroundStyle(Color.white.opacity(0.82))
                    .padding(.bottom, 16)
            }
            .frame(maxWidth: .infinity, alignment: .center)
        }
        }
    }

    @ViewBuilder private var gate: some View {
        if let player = api.state.player, let nextRank = player.nextRank {
            HStack(spacing: 7) {
                Image(systemName: "sparkle").font(.system(size: 11))
                Text("Next rank: \(nextRank)" + (player.nextRankLevel.map { " \u{00B7} Level \($0)" } ?? ""))
                    .lineLimit(1)
            }
            .font(QuestFont.body(11.5, weight: .semibold))
            .foregroundStyle(QuestTheme.sky)
            .padding(.horizontal, 13)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity)
            .background(Capsule().fill(QuestTheme.sky.opacity(0.08)))
            .overlay(Capsule().strokeBorder(QuestTheme.sky.opacity(0.25), lineWidth: 1))
        }
    }

    /// 0.5-credit courses exist, so a half credit must not round away.
    private var formattedCredits: String {
        let shown = min(24, credits)
        return shown == shown.rounded() ? String(format: "%.0f", shown) : String(format: "%.1f", shown)
    }

    private func remaining(_ now: Date) -> String {
        guard let target = payload?.targetInstant else { return "--:--:--" }
        let seconds = max(0, Int(target.timeIntervalSince(now))) % 86_400
        return String(format: "%02d:%02d:%02d", seconds / 3600, (seconds % 3600) / 60, seconds % 60)
    }
}

extension View {
    func questCanvas() -> some View {
        self.background(AmbientRoom()).preferredColorScheme(.dark)
    }

    func questCanvas<Background: View>(@ViewBuilder background: () -> Background) -> some View {
        self.background(background()).preferredColorScheme(.dark)
    }
}

/// Gear frame ids map to the same accent colors the web and Android clients use.
func gearFrameColor(_ frame: String?) -> Color {
    switch frame {
    case "frame-gilded": return QuestTheme.gold
    case "frame-ember": return Color(red: 1, green: 0.541, blue: 0.235)
    case "frame-hoard": return Color(red: 0.78, green: 0.49, blue: 1)
    case "frame-frost": return QuestTheme.christmasFrost
    default: return QuestTheme.line
    }
}

/// Power expiries arrive as ISO instants; render them in the device's locale.
func powerExpiryLabel(_ expiresAt: String) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = formatter.date(from: expiresAt) ?? ISO8601DateFormatter().date(from: expiresAt) else { return expiresAt }
    return date.formatted(date: .abbreviated, time: .shortened)
}
