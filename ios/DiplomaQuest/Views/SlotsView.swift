import SwiftUI
import UIKit

private let arcadeSymbols = ["bag", "stack", "attack", "raid", "shield", "energy"]

// Casino feel parity with the web cue synth and the Android ArcadeFeedback pool: haptic
// cues only, no audio, so they never fight VoiceOver or silent mode.
enum ArcadeHaptics {
    private static let impact = UIImpactFeedbackGenerator(style: .medium)
    private static let tap = UIImpactFeedbackGenerator(style: .light)
    private static let selection = UISelectionFeedbackGenerator()
    private static let notify = UINotificationFeedbackGenerator()

    static func prepare() {
        impact.prepare()
        tap.prepare()
        selection.prepare()
        notify.prepare()
    }

    static func spin() { impact.impactOccurred(intensity: 0.9) }
    static func stop() { selection.selectionChanged() }
    static func dig() { tap.impactOccurred() }
    static func win() { notify.notificationOccurred(.success) }
    static func lose() { notify.notificationOccurred(.warning) }
    static func jackpot() {
        notify.notificationOccurred(.success)
        impact.impactOccurred(intensity: 1)
    }
}

private struct RecentTurn: Identifiable {
    let id = UUID()
    let spin: SpinReceipt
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

struct ArcadeView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var lastSpin: SpinReceipt?
    @State private var lastDig: DigReceipt?
    @State private var lastGamble: GambleReceipt?
    @State private var recentTurns: [RecentTurn] = []
    @State private var message = "Pull the lever when you are ready."
    @State private var busy = false
    @State private var spinning = false
    @State private var stoppedReels = 0
    @State private var leverPull: CGFloat = 0
    @State private var diggingHole: Int?
    @State private var spinRefillLeft = 0
    @State private var error: String?
    @AppStorage("dq.arcade.turbo") private var turbo = false

    private var casino: CasinoState? { api.state.casino }
    private var raidActive: Bool { casino?.raid != nil }
    private var arcadeCoins: Int { api.state.player?.arcadeCoins ?? 0 }
    private var studyCoins: Int { api.state.player?.studyCoins ?? 0 }
    private var canSpin: Bool { !busy && !spinning && casino?.raid == nil && (casino?.spins ?? 0) >= 1 }

    private var feverMode: Bool {
        raidActive || lastSpin?.jackpot == true || (lastSpin?.result.coins ?? 0) > 0
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    PageHeader(eyebrow: "Ellie's Arcade", title: "The Arcade")
                    pigUpCrown
                    stage
                    hud
                    machine
                    NavigationLink("High Roller · 20 paylines", destination: HighRollerView())
                        .font(.subheadline.bold())
                        .foregroundStyle(PigUpPalette.goldBright)
                    if let raid = casino?.raid {
                        raidBoard(raid)
                    } else if let gamble = lastGamble {
                        gambleBanner(gamble)
                    } else if let dig = lastDig {
                        digBanner(dig)
                    }
                    collection
                    if let boss = casino?.boss {
                        bossCard(boss)
                    }
                }
                .padding(16)
            }
            .questCanvas { PigUpRoomBackground(fever: feverMode) }
            .navigationTitle("Ellie's Arcade")
            .navigationBarTitleDisplayMode(.inline)
            .task { await api.refresh() }
            .task(id: refillKey) { await runRefillCountdown() }
            .alert("Arcade", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK") { error = nil }
            } message: { Text(error ?? "") }
        }
    }
}

private extension ArcadeView {
    private var pigUpCrown: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "GRAND",
                    value: "\(casino?.room ?? 0)/\(casino?.roomCap ?? 60)",
                    subtitle: "Weekly Vault",
                    top: PigUpPalette.grandTop,
                    bottom: PigUpPalette.grandBottom
                )
                PigUpTierPlaque(
                    tier: "MAJOR",
                    value: "\(max(0, casino?.rivalHp ?? 0))/\(casino?.rivalMaxHp ?? 1)",
                    subtitle: "Tier \((casino?.rivalTier ?? 0) + 1) Camp",
                    top: PigUpPalette.majorTop,
                    bottom: PigUpPalette.majorBottom
                )
            }
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "MINOR",
                    value: "\(arcadeCoins)",
                    subtitle: "Arcade Coins",
                    top: PigUpPalette.minorTop,
                    bottom: PigUpPalette.minorBottom
                )
                PigUpTierPlaque(
                    tier: "MINI",
                    value: "\(casino?.spins ?? 0)",
                    subtitle: spinRefillLeft > 0 ? "+1 in \(refillClock)" : "\(casino?.shields ?? 0) Shields",
                    top: PigUpPalette.miniTop,
                    bottom: PigUpPalette.miniBottom
                )
            }
        }
    }

    private var stage: some View {
        ZStack(alignment: .bottomLeading) {
            if reduceMotion {
                stageScene
            } else {
                TimelineView(.animation(minimumInterval: 1 / 24)) { context in
                    stageScene
                        .overlay {
                            Canvas { ctx, size in
                                let t = context.date.timeIntervalSinceReferenceDate
                                for mote in 0..<18 {
                                    let px = (CGFloat(mote) / 18) * size.width + CGFloat(sin(t * 0.6 + Double(mote))) * 16
                                    let py = size.height * (0.28 + 0.5 * CGFloat(0.5 + 0.5 * sin(t * 0.9 + Double(mote) * 1.7)))
                                    let rect = CGRect(x: px, y: py, width: 3, height: 3)
                                    ctx.fill(Path(ellipseIn: rect), with: .color(QuestTheme.gold.opacity(0.75)))
                                }
                            }
                        }
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("THE LIT VALLEY").font(QuestFont.pixel(8)).tracking(2).foregroundStyle(QuestTheme.sky)
                Text(casino?.rivalName ?? "A quiet camp").font(QuestFont.display(24, weight: .bold))
                Text("\(max(0, casino?.rivalHp ?? 0)) / \(casino?.rivalMaxHp ?? 1) HP · tier \((casino?.rivalTier ?? 0) + 1) · vault \(casino?.rivalVault ?? 0)")
                    .font(.caption).foregroundStyle(QuestTheme.fgDim)
            }
            .padding(14)
        }
        .frame(height: 168)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(QuestTheme.gold.opacity(0.5), lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Rival camp \(casino?.rivalName ?? "none")")
    }

    private var stageScene: some View {
        ZStack {
            LinearGradient(colors: [QuestTheme.roomCrown.opacity(0.45), QuestTheme.card, QuestTheme.room], startPoint: .top, endPoint: .bottom)
            Canvas { ctx, size in
                let ground = size.height * 0.72
                var path = Path()
                path.move(to: CGPoint(x: 0, y: ground))
                path.addLine(to: CGPoint(x: size.width * 0.22, y: size.height * 0.42))
                path.addLine(to: CGPoint(x: size.width * 0.42, y: ground))
                path.closeSubpath()
                ctx.fill(path, with: .color(QuestTheme.roomMid))
                var tent = Path()
                tent.move(to: CGPoint(x: size.width * 0.52, y: ground))
                tent.addLine(to: CGPoint(x: size.width * 0.64, y: size.height * 0.50))
                tent.addLine(to: CGPoint(x: size.width * 0.76, y: ground))
                tent.closeSubpath()
                ctx.fill(tent, with: .color(QuestTheme.violet))
                ctx.fill(Path(CGRect(x: size.width * 0.61, y: ground - 8, width: 18, height: 8)), with: .color(QuestTheme.gold))
            }
        }
        .clipped()
    }

    private var hud: some View {
        QuestPanel {
            HStack(spacing: 10) {
                MetricView(caption: "Spins", number: "\(casino?.spins ?? 0)/\(casino?.spinsCap ?? 50)", icon: "die.face.5.fill")
                MetricView(caption: "Shields", number: "\(casino?.shields ?? 0)", icon: "shield.fill")
            }
            if spinRefillLeft > 0 {
                Text("Next free spin in \(refillClock)")
                    .font(.caption.bold().monospacedDigit())
                    .foregroundStyle(QuestTheme.mint)
            }
            HStack(spacing: 10) {
                MetricView(caption: "Arcade coins", number: "\(arcadeCoins)", icon: "circle.hexagongrid.fill")
                MetricView(caption: "Study coins", number: "\(studyCoins)", icon: "banknote.fill")
            }
            HStack(spacing: 10) {
                Button("+5 spins · 20") { Task { await buy("spins") } }
                    .disabled(busy || arcadeCoins < 20)
                Button("+1 shield · 30") { Task { await buy("shield") } }
                    .disabled(busy || arcadeCoins < 30)
            }
            .font(.caption.bold())
            Text("Arcade coins are play money. Study coins are funded and redeem in Rewards.")
                .font(.caption).foregroundStyle(.secondary)
        }
    }

    private var machine: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("ELLIE'S SLOTS")
                    .font(QuestFont.display(14, weight: .bold))
                    .foregroundStyle(PigUpPalette.goldBright)
                Spacer()
                Text(raidActive ? "BONUS RAID" : "COIN UP · \(casino?.room ?? 0)/\(casino?.roomCap ?? 60)")
                    .font(QuestFont.pixel(8))
                    .foregroundStyle(PigUpPalette.goldInk)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(PigUpPalette.goldBezel, in: Capsule())
            }
            QuestProgress(value: Double(casino?.room ?? 0), total: Double(max(1, casino?.roomCap ?? 60)), height: 8)
            HStack(spacing: 10) {
                ForEach(0..<3, id: \.self) { index in
                    slotReel(index)
                }
                lever
            }
            .padding(10)
            .background(
                (feverMode ? PigUpPalette.feverDeep : PigUpPalette.roomDeep).opacity(0.92),
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(
                        LinearGradient(
                            colors: [PigUpPalette.goldBright, PigUpPalette.goldBezel, PigUpPalette.goldDeep],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: 3
                    )
            )
            .gesture(
                DragGesture()
                    .onEnded { value in
                        if value.translation.height < -40 { Task { await spin() } }
                    }
            )
            messageBanner
            ActionButton(
                title: raidActive ? "Finish your raid first" : (spinning ? "SPINNING…" : "SPIN"),
                symbol: "arrow.triangle.2.circlepath",
                disabled: !canSpin
            ) { Task { await spin() } }
            Toggle("Turbo reels", isOn: $turbo)
                .font(.caption.bold())
                .foregroundStyle(PigUpPalette.goldBright)
                .tint(QuestTheme.gold)
            if !recentTurns.isEmpty {
                recentStrip
            }
            DisclosureGroup("How the machine pays") {
                VStack(alignment: .leading, spacing: 6) {
                    payLine("3 alike", "jackpot payout and bonus effects")
                    payLine("Pouches and coin stacks", "arcade coins from the weekly allowance")
                    payLine("Hammers", "damage the rival camp; three hits level it")
                    payLine("Raid flags", "open a four-spot treasure dig")
                    payLine("Shields", "block a rival counter-raid")
                    payLine("Energy", "extra spins")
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

    private func payLine(_ title: String, _ detail: String) -> some View {
        Text("\(title) — \(detail)")
    }

    private var messageBanner: some View {
        Text(message)
            .font(.subheadline).foregroundStyle(QuestTheme.gold)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(QuestTheme.ink.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(QuestTheme.lineGold, lineWidth: 1))
    }

    private var recentStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(recentTurns.suffix(5).reversed()) { turn in
                    VStack(spacing: 3) {
                        HStack(spacing: 2) {
                            ForEach(0..<min(3, turn.spin.reels.count), id: \.self) { index in
                                Image(systemName: symbolIcon(turn.spin.reels[index])).font(.system(size: 11))
                            }
                        }
                        Text(recentResult(turn.spin)).font(QuestFont.pixel(7))
                    }
                    .padding(7)
                    .background(
                        turn.spin.result.coins > 0 || turn.spin.jackpot
                            || turn.spin.result.spinsDelta > 0 || turn.spin.result.shieldDelta > 0
                            ? QuestTheme.gold.opacity(0.18) : QuestTheme.ink.opacity(0.5),
                        in: RoundedRectangle(cornerRadius: 10)
                    )
                }
            }
        }
    }

    private func slotReel(_ index: Int) -> some View {
        let stopped = !spinning || stoppedReels > index
        let symbol = (lastSpin?.reels.count ?? 0) > index && stopped ? lastSpin?.reels[index] : nil
        let won = stopped && (lastSpin?.jackpot == true || (lastSpin?.result.coins ?? 0) > 0)
        let near = (lastSpin?.reels.count ?? 0) >= 2 && lastSpin?.reels[0] == lastSpin?.reels[1]
        let anticipating = index == 2 && spinning && stoppedReels == 2 && near
        return VStack(spacing: 6) {
            ZStack {
                if spinning && !stopped && !reduceMotion {
                    TimelineView(.animation(minimumInterval: turbo ? 0.04 : 0.08)) { context in
                        let tick = Int(context.date.timeIntervalSinceReferenceDate * (turbo ? 18 : 12)) % arcadeSymbols.count
                        Image(systemName: symbolIcon(arcadeSymbols[tick]))
                            .font(.system(size: 30))
                            .foregroundStyle(anticipating ? PigUpPalette.feverGlow : QuestTheme.gold)
                    }
                } else {
                    Image(systemName: symbolIcon(symbol))
                        .font(.system(size: 34))
                        .foregroundStyle(symbol == nil ? .secondary : QuestTheme.gold)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 58)
            .background(QuestTheme.background.opacity(0.8), in: RoundedRectangle(cornerRadius: 14))
            .overlay(
                RoundedRectangle(cornerRadius: 14)
                    .stroke(anticipating ? PigUpPalette.feverGlow : (won ? QuestTheme.gold : QuestTheme.gold.opacity(0.35)), lineWidth: anticipating || won ? 2 : 1)
            )
            Text(symbol ?? (spinning ? "…" : "?"))
                .font(.caption2.bold())
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Reel \(index + 1), \(symbolName(symbol, spinning: spinning))")
    }

    private var lever: some View {
        VStack(spacing: 2) {
            Text("PULL").font(QuestFont.pixel(7)).foregroundStyle(QuestTheme.gold)
            Capsule().fill(QuestTheme.gold).frame(width: 6, height: 54 + leverPull)
            Circle().fill(QuestTheme.violet).frame(width: 18, height: 18)
        }
        .frame(width: 44, height: 88)
        .contentShape(Rectangle())
        .opacity(canSpin ? 1 : 0.45)
        .onTapGesture { if canSpin { Task { await spin() } } }
        .gesture(
            DragGesture()
                .onChanged { value in leverPull = canSpin ? min(44, max(0, value.translation.height * 0.6)) : 0 }
                .onEnded { value in
                    leverPull = 0
                    if value.translation.height > 26, canSpin { Task { await spin() } }
                }
        )
        .accessibilityLabel("Spin the reels")
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Double-tap to spin, or drag down")
    }

    private func raidBoard(_ raid: CasinoRaid) -> some View {
        QuestPanel {
            HStack {
                Text(raid.digs >= 3 ? "RAID CLEARED" : "TREASURE RAID")
                    .font(QuestFont.pixel(10)).tracking(1.5).foregroundStyle(QuestTheme.gold)
                Spacer()
                Text("\(min(3, raid.digs))/3 digs")
                    .font(QuestFont.pixel(8)).foregroundStyle(QuestTheme.mint)
            }
            QuestProgress(value: Double(min(3, raid.digs)), total: 3, height: 8)
            Text(raidHint(raid))
                .font(.caption).foregroundStyle(.secondary)
            if raid.digs < 3 {
                Text("Digging the trapped spot costs 3 arcade coins, or a spin when your arcade wallet is empty, and ends the raid.")
                    .font(.caption2).foregroundStyle(.secondary)
            }
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(Array(raid.holes.enumerated()), id: \.offset) { index, hole in
                    digTile(index: index, hole: hole, raid: raid)
                }
            }
            if raid.digs >= 3 {
                HStack(spacing: 10) {
                    Button("Bank \(raid.bank ?? 0)") { Task { await gamble(false) } }
                    Button("Risk it for double") { Task { await gamble(true) } }
                }
                .font(.subheadline.bold())
                .disabled(busy)
            }
            if let dig = lastDig {
                digBanner(dig)
            }
        }
    }

    private func raidHint(_ raid: CasinoRaid) -> String {
        if raid.digs >= 3 { return "All three digs are yours. Bank it or risk it for double." }
        if let safe = raid.scoutedHole { return "Ellie checked spot \(safe + 1): no trap. Treasure is not guaranteed." }
        return "Three digs. One spot is trapped."
    }

    private func digTile(index: Int, hole: CasinoHole, raid: CasinoRaid) -> some View {
        let pending = diggingHole == index
        let safe = !hole.dug && raid.scoutedHole == index
        return Button {
            Task { await dig(index) }
        } label: {
            VStack(spacing: 4) {
                Image(systemName: hole.dug ? "checkmark.circle.fill" : (pending ? "ellipsis.circle.fill" : "shovel.fill"))
                    .font(.title3)
                    .foregroundStyle(hole.dug ? QuestTheme.mint : (pending ? QuestTheme.gold : QuestTheme.sky))
                Text(tileLabel(index: index, hole: hole, pending: pending, safe: safe))
                    .font(.caption.bold())
            }
            .frame(maxWidth: .infinity, minHeight: 62)
            .background(QuestTheme.background, in: RoundedRectangle(cornerRadius: 12))
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .stroke(hole.dug ? QuestTheme.mint : (pending ? QuestTheme.gold : (safe ? QuestTheme.sky : QuestTheme.line)), lineWidth: hole.dug || pending || safe ? 2 : 1)
            )
        }
        .disabled(hole.dug || pending || busy || raid.digs >= 3)
        .accessibilityLabel("Dig spot \(index + 1), \(tileLabel(index: index, hole: hole, pending: pending, safe: safe))")
    }

    private func tileLabel(index: Int, hole: CasinoHole, pending: Bool, safe: Bool) -> String {
        if hole.dug { return "\(hole.loot ?? 0)" }
        if pending { return "DIGGING…" }
        if safe { return "Spot \(index + 1) · Safe" }
        return "Spot \(index + 1)"
    }

    private func digBanner(_ dig: DigReceipt) -> some View {
        Text(dig.trap == true ? "A trap sprang — the raid is over." : (dig.done ? "Final dig +\(dig.loot). Bank it or risk it." : "Dug up \(dig.loot) arcade coins."))
            .font(.caption).foregroundStyle(QuestTheme.gold)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10)
            .background(QuestTheme.ink.opacity(0.55), in: RoundedRectangle(cornerRadius: 12))
    }

    private func gambleBanner(_ gamble: GambleReceipt) -> some View {
        let label = gamble.risk
            ? (gamble.won == true ? "DOUBLE OR NOTHING · +\(gamble.payout) coins" : "DOUBLE OR NOTHING · lost \(gamble.bank) coins")
            : "RAID BANKED · +\(gamble.payout) coins"
        return Text(label)
            .font(.subheadline.bold())
            .foregroundStyle(gamble.payout > 0 ? QuestTheme.gold : QuestTheme.mint)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(gamble.payout > 0 ? QuestTheme.gold.opacity(0.16) : QuestTheme.ink.opacity(0.55), in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(gamble.payout > 0 ? QuestTheme.gold : QuestTheme.line, lineWidth: 1))
    }

    private var collection: some View {
        QuestPanel {
            Text("CAMP COLLECTION").font(QuestFont.pixel(10)).tracking(1.5).foregroundStyle(QuestTheme.gold)
            let tiers = casino?.collection?.perTier ?? []
            HStack(spacing: 6) {
                ForEach(tiers, id: \.tier) { tier in
                    VStack(spacing: 2) {
                        Image(systemName: "trophy.fill").font(.caption)
                        Text("\(tier.cleared)/\(tier.total)").font(.system(size: 9, weight: .bold))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(tier.cleared >= tier.total ? QuestTheme.gold.opacity(0.25) : QuestTheme.background, in: RoundedRectangle(cornerRadius: 8))
                }
            }
            Text("\(casino?.collection?.cycles ?? 0) full cycles · spin cap \(casino?.spinsCap ?? 50)")
                .font(.caption).foregroundStyle(.secondary)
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
                    title: "Strike · 1 spin",
                    symbol: "bolt.fill",
                    disabled: busy || spinning || (casino?.spins ?? 0) < 1 || casino?.raid != nil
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

    private func recentResult(_ spin: SpinReceipt) -> String {
        if spin.jackpot { return "JACKPOT" }
        if spin.result.coins > 0 { return "+\(spin.result.coins)" }
        if spin.result.spinsDelta > 0 { return "+\(spin.result.spinsDelta) SPINS" }
        if spin.result.shieldDelta > 0 { return "+\(spin.result.shieldDelta) SHD" }
        if let attack = spin.result.attack { return attack.destroyed ? "DESTROYED" : "ATTACK" }
        if let counter = spin.result.counter { return counter.blocked ? "BLOCKED" : "COUNTER" }
        if spin.result.kind == "raid" { return "RAID" }
        return "MISS"
    }

    private func symbolName(_ symbol: String?, spinning: Bool) -> String {
        if symbol == nil { return spinning ? "spinning" : "not spun yet" }
        switch symbol {
        case "bag": return "coin bag"
        case "stack": return "coin stack"
        case "attack": return "attack"
        case "raid": return "raid map"
        case "shield": return "shield"
        case "energy": return "energy bolt"
        default: return "unknown symbol"
        }
    }

    private func symbolIcon(_ symbol: String?) -> String {
        switch symbol {
        case "bag": return "bag.fill"
        case "stack": return "square.stack.3d.up.fill"
        case "attack": return "hammer.fill"
        case "raid": return "map.fill"
        case "shield": return "shield.fill"
        case "energy": return "bolt.fill"
        default: return "questionmark"
        }
    }

    private func spin() async {
        guard !busy, !spinning, casino?.raid == nil else { return }
        busy = true
        error = nil
        lastDig = nil
        lastGamble = nil
        spinning = true
        stoppedReels = 0
        ArcadeHaptics.prepare()
        ArcadeHaptics.spin()
        do {
            let receipt = try await api.casinoSpin()
            if reduceMotion {
                lastSpin = receipt
                message = receipt.result.label
                stoppedReels = 3
                spinning = false
            } else {
                try? await Task.sleep(for: .milliseconds(turbo ? 520 : 1600))
                lastSpin = receipt
                for index in 0..<3 {
                    stoppedReels = index + 1
                    ArcadeHaptics.stop()
                    try? await Task.sleep(for: .milliseconds(turbo ? (index == 2 ? 160 : 90) : (index == 2 ? 520 : 300)))
                }
                message = receipt.result.label
                spinning = false
            }
            spinFeedback(receipt)
            recentTurns.append(RecentTurn(spin: receipt))
            if recentTurns.count > 5 { recentTurns.removeFirst(recentTurns.count - 5) }
        } catch let failure {
            error = failure.localizedDescription
            spinning = false
            stoppedReels = 3
        }
        busy = false
    }

    private func spinFeedback(_ receipt: SpinReceipt) {
        let result = receipt.result
        if receipt.jackpot {
            ArcadeHaptics.jackpot()
        } else if result.coins > 0 || result.spinsDelta > 0 || result.shieldDelta > 0
            || result.attack != nil || result.counter?.blocked == true {
            ArcadeHaptics.win()
        } else if result.counter != nil {
            ArcadeHaptics.lose()
        }
    }

    private func dig(_ hole: Int) async {
        guard !busy, diggingHole == nil else { return }
        busy = true
        error = nil
        diggingHole = hole
        ArcadeHaptics.dig()
        do {
            let receipt = try await api.casinoDig(hole: hole)
            lastDig = receipt
            diggingHole = nil
            if receipt.trap == true {
                message = "A trap sprang — the raid is over."
                ArcadeHaptics.lose()
            } else {
                if receipt.loot > 0 { ArcadeHaptics.win() }
                if receipt.done {
                    message = "Final dig +\(receipt.loot). Bank it or risk it."
                } else {
                    message = "Dug up \(receipt.loot) arcade coins."
                }
            }
        } catch let failure {
            diggingHole = nil
            error = failure.localizedDescription
        }
        busy = false
    }

    private func gamble(_ risk: Bool) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.casinoGamble(risk: risk)
            lastGamble = receipt
            lastDig = nil
            if receipt.payout > 0 {
                ArcadeHaptics.win()
            } else if risk {
                ArcadeHaptics.lose()
            }
            if risk {
                message = receipt.won == true ? "Doubled it! +\(receipt.payout) arcade coins." : "The rival took the whole pile."
            } else {
                message = "Banked +\(receipt.payout) arcade coins."
            }
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private func buy(_ item: String) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            _ = try await api.casinoBuy(item: item)
            message = item == "spins" ? "Five spins loaded." : "A shield is ready."
        } catch let failure {
            error = failure.localizedDescription
        }
        busy = false
    }

    private var refillKey: String {
        "\(casino?.spins ?? 0):\(casino?.spinsCap ?? 50):\(casino?.nextSpinInSec ?? 0)"
    }

    private var refillClock: String {
        let mins = spinRefillLeft / 60
        let secs = spinRefillLeft % 60
        return String(format: "%d:%02d", mins, secs)
    }

    private func runRefillCountdown() async {
        let cap = casino?.spinsCap ?? 50
        let currentSpins = casino?.spins ?? 0
        let seconds = casino?.nextSpinInSec ?? 0
        guard seconds > 0, currentSpins < cap else {
            spinRefillLeft = 0
            return
        }
        let deadline = Date().addingTimeInterval(TimeInterval(seconds))
        while !Task.isCancelled {
            let remaining = max(0, Int(ceil(deadline.timeIntervalSinceNow)))
            spinRefillLeft = remaining
            if remaining == 0 { break }
            try? await Task.sleep(for: .seconds(1))
        }
        guard !Task.isCancelled else { return }
        while busy && !Task.isCancelled {
            try? await Task.sleep(for: .milliseconds(250))
        }
        if !Task.isCancelled {
            await api.refresh()
        }
    }
}
