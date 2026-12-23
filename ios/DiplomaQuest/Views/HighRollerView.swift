import SwiftUI

private struct HRChip: Identifiable {
    let id = UUID()
    let text: String
    let won: Bool
}

// DIP-186: the 5x3, 20-payline machine the Android and web clients already have. Every reel,
// payout, scatter and free spin comes from `/api/high-roller/spin`; this screen only sends the
// bet and draws the answer, so it can never disagree with the wallet.
struct HighRollerView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var betPerLine = 1
    @State private var lines = 20
    @State private var round: HighRollerRound?
    @State private var recent: [HRChip] = []
    @State private var message = "Set the bet, then spin."
    @State private var busy = false
    @State private var spinning = false
    @State private var settledReels = 0
    @State private var error: String?
    @AppStorage("dq.arcade.turbo") private var turbo = false

    private var machine: HighRollerState? { api.state.highRoller }
    private var arcadeCoins: Int { api.state.player?.arcadeCoins ?? 0 }
    private var reels: [[String?]] { round?.reels ?? machine?.lastRound?.reels ?? [] }
    private var freeSpins: Int { machine?.freeSpins ?? 0 }
    private var totalBet: Int { betPerLine * lines }
    private var feverMode: Bool { freeSpins > 0 || (revealDone && (round?.payout ?? 0) > 0) }
    private var revealDone: Bool { !spinning || settledReels >= 5 }
    private var winCells: Set<String> {
        guard revealDone else { return [] }
        let cells = (round?.wins ?? []).flatMap { $0.cells ?? [] }.filter { $0.count >= 2 }
        return Set(cells.map { "\($0[0])-\($0[1])" })
    }

    var body: some View {
        if api.state.player == nil {
            VStack(spacing: 14) {
                PageHeader(eyebrow: "Play money only", title: "High Roller")
                QuestPanel {
                    Text("The machine is cold until you join.").font(.headline)
                    Text("Finish signing in or onboarding from the Home tab, then come back for machines, raids and free spins. No coins move until your player profile exists.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .questCanvas { PigUpRoomBackground(fever: false) }
            .navigationTitle("High Roller")
            .navigationBarTitleDisplayMode(.inline)
        } else {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                PageHeader(eyebrow: "Play money only", title: "High Roller")
                pigUpCrown
                QuestPanel {
                    HStack {
                        MetricView(caption: "Arcade coins", number: "\(arcadeCoins)", icon: "circle.hexagongrid.fill")
                        MetricView(caption: "Free spins", number: "\(freeSpins)", icon: "sparkles")
                    }
                    Text("Arcade coins are play money from Ellie's Arcade and never redeem as study coins.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                grid
                if revealDone, let round, !round.wins.isEmpty { wins(round) }
                controls
                if !recent.isEmpty { recentStrip }
                DisclosureGroup("Paytable & rules") {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("Match 3+ from the left on any active line. WILD substitutes for every paying symbol.")
                        Text("Three or more stars anywhere award 10 free spins, and free spins never charge the arcade wallet.")
                    }
                    .font(.caption).foregroundStyle(.secondary)
                    .padding(.top, 6)
                }
                .font(.caption.bold()).foregroundStyle(PigUpPalette.goldBright)
                Text(message).font(.footnote).foregroundStyle(.secondary)
            }.padding(16)
        }
        .questCanvas { PigUpRoomBackground(fever: feverMode) }
        .navigationTitle("High Roller")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            betPerLine = machine?.betPerLine ?? 1
            lines = machine?.lines ?? 20
        }
        .alert("High Roller", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
        }
    }

    private func topFiveValue(for symbol: String) -> String {
        if let mult = machine?.paytable?[symbol]?["5"], mult > 0 {
            return "\(totalBet * mult)"
        }
        return "5x"
    }

    private var pigUpCrown: some View {
        VStack(spacing: 8) {
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "GRAND",
                    value: topFiveValue(for: "diamond"),
                    subtitle: "5x Diamond",
                    top: PigUpPalette.grandTop,
                    bottom: PigUpPalette.grandBottom
                )
                PigUpTierPlaque(
                    tier: "MAJOR",
                    value: topFiveValue(for: "seven"),
                    subtitle: "5x Seven",
                    top: PigUpPalette.majorTop,
                    bottom: PigUpPalette.majorBottom
                )
            }
            HStack(spacing: 8) {
                PigUpTierPlaque(
                    tier: "MINOR",
                    value: topFiveValue(for: "bell"),
                    subtitle: "5x Bell",
                    top: PigUpPalette.minorTop,
                    bottom: PigUpPalette.minorBottom
                )
                PigUpTierPlaque(
                    tier: "MINI",
                    value: freeSpins > 0 ? "\(freeSpins)x2" : "10",
                    subtitle: freeSpins > 0 ? "Free 2x" : "3+ Star Bonus",
                    top: PigUpPalette.miniTop,
                    bottom: PigUpPalette.miniBottom
                )
            }
        }
    }

    private var grid: some View {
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
                for win in revealDone ? (round?.wins ?? []) : [] {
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
    }

    private func cell(_ symbol: String?, reel: Int, row: Int, settled: Bool) -> some View {
        let highlighted = winCells.contains("\(reel)-\(row)")
        return Group {
            if spinning && !settled && !reduceMotion {
                TimelineView(.animation(minimumInterval: turbo ? 0.05 : 0.09)) { context in
                    let symbols = ["diamond", "seven", "bell", "cherry", "lemon", "orange", "wild", "star"]
                    let tick = Int(context.date.timeIntervalSinceReferenceDate * (turbo ? 16 : 11) + Double(reel * 3 + row)) % symbols.count
                    symbolArt(symbols[tick])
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
        if let icon = symbolIcon(symbol) {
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

    private func wins(_ round: HighRollerRound) -> some View {
        QuestPanel {
            Text("LAST SPIN").font(QuestFont.pixel(9)).tracking(1.5).foregroundStyle(QuestTheme.gold)
            ForEach(Array(round.wins.enumerated()), id: \.offset) { _, win in
                Text("Line \(win.line + 1) · \(symbolText(win.symbol)) ×\(win.count) · +\(win.payout)")
                    .font(.caption).foregroundStyle(QuestTheme.mint)
            }
            Text("Payout \(round.payout) · \(round.scatters) scatter\(round.scatters == 1 ? "" : "s")")
                .font(.caption2).foregroundStyle(.secondary)
        }
    }

    private var controls: some View {
        QuestPanel {
            Picker("Bet per line", selection: $betPerLine) {
                ForEach(machine?.betOptions ?? [1, 2, 5, 10], id: \.self) { option in
                    Text("\(option)").tag(option)
                }
            }
            .pickerStyle(.segmented)
            .disabled(freeSpins > 0 || busy)
            Stepper("Paylines \(lines)", value: $lines, in: 1...(machine?.maxLines ?? 20))
                .disabled(freeSpins > 0 || busy)
            Text("Total bet \(totalBet) arcade coins")
                .font(.caption).foregroundStyle(.secondary)
            if freeSpins > 0 {
                Text("\(freeSpins) free spins left · every line pays 2×")
                    .font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            }
            Toggle("Turbo reels", isOn: $turbo)
                .font(.caption.bold())
                .foregroundStyle(PigUpPalette.goldBright)
                .tint(QuestTheme.gold)
            ActionButton(
                title: spinning ? "SPINNING…" : (freeSpins > 0 ? "Spin free (\(freeSpins) left)" : "Spin"),
                symbol: "arrow.triangle.2.circlepath",
                disabled: busy || spinning || (freeSpins == 0 && totalBet > arcadeCoins)
            ) {
                Task { await spin() }
            }
            if freeSpins == 0 && totalBet > arcadeCoins {
                Text("Not enough arcade coins for that bet. Lower the bet or earn spins by studying.")
                    .font(.caption).foregroundStyle(QuestTheme.gold)
            }
        }
    }

    private func spin() async {
        busy = true
        spinning = true
        settledReels = 0
        defer { busy = false; spinning = false }
        ArcadeHaptics.prepare()
        ArcadeHaptics.spin()
        do {
            let result = try await api.highRollerSpin(betPerLine: betPerLine, lines: lines)
            round = HighRollerRound(
                reels: result.reels,
                wins: result.wins,
                payout: result.payout,
                scatters: result.scatters,
                free: result.free,
                freeSpinsAwarded: result.freeSpinsAwarded
            )
            betPerLine = result.highRoller.betPerLine
            lines = result.highRoller.lines
            if reduceMotion {
                settledReels = 5
            } else {
                // Swap one reel column at a time, like the web cabinet and the Android board.
                for reel in 0..<5 {
                    settledReels = reel + 1
                    ArcadeHaptics.stop()
                    try? await Task.sleep(for: .milliseconds(turbo ? (reel == 4 ? 120 : 60) : (reel == 4 ? 260 : 130)))
                }
            }
            if result.freeSpinsAwarded > 0 {
                ArcadeHaptics.jackpot()
            } else if result.payout > 0 {
                ArcadeHaptics.win()
            } else {
                ArcadeHaptics.lose()
            }
            let chipWon = result.payout > 0 || result.freeSpinsAwarded > 0
            let chipText =
                result.payout > 0 && result.freeSpinsAwarded > 0 ? "WIN \(result.payout) +\(result.freeSpinsAwarded) SPINS"
                : result.payout > 0 ? "WIN \(result.payout)"
                : result.freeSpinsAwarded > 0 ? "+\(result.freeSpinsAwarded) SPINS"
                : "NO WIN"
            recent.append(HRChip(text: chipText, won: chipWon))
            if recent.count > 4 { recent.removeFirst(recent.count - 4) }
            message =
                result.payout > 0
                    ? "Paid \(result.payout) arcade coins."
                    : result.freeSpinsAwarded > 0 ? "\(result.freeSpinsAwarded) free spins won." : "No win this time."
        } catch let failure {
            error = failure.localizedDescription
        }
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
