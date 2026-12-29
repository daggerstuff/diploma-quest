import SwiftUI
import UIKit

enum ArcadeHaptics {
    private static let impact = UIImpactFeedbackGenerator(style: .medium)
    private static let selection = UISelectionFeedbackGenerator()
    private static let notify = UINotificationFeedbackGenerator()

    static func prepare() {
        impact.prepare()
        selection.prepare()
        notify.prepare()
    }

    static func spin() { impact.impactOccurred(intensity: 0.9) }
    static func stop() { selection.selectionChanged() }
    static func win() { notify.notificationOccurred(.success) }
    static func lose() { notify.notificationOccurred(.warning) }
    static func anticipate() {
        selection.selectionChanged()
        impact.impactOccurred(intensity: 0.4)
    }
    static func jackpot() {
        notify.notificationOccurred(.success)
        impact.impactOccurred(intensity: 1)
    }
}

struct PigUpRoomBackground: View {
    @Environment(\.questChristmas) private var christmas
    let fever: Bool

    var body: some View {
        ZStack {
            LinearGradient(
                colors: fever
                    ? [PigUpPalette.feverTop, PigUpPalette.feverDeep]
                    : [PigUpPalette.roomTop, PigUpPalette.roomDeep],
                startPoint: .top,
                endPoint: .bottom
            )
            RadialGradient(
                colors: [
                    (fever ? PigUpPalette.feverGlow : PigUpPalette.roomGlow).opacity(fever ? 0.38 : 0.55),
                    .clear
                ],
                center: UnitPoint(x: 0.5, y: 0.14),
                startRadius: 10,
                endRadius: 420
            )
            if christmas {
                RadialGradient(colors: [QuestTheme.christmasPine.opacity(0.30), .clear], center: UnitPoint(x: 0.92, y: 0.12), startRadius: 0, endRadius: 360)
                RadialGradient(colors: [QuestTheme.christmasBerry.opacity(0.18), .clear], center: UnitPoint(x: 0.06, y: 0.86), startRadius: 0, endRadius: 420)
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

enum PigUpPalette {
    static let roomTop = QuestTheme.roomMid
    static let roomDeep = QuestTheme.room
    static let roomGlow = QuestTheme.roomCrown
    static let feverTop = Color(red: 0.200, green: 0.133, blue: 0.302)
    static let feverDeep = Color(red: 0.063, green: 0.043, blue: 0.125)
    static let feverGlow = Color(red: 0.812, green: 0.416, blue: 0.651)
    static let goldBright = Color(red: 1.000, green: 0.953, blue: 0.847)
    static let goldBezel = QuestTheme.gold
    static let goldDeep = Color(red: 0.651, green: 0.420, blue: 0.157)
    static let goldInk = Color(red: 0.071, green: 0.055, blue: 0.157)
    static let grandTop = Color(red: 0.361, green: 0.227, blue: 0.110)
    static let grandBottom = Color(red: 0.165, green: 0.102, blue: 0.071)
    static let majorTop = Color(red: 0.431, green: 0.180, blue: 0.384)
    static let majorBottom = Color(red: 0.173, green: 0.078, blue: 0.220)
    static let minorTop = Color(red: 0.094, green: 0.227, blue: 0.361)
    static let minorBottom = Color(red: 0.059, green: 0.110, blue: 0.212)
    static let miniTop = Color(red: 0.110, green: 0.290, blue: 0.251)
    static let miniBottom = Color(red: 0.055, green: 0.149, blue: 0.141)
}

struct PigUpTierPlaque: View {
    let tier: String
    let value: String
    let subtitle: String
    let top: Color
    let bottom: Color

    var body: some View {
        VStack(spacing: 1) {
            Text(tier)
                .font(QuestFont.display(9, weight: .bold))
                .tracking(1)
                .foregroundStyle(PigUpPalette.goldBright)
            Text(value)
                .font(QuestFont.display(15, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(.white)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
            Text(subtitle)
                .font(.caption2.bold())
                .foregroundStyle(.white.opacity(0.88))
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 6)
        .padding(.horizontal, 6)
        .background(
            LinearGradient(colors: [top, bottom], startPoint: .top, endPoint: .bottom),
            in: RoundedRectangle(cornerRadius: 10, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .stroke(PigUpPalette.goldBezel, lineWidth: 1.5)
        )
    }
}

// One machine, two ways in: study earns tickets (free spins paid from the weekly allowance),
// arcade coins buy real spins at the chosen bet. The server owns every outcome.
struct ArcadeView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var lastSpin: CasinoSpinResult?
    @State private var recent: [RecentChip] = []
    @State private var message = "Match 3+ from the left on any of 20 lines."
    @State private var betPerLine = 1
    @State private var lines = 20
    @State private var busy = false
    @State private var spinning = false
    @State private var settledReels = 0
    // Celebration layer: the settled receipt's tier drives the cabinet glow, the coin
    // arc and the stinger; the nonce re-arms the one-shot overlay per spin.
    @State private var winTier: ArcadeWinTier = .t0
    @State private var fxNonce = 0
    @State private var fxDate = Date()
    @State private var fxAmount = 0
    @State private var boardFrame: CGRect = .zero
    @State private var walletFrame: CGRect = .zero
    // Win-meter count-up (docs/CELEBRATION.md): the banner's payout figure counts
    // 0 → the server's exact payout; reduced motion shows it settled.
    @State private var payoutBanner: (payout: Int, tickets: Int)?
    @State private var displayPayout = 0
    // T3 takeover: the jackpot/5-kind receipt gets its own full-stage cover.
    @State private var t3Takeover: ArcadeT3Takeover?
    @State private var error: String?
    @AppStorage("dq.arcade.turbo") private var turbo = false

    private var machine: CasinoState? { api.state.casino }
    // Ambient loops run only while the arcade is foregrounded, motion is allowed
    // and no spin is in flight (docs/CELEBRATION.md).
    private var ambientOn: Bool { scenePhase == .active && !reduceMotion && !spinning }
    private var arcadeCoins: Int { api.state.player?.arcadeCoins ?? 0 }
    private var studyCoins: Int { api.state.player?.studyCoins ?? 0 }
    private var tickets: Int { machine?.spins ?? 0 }
    private var freeRespins: Int { machine?.freeRespins ?? 0 }
    private var totalBet: Int { betPerLine * lines }
    private var betOptions: [Int] { machine?.betOptions ?? [1, 2, 5, 10] }
    private var maxLines: Int { machine?.maxLines ?? 20 }
    var body: some View {
        if api.state.player == nil {
            VStack(spacing: 14) {
                PageHeader(eyebrow: "Play money only", title: "The Arcade")
                QuestPanel {
                    Text("The machine is cold until you join.").font(.headline)
                    Text("Finish signing in or onboarding from the Home tab, then come back for the machine. No coins move until your player profile exists.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .questCanvas { PigUpRoomBackground(fever: false) }
            .navigationTitle("The Arcade")
            .navigationBarTitleDisplayMode(.inline)
        } else {
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        PageHeader(eyebrow: "Ellie's Arcade", title: "The Arcade")
                        pigUpCrown
                        walletPanel
                        retentionPanel
                        bonusPanel
                        machinePanel
                        if let boss = machine?.boss {
                            bossCard(boss)
                        }
                    }
                    .padding(16)
                }
                .coordinateSpace(name: "arcade")
                .onPreferenceChange(ArcadeFrameKey.self) { frames in
                    if let board = frames["board"] { boardFrame = board }
                    if let wallet = frames["wallet"] { walletFrame = wallet }
                }
                .overlay(alignment: .topLeading) {
                    if fxNonce > 0 && boardFrame != .zero && walletFrame != .zero {
                        CelebrationArc(
                            tier: winTier,
                            amount: fxAmount,
                            start: fxDate,
                            coinCount: fxCoinCount,
                            from: CGPoint(x: boardFrame.midX, y: boardFrame.midY),
                            to: CGPoint(x: walletFrame.midX, y: walletFrame.midY)
                        )
                        .allowsHitTesting(false)
                    }
                }
                .questCanvas {
                    ZStack {
                        PigUpRoomBackground(fever: feverMode)
                        if ambientOn { AmbientArcade() }
                    }
                }
                .navigationTitle("The Arcade")
                .navigationBarTitleDisplayMode(.inline)
                .fullScreenCover(item: $t3Takeover) { takeover in
                    ArcadeT3View(takeover: takeover)
                }
                .task {
                    await api.refresh()
                    await maybeVisit()
                }
                .alert("The Arcade", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                    Button("OK") { error = nil }
                } message: { Text(error ?? "") }
            }
        }
    }

    private func payFive(_ symbol: String) -> String {
        if let payout = machine?.paytable?[symbol]?["5"], payout > 0 { return "\(payout)×" }
        return "—"
    }

    // Tier plaques follow the active machine's top three paytable symbols.
    private var tierSymbols: [String] {
        let ranked = (machine?.paytable ?? [:])
            .filter { $0.key != "wild" && $0.key != "star" }
            .sorted { ($0.value["5"] ?? 0) > ($1.value["5"] ?? 0) }
            .map(\.key)
        return ranked.count >= 3 ? Array(ranked.prefix(3)) : ["diamond", "seven", "bell"]
    }

    private var pigUpCrown: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "GRAND",
                    value: "\(machine?.room ?? 0)/\(machine?.roomCap ?? 4000)",
                    subtitle: "Weekly Vault",
                    top: PigUpPalette.grandTop,
                    bottom: PigUpPalette.grandBottom
                )
                PigUpTierPlaque(
                    tier: "MAJOR",
                    value: payFive(tierSymbols[0]),
                    subtitle: "5 of a Kind · \(machineGlyphs?[tierSymbols[0]] ?? tierSymbols[0].capitalized)",
                    top: PigUpPalette.majorTop,
                    bottom: PigUpPalette.majorBottom
                )
            }
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "MINOR",
                    value: payFive(tierSymbols[1]),
                    subtitle: "5 of a Kind · \(machineGlyphs?[tierSymbols[1]] ?? tierSymbols[1].capitalized)",
                    top: PigUpPalette.minorTop,
                    bottom: PigUpPalette.minorBottom
                )
                PigUpTierPlaque(
                    tier: "MINI",
                    value: "10",
                    subtitle: "3+ \(machineGlyphs?["star"] ?? "Stars")",
                    top: PigUpPalette.miniTop,
                    bottom: PigUpPalette.miniBottom
                )
            }
        }
    }

    private var walletPanel: some View {
        QuestPanel {
            HStack(spacing: 10) {
                MetricView(caption: "Tickets", number: "\(tickets)", icon: "ticket.fill")
                MetricView(caption: "Arcade coins", number: "\(arcadeCoins)", icon: "circle.hexagongrid.fill")
                    .background(GeometryReader { proxy in
                        Color.clear.preference(key: ArcadeFrameKey.self, value: ["wallet": proxy.frame(in: .named("arcade"))])
                    })
            }
            HStack(spacing: 10) {
                MetricView(caption: "Study coins", number: "\(studyCoins)", icon: "banknote.fill")
                MetricView(caption: "Weekly vault", number: "\(machine?.room ?? 0)/\(machine?.roomCap ?? 4000)", icon: "building.columns.fill")
            }
            HStack(spacing: 10) {
                MetricView(caption: "Vault jackpot", number: "\(machine?.jackpot?.pool ?? 0)", icon: "bolt.fill")
                MetricView(caption: "Arcade level", number: "LV \(machine?.level?.level ?? 1)", icon: "star.fill")
                if let respins = machine?.freeRespins, respins > 0 {
                    MetricView(caption: "Free respins", number: "\(respins)", icon: "arrow.clockwise.circle.fill")
                }
            }
            Text("Tickets come from studying and pay from the weekly vault. Arcade coins are play money — they never redeem for study coins.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    private func cell(_ symbol: String?, reel: Int, row: Int, settled: Bool) -> some View {
        let highlighted = winCells.contains("\(reel)-\(row)")
        return Group {
            if spinning && !settled && !reduceMotion {
                TimelineView(.animation(minimumInterval: turbo ? 0.05 : 0.09)) { context in
                    let tick = Int(context.date.timeIntervalSinceReferenceDate * (turbo ? 16 : 11) + Double(reel * 3 + row)) % previewPool.count
                    symbolArt(previewPool[tick])
                }
            } else {
                symbolArt(symbol)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 46)
        .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(highlighted ? QuestTheme.gold.opacity(0.22) : QuestTheme.line.opacity(0.6)))
        .overlay(RoundedRectangle(cornerRadius: 8, style: .continuous).stroke(highlighted ? QuestTheme.gold : .clear, lineWidth: 2))
    }

    @ViewBuilder
    private func symbolArt(_ symbol: String?) -> some View {
        if let symbol, let glyph = machineGlyphs?[symbol] {
            Text(glyph)
                .font(QuestFont.pixel(symbol == "pi" ? 14 : 16))
                .foregroundStyle(symbol == "wild" || symbol == "pi" ? QuestTheme.sky : QuestTheme.gold)
        } else if let icon = symbolIcon(symbol) {
            Image(systemName: icon)
                .font(.system(size: 22))
                .foregroundStyle(symbolTint(symbol))
        } else {
            Text(symbolText(symbol))
                .font(QuestFont.pixel(symbol == "ten" ? 8 : 11))
                .foregroundStyle(symbolTint(symbol))
        }
    }

    private var recentStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(recent.suffix(4).reversed()) { item in
                    Text(item.text)
                        .font(QuestFont.pixel(7))
                        .padding(.horizontal, 8).padding(.vertical, 6)
                        .background(item.won ? QuestTheme.gold.opacity(0.2) : QuestTheme.ink.opacity(0.5), in: Capsule())
                }
            }
        }
    }

    private func bossCard(_ boss: BossState) -> some View {
        QuestPanel {
            Text("WORLD BOSS\(boss.slain ? " · SLAIN" : "")").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text(boss.name).font(.headline)
            Text("\(boss.hp)/\(boss.maxHp) HP · \(boss.bounty)-coin bounty").font(.subheadline).foregroundStyle(.secondary)
            if boss.slain {
                Text("Defeated this week — the Game Master can fund a new one.")
                    .font(.caption).foregroundStyle(.secondary)
            } else {
                ActionButton(
                    title: "Strike · 1 ticket",
                    symbol: "bolt.fill",
                    disabled: busy || spinning || tickets < 1 || (machine?.room ?? 0) <= 0
                ) {
                    Task { await strikeBoss() }
                }
            }
        }
    }

    private func strikeBoss() async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.bossStrike()
            message = receipt.slain
                ? "\(receipt.boss.name) is slain! +\(receipt.coins) arcade coins."
                : "Hit for \(receipt.damage) — \(receipt.boss.name) has \(receipt.hp) HP left. +\(receipt.coins) coins."
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private func buyTickets() async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            _ = try await api.casinoBuy(item: "spins")
            message = "Five tickets loaded."
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private func spin(mode: String) async {
        guard !busy, !spinning else { return }
        if mode == "ticket", tickets < 1, freeRespins < 1 { return }
        if mode == "ticket", (machine?.room ?? 0) <= 0 { return }
        if mode == "coins", arcadeCoins < totalBet, freeRespins < 1 { return }
        busy = true
        spinning = true
        settledReels = 0
        fxNonce = 0
        winTier = .t0
        fxAmount = 0
        payoutBanner = nil
        displayPayout = 0
        t3Takeover = nil
        error = nil
        ArcadeHaptics.prepare()
        ArcadeHaptics.spin()
        do {
            let result = try await api.casinoSpin(mode: mode, betPerLine: betPerLine, lines: lines)
            if mode == "coins" { betPerLine = result.betPerLine; lines = result.lines }
            lastSpin = result
            await settleSpin(result)
            let chipText = result.payout > 0 ? "WIN \(result.payout)" : (result.ticketsWon > 0 ? "+\(result.ticketsWon) TKT" : "NO WIN")
            recent.append(RecentChip(text: chipText, won: result.payout > 0 || result.ticketsWon > 0))
            if recent.count > 4 { recent.removeFirst(recent.count - 4) }
            payoutBanner = result.payout > 0 ? (result.payout, result.ticketsWon) : nil
            if result.payout > 0 {
                displayPayout = 0
                let target = result.payout
                Task { @MainActor in
                    try? await Task.sleep(nanoseconds: 50_000_000)
                    if reduceMotion {
                        displayPayout = target
                    } else {
                        withAnimation(.easeOut(duration: 0.8)) { displayPayout = target }
                    }
                }
            }
            message = result.payout > 0
                ? "Paid \(result.payout) arcade coins.\(result.ticketsWon > 0 ? " Plus \(result.ticketsWon) tickets." : "")"
                : (result.ticketsWon > 0 ? "Scatter bonus — \(result.ticketsWon) tickets." : "No win this time.")
            let jackpot = result.jackpotPaid ?? 0
            if result.winTier == .t3 {
                t3Takeover = ArcadeT3Takeover(
                    total: jackpot + result.payout,
                    vault: jackpot > 0,
                    levelLine: result.levelUp.map { "Arcade level \($0.level) · +\($0.gift) coins" }
                )
            } else {
                let beat: CelebrationBeat?
                if let levelUp = result.levelUp {
                    beat = CelebrationBeat.arcadeLevel(level: levelUp.level, giftCoins: levelUp.gift)
                } else if result.winTier == .t2 {
                    beat = CelebrationBeat.bigWin(payout: result.payout, totalBet: result.effectiveBet)
                } else {
                    beat = CelebrationBeat.spin(result, glyphs: machineGlyphs)
                }
                if let beat = beat { api.celebration = beat }
            }
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
        spinning = false
    }

    private func symbolIcon(_ symbol: String?) -> String? {
        switch symbol {
        case "diamond": return "diamond.fill"
        case "bell": return "bell.fill"
        case "cherry": return "heart.fill"
        case "lemon": return "leaf.fill"
        case "orange": return "circle.fill"
        case "star": return "star.fill"
        default: return nil
        }
    }

    private func symbolText(_ symbol: String?) -> String {
        guard let symbol else { return "—" }
        switch symbol {
        case "seven": return "7"
        case "wild": return "WILD"
        case "a", "k", "q", "j": return symbol.uppercased()
        case "ten": return "10"
        default: return symbolIcon(symbol) == nil ? symbol.uppercased() : symbol.capitalized
        }
    }

    private func symbolTint(_ symbol: String?) -> Color {
        guard let symbol else { return QuestTheme.muted }
        switch symbol {
        case "diamond": return QuestTheme.sky
        case "seven", "star": return QuestTheme.gold
        case "bell", "lemon": return QuestTheme.mint
        case "cherry": return Color(red: 1, green: 0.45, blue: 0.62)
        case "orange": return Color(red: 1, green: 0.65, blue: 0.25)
        case "wild": return Color(red: 1, green: 0.55, blue: 0.75)
        default: return QuestTheme.fg
        }
    }
}

extension ArcadeView {
    private var feverMode: Bool {
        if let spin = lastSpin { return spin.payout > 0 || spin.ticketsWon > 0 }
        let round = persistedRound
        return (round?.payout ?? 0) > 0 || (round?.ticketsWon ?? 0) > 0
    }
    private var revealDone: Bool { !spinning || settledReels >= 5 }
    private var fxCoinCount: Int {
        switch winTier {
        case .t3: return 48
        case .t2: return 24
        case .t1: return 10
        case .t0: return 0
        }
    }
    // Arcade Evolution M3: the active machine drives glyphs, name and paytable.
    private var activeMachine: CasinoMachine? {
        machine?.machines?.first { $0.id == machine?.machine }
    }
    private var machineGlyphs: [String: String]? { activeMachine?.glyphs }
    private var machineName: String { activeMachine?.name ?? "ELLIE'S SLOTS" }
    // A persisted round from another machine keeps its own symbols; don't render it
    // under this machine's glyph set.
    private var persistedRound: HighRollerRound? {
        guard let round = machine?.lastRound else { return nil }
        let roundMachine = round.machine ?? "ellies-slots"
        let currentMachine = machine?.machine ?? "ellies-slots"
        return roundMachine == currentMachine ? round : nil
    }
    private var reels: [[String?]] { lastSpin?.reels ?? persistedRound?.reels ?? [] }
    private var winCells: Set<String> {
        guard revealDone else { return [] }
        let cells = (lastSpin?.wins ?? persistedRound?.wins ?? []).flatMap { $0.cells ?? [] }.filter { $0.count >= 2 }
        return Set(cells.map { "\($0[0])-\($0[1])" })
    }
    private var previewPool: [String] {
        guard let glyphs = machineGlyphs else {
            return ["diamond", "seven", "bell", "cherry", "lemon", "orange", "a", "k", "q", "j", "ten", "wild", "star"]
        }
        let paying = glyphs.keys.filter { $0 != "wild" && $0 != "star" }.sorted()
        return paying.isEmpty ? ["zero"] : paying
    }

    // Reel reveal plus the celebration-layer settle: the last reel decelerates with an
    // anticipation haptic only when the payline rule says it mattered; the settled
    // receipt's win tier drives haptics and arms the one-shot coin-arc overlay.
    private func settleSpin(_ result: CasinoSpinResult) async {
        if reduceMotion {
            settledReels = 5
        } else {
            let anticipate =
                !turbo && result.lastReelMattered(
                    paylines: activeMachine?.paylines,
                    wild: activeMachine?.wild ?? "wild",
                    scatter: activeMachine?.scatter ?? "star",
                    lines: result.lines
                )
            for reel in 0..<5 {
                if reel == 4 && anticipate { ArcadeHaptics.anticipate() }
                settledReels = reel + 1
                ArcadeHaptics.stop()
                let beat =
                    reel == 4
                        ? (anticipate ? 300 : (turbo ? 60 : 130))
                        : (turbo ? 40 : 90)
                try? await Task.sleep(for: .milliseconds(beat))
            }
        }
        winTier = result.winTier
        fxAmount = result.payout + (result.jackpotPaid ?? 0)
        if winTier != .t0 && !reduceMotion {
            fxDate = Date()
            fxNonce += 1
        } else {
            fxNonce = 0
        }
        switch result.winTier {
        case .t3, .t2:
            ArcadeHaptics.jackpot()
        case .t1:
            if result.ticketsWon > 0 { ArcadeHaptics.jackpot() } else { ArcadeHaptics.win() }
        case .t0:
            ArcadeHaptics.lose()
        }
    }

    // Arcade Evolution M1: the House Gift and Coin Cache settle through casino/visit on
    // arcade entry; Study Offers claim through casino/offer/claim. The gift is a bonus —
    // a failed visit stays silent rather than surfacing as an arcade error.
    private var retentionPanel: some View {
        let gift = machine?.gift
        let cache = machine?.cache
        let offers = machine?.offers ?? []
        let giftAvailable = gift?.available == true
        let cacheCoins = cache?.coins ?? 0
        return Group {
            if giftAvailable || cacheCoins > 0 || !offers.isEmpty {
                QuestPanel {
                    if giftAvailable || cacheCoins > 0 {
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(
                                    giftAvailable && gift?.first == true
                                        ? "Welcome to the arcade — \(gift?.amount ?? 0) coins inside"
                                        : giftAvailable
                                            ? "House gift — \(gift?.amount ?? 0) coins inside"
                                            : "+\(cacheCoins) coins trickled into the cache"
                                )
                                .font(.subheadline.weight(.semibold))
                                if cacheCoins > 0 {
                                    Text("Coin cache pays out on visit — it refills hourly.")
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            ActionButton(title: "Collect", symbol: "gift.fill", disabled: busy || spinning) {
                                Task { await visitArcade() }
                            }
                        }
                    }
                    ForEach(offers) { offer in
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(offer.label).font(.subheadline.weight(.semibold)).lineLimit(1)
                                Text("\(offer.detail) · \(offerRewardText(offer.reward))")
                                    .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                            }
                            Spacer()
                            let ready = offer.progress == 1 && !offer.claimed
                            Button(offer.claimed ? "Done" : (ready ? "Claim" : "Study")) {
                                Task { await claimOffer(offer.kind) }
                            }
                            .font(.caption.weight(.bold))
                            .foregroundStyle(ready ? QuestTheme.gold : .secondary)
                            .disabled(!ready || busy || spinning)
                        }
                    }
                }
            }
        }
    }

    private func offerRewardText(_ reward: CasinoOfferReward) -> String {
        [reward.coins.map { "+\($0) coins" }, reward.tickets.map { "+\($0) tickets" }]
            .compactMap { $0 }.joined(separator: " · ")
    }

    private func maybeVisit() async {
        let gift = machine?.gift
        let cacheCoins = machine?.cache?.coins ?? 0
        guard gift?.available == true || cacheCoins > 0 else { return }
        await visitArcade()
    }

    private func visitArcade() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let receipt = try await api.casinoVisit()
            let parts = [
                receipt.gift > 0 ? "House gift +\(receipt.gift)" : nil,
                receipt.cacheCoins > 0 ? "coin cache +\(receipt.cacheCoins)" : nil
            ].compactMap { $0 }
            if receipt.coins > 0 {
                message = (parts.isEmpty ? "Arcade coins collected." : parts.joined(separator: " · ") + " arcade coins.")
            }
        } catch {
            // Silent: the gift is a bonus and must never block the machine.
        }
    }

    // Arcade Evolution M3: the picker posts casino/machine; the server refuses a
    // locked machine with 409 before anything spends, so a failed switch is free.
    private func selectMachine(_ id: String) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            _ = try await api.casinoSelectMachine(id)
            lastSpin = nil
            fxNonce = 0
            winTier = .t0
            fxAmount = 0
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private func claimOffer(_ kind: String) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.casinoOfferClaim(kind: kind)
            let parts = [
                receipt.reward.coins.map { "+\($0) arcade coins" },
                receipt.reward.tickets.map { "+\($0) tickets" }
            ].compactMap { $0 }
            message = "Study offer complete" + (parts.isEmpty ? "." : " — " + parts.joined(separator: " · ") + ".")
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    // Arcade Evolution M2: the Vault Jackpot meter, comped respins and the bonus chest.
    // The chest's prizes were fixed at spin settle — the pick is cosmetic, and a
    // Scholar's chest swaps in one review question instead of a flat prize.
    private var bonusPanel: some View {
        let jackpot = machine?.jackpot?.pool ?? 0
        let respins = machine?.freeRespins ?? 0
        let bonus = machine?.bonus
        let pending = bonus?.pending == true && bonus?.picked == false
        let picked = bonus?.picked == true
        let scholar = bonus?.scholar
        return Group {
            if jackpot > 0 || respins > 0 || bonus != nil {
                QuestPanel {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 10) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Vault jackpot · \(jackpot) coins")
                                    .font(.subheadline.weight(.semibold))
                                Text("Any 5-of-a-kind wins the pot — half of each unspent weekly allowance rolls in.")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                        }
                        if respins > 0 {
                            Text("+\(respins) free respin\(respins == 1 ? "" : "s") banked — the next spin\(respins == 1 ? "" : "s") cost nothing.")
                                .font(.caption.weight(.semibold)).foregroundStyle(QuestTheme.mint)
                        }
                        if pending, let bonus {
                            Text("Bonus chest — four of a kind cracked it open. Pick one:")
                                .font(.caption.weight(.bold)).foregroundStyle(QuestTheme.gold)
                            HStack(spacing: 8) {
                                ForEach(0..<(bonus.options ?? 3), id: \.self) { choice in
                                    Button("Chest \(choice + 1)") { Task { await pickBonus(choice) } }
                                        .font(.caption.bold())
                                        .foregroundStyle(QuestTheme.ink)
                                        .frame(minHeight: QuestContrast.minimumTarget)
                                        .padding(.horizontal, 14).padding(.vertical, 8)
                                        .background(QuestTheme.gold, in: Capsule())
                                        .disabled(busy || spinning)
                                }
                            }
                        }
                        if picked, let prize = bonus?.prize {
                            Text("Chest prize: \(chestPrizeText(prize))")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        if let scholar {
                            Text("Scholar's Bonus")
                                .font(.caption.weight(.bold)).foregroundStyle(QuestTheme.gold)
                            Text(scholar.question).font(.subheadline.weight(.medium))
                            Text("\(scholar.course) · \(scholar.module)")
                                .font(.caption).foregroundStyle(.secondary)
                            ForEach(Array(scholar.options.enumerated()), id: \.offset) { index, option in
                                Button(option) { Task { await answerScholar(index) } }
                                    .font(.subheadline)
                                    .foregroundStyle(QuestTheme.fg)
                                    .frame(maxWidth: .infinity, minHeight: QuestContrast.minimumTarget, alignment: .leading)
                                    .padding(8)
                                    .background(QuestTheme.ink.opacity(0.55), in: RoundedRectangle(cornerRadius: 10))
                                    .disabled(busy || spinning)
                            }
                            Text("Correct doubles the chest's coin prize; wrong still pays the base. Counts toward today's review limit.")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func chestPrizeText(_ prize: CasinoBonusPrize) -> String {
        switch prize.kind {
        case "coins": return "+\(prize.coins ?? 0) arcade coins"
        case "tickets": return "+\(prize.spins ?? 0) ticket\(prize.spins == 1 ? "" : "s")"
        case "respins": return "+\(prize.count ?? 0) free respin\(prize.count == 1 ? "" : "s")"
        case "scholar": return "the Scholar's question"
        default: return "opened"
        }
    }

    private func pickBonus(_ choice: Int) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.casinoBonusPick(choice: choice)
            if receipt.scholar != nil {
                message = "Scholar's question — \(receipt.scholar?.course.isEmpty == false ? receipt.scholar!.course : (receipt.scholar?.module.isEmpty == false ? receipt.scholar!.module : "review set"))."
            } else {
                message = "Chest prize — \(receipt.prize.map(chestPrizeText) ?? "opened")."
            }
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private func answerScholar(_ choice: Int) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.casinoBonusAnswer(choice: choice)
            if receipt.voided == true {
                message = "That review set changed — the question is void."
            } else if receipt.capped == true {
                message = "Daily review limit reached — the chest pays its base +\(receipt.paid) coins."
            } else {
                message = receipt.correct
                    ? "Correct! +\(receipt.paid) arcade coins."
                    : "Not quite — the chest still pays +\(receipt.paid) coins."
            }
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private var machinePanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(machineName)
                    .font(QuestFont.display(14, weight: .bold))
                    .foregroundStyle(PigUpPalette.goldBright)
                Spacer()
                Text("5 × 3 · \(maxLines) LINES")
                    .font(QuestFont.pixel(8))
                    .foregroundStyle(PigUpPalette.goldInk)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(PigUpPalette.goldBezel, in: Capsule())
            }
            QuestProgress(value: Double(machine?.room ?? 0), total: Double(max(1, machine?.roomCap ?? 4000)), height: 8)
            if let machines = machine?.machines, machines.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(machines) { option in
                            Button {
                                Task { await selectMachine(option.id) }
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text((option.featured == true ? "★ " : "") + option.name)
                                        .font(.caption.weight(.bold))
                                        .foregroundStyle(option.locked ? .secondary : PigUpPalette.goldBright)
                                    Text(option.locked ? "Locked — \(option.unlockHint ?? "")" : (option.subtitle ?? ""))
                                        .font(.caption2)
                                        .foregroundStyle(.secondary)
                                        .lineLimit(2)
                                }
                                .padding(.horizontal, 10).padding(.vertical, 6)
                                .background(
                                    option.id == machine?.machine ? QuestTheme.gold.opacity(0.18) : QuestTheme.ink.opacity(0.4),
                                    in: RoundedRectangle(cornerRadius: 10)
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 10)
                                        .stroke(option.id == machine?.machine ? QuestTheme.gold : .clear, lineWidth: 1.5)
                                )
                            }
                            .buttonStyle(.plain)
                            .disabled(option.locked || busy || spinning)
                        }
                    }
                }
            }
            machineGrid
            Picker("Bet per line", selection: $betPerLine) {
                ForEach(betOptions, id: \.self) { option in
                    Text("\(option)").tag(option)
                }
            }
            .pickerStyle(.segmented)
            .disabled(busy || spinning)
            Stepper("Paylines \(lines)", value: $lines, in: 1...maxLines)
                .disabled(busy || spinning)
            Text("Ticket spins are free and fixed at 1 × 20 lines. A coin spin bets \(totalBet) and pays with no weekly cap.")
                .font(.caption).foregroundStyle(.secondary)
            HStack(spacing: 10) {
                ActionButton(
                    title: spinning ? "SPINNING…" : (machine?.room ?? 0) <= 0 ? "VAULT EMPTY" : tickets > 0 ? "FREE SPIN ×\(tickets)" : "FREE RESPIN ×\(freeRespins)",
                    symbol: "ticket.fill",
                    disabled: busy || spinning || (tickets < 1 && freeRespins < 1) || (machine?.room ?? 0) <= 0
                ) {
                    Task { await spin(mode: "ticket") }
                }
                ActionButton(
                    title: spinning ? "SPINNING…" : "SPIN · \(totalBet)",
                    symbol: "arrow.triangle.2.circlepath",
                    disabled: busy || spinning || (arcadeCoins < totalBet && freeRespins < 1)
                ) {
                    Task { await spin(mode: "coins") }
                }
            }
            if (machine?.room ?? 0) <= 0 {
                Text("Weekly vault empty — it refills Monday. Your tickets stay saved for it.")
                    .font(.caption).foregroundStyle(QuestTheme.gold)
            }
            if arcadeCoins < totalBet && freeRespins < 1 {
                Text("Not enough arcade coins for that bet. Spin free with tickets or lower the bet.")
                    .font(.caption).foregroundStyle(QuestTheme.gold)
            }
            HStack {
                Button("5 tickets · 100 coins") { Task { await buyTickets() } }
                    .font(.caption.bold())
                    .foregroundStyle(PigUpPalette.goldBright)
                    .disabled(busy || arcadeCoins < 100)
                Spacer()
                Toggle("Turbo reels", isOn: $turbo)
                    .font(.caption.bold())
                    .foregroundStyle(PigUpPalette.goldBright)
                    .tint(QuestTheme.gold)
                    .fixedSize()
            }
            Group {
                if let banner = payoutBanner {
                    Text("Paid \(displayPayout) arcade coins.\(banner.tickets > 0 ? " Plus \(banner.tickets) tickets." : "")")
                        .monospacedDigit()
                        .contentTransition(.numericText())
                } else {
                    Text(message)
                }
            }
                .font(.subheadline).foregroundStyle(QuestTheme.gold)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(10)
                .background(QuestTheme.ink.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(QuestTheme.lineGold, lineWidth: 1))
            if !recent.isEmpty {
                recentStrip
            }
            DisclosureGroup("Paytable & rules") {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Match 3+ of a kind from the left on any active line. WILD substitutes for every paying symbol.")
                    Text("Three or more \(machineGlyphs?["star"] ?? "stars") anywhere in view award 10 tickets.")
                    Text("Ticket winnings pay from the weekly vault (\(machine?.roomCap ?? 4000) coins). Coin winnings pay without limit.")
                }
                .font(.caption).foregroundStyle(.secondary)
                .padding(.top, 6)
            }
            .font(.caption.bold()).foregroundStyle(PigUpPalette.goldBright)
        }
        .padding(14)
        .background(
            (feverMode ? PigUpPalette.feverTop : QuestTheme.card).opacity(0.86),
            in: RoundedRectangle(cornerRadius: 18, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .stroke(PigUpPalette.goldBezel.opacity(0.55), lineWidth: 1.5)
        )
    }

    private var machineGrid: some View {
        ZStack {
            HStack(spacing: 6) {
                ForEach(0..<5, id: \.self) { reel in
                    VStack(spacing: 6) {
                        ForEach(0..<3, id: \.self) { row in
                            cell(
                                reels.indices.contains(reel) && reels[reel].indices.contains(row) ? reels[reel][row] : nil,
                                reel: reel,
                                row: row,
                                settled: !spinning || reel < settledReels
                            )
                        }
                    }
                }
            }
            Canvas { context, size in
                for win in revealDone ? (lastSpin?.wins ?? persistedRound?.wins ?? []) : [] {
                    guard let cells = win.cells, cells.count >= 3 else { continue }
                    var path = Path()
                    for (index, cell) in cells.enumerated() where cell.count == 2 {
                        let point = CGPoint(
                            x: (CGFloat(cell[0]) + 0.5) / 5 * size.width,
                            y: (CGFloat(cell[1]) + 0.5) / 3 * size.height
                        )
                        if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
                    }
                    context.stroke(path, with: .color(PigUpPalette.goldBright.opacity(0.32)), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
                    context.stroke(path, with: .color(PigUpPalette.goldBezel), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                }
            }
            .allowsHitTesting(false)
        }
        .padding(10)
        .frame(maxWidth: .infinity)
        .background(GeometryReader { proxy in
            Color.clear.preference(key: ArcadeFrameKey.self, value: ["board": proxy.frame(in: .named("arcade"))])
        })
        .background(
            RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous)
                .fill((feverMode ? PigUpPalette.feverDeep : PigUpPalette.roomDeep).opacity(0.92))
        )
        .overlay(
            RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous)
                .strokeBorder(
                    LinearGradient(
                        colors: [PigUpPalette.goldBright, PigUpPalette.goldBezel, PigUpPalette.goldDeep],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    lineWidth: 3
                )
        )
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            revealDone
                ? "Five reels, three rows. \(reels.flatMap { $0 }.compactMap { $0 }.joined(separator: ", "))."
                : "Five reels, three rows, spinning."
        )
        .task(id: fxNonce) {
            guard fxNonce > 0 else { return }
            try? await Task.sleep(for: .milliseconds(1600))
            if !Task.isCancelled {
                fxNonce = 0
                winTier = .t0
            }
        }
    }

}
