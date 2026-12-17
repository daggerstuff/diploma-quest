import SwiftUI

// DIP-186: the 5x3, 20-payline machine the Android and web clients already have. Every reel,
// payout, scatter and free spin comes from `/api/high-roller/spin`; this screen only sends the
// bet and draws the answer, so it can never disagree with the wallet.
struct HighRollerView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var betPerLine = 1
    @State private var lines = 20
    @State private var round: HighRollerRound?
    @State private var message = "Set the bet, then spin."
    @State private var busy = false
    @State private var error: String?

    private var machine: HighRollerState? { api.state.highRoller }
    private var arcadeCoins: Int { api.state.player?.arcadeCoins ?? 0 }
    private var reels: [[String?]] { round?.reels ?? machine?.lastRound?.reels ?? [] }
    private var freeSpins: Int { machine?.freeSpins ?? 0 }
    private var totalBet: Int { betPerLine * lines }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                PageHeader(eyebrow: "Play money only", title: "High Roller")
                QuestPanel {
                    HStack {
                        MetricView(caption: "Arcade coins", number: "\(arcadeCoins)", icon: "circle.hexagongrid.fill")
                        MetricView(caption: "Free spins", number: "\(freeSpins)", icon: "sparkles")
                    }
                    Text("Arcade coins are play money from Ellie's Arcade and never redeem as study coins.")
                        .font(.caption).foregroundStyle(.secondary)
                }
                grid
                if let round, !round.wins.isEmpty { wins(round) }
                controls
                Text(message).font(.footnote).foregroundStyle(.secondary)
            }.padding(16)
        }
        .questCanvas()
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

    private var grid: some View {
        HStack(spacing: 6) {
            ForEach(0..<5, id: \.self) { reel in
                VStack(spacing: 6) {
                    ForEach(0..<3, id: \.self) { row in
                        cell(reels.indices.contains(reel) && reels[reel].indices.contains(row) ? reels[reel][row] : nil)
                    }
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous).fill(QuestTheme.ink.opacity(0.55)))
        .overlay(RoundedRectangle(cornerRadius: QuestTheme.cardRadius, style: .continuous).strokeBorder(QuestTheme.line, lineWidth: 1))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Five reels, three rows. \(reels.flatMap { $0 }.compactMap { $0 }.joined(separator: ", ")).")
    }

    private func cell(_ symbol: String?) -> some View {
        Text(label(symbol))
            .font(.caption.bold())
            .minimumScaleFactor(0.6)
            .frame(maxWidth: .infinity, minHeight: 44)
            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(QuestTheme.line.opacity(0.6)))
            .foregroundStyle(tint(symbol))
    }

    private func wins(_ round: HighRollerRound) -> some View {
        QuestPanel {
            Text("LAST SPIN").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            ForEach(Array(round.wins.enumerated()), id: \.offset) { _, win in
                Text("Line \(win.line + 1) · \(label(win.symbol)) ×\(win.count) · +\(win.payout)")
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
            Text("Total bet \(totalBet) arcade coins").font(.caption).foregroundStyle(.secondary)
            ActionButton(
                title: freeSpins > 0 ? "Spin free (\(freeSpins) left)" : "Spin",
                symbol: "arrow.triangle.2.circlepath",
                disabled: busy || (freeSpins == 0 && totalBet > arcadeCoins)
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
        defer { busy = false }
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
            message =
                result.payout > 0
                    ? "Paid \(result.payout) arcade coins."
                    : result.freeSpinsAwarded > 0 ? "\(result.freeSpinsAwarded) free spins won." : "No win this time."
        } catch let failure {
            error = failure.localizedDescription
        }
    }

    private func label(_ symbol: String?) -> String {
        guard let symbol else { return "—" }
        switch symbol {
        case "diamond": return "DIA"
        case "seven": return "7"
        case "bell": return "BEL"
        case "cherry": return "CHR"
        case "lemon": return "LEM"
        case "orange": return "ORG"
        case "wild": return "WILD"
        case "star": return "★"
        default: return symbol.uppercased()
        }
    }

    private func tint(_ symbol: String?) -> Color {
        guard let symbol else { return QuestTheme.muted }
        switch symbol {
        case "diamond", "wild": return QuestTheme.sky
        case "seven", "star": return QuestTheme.gold
        case "bell": return QuestTheme.mint
        default: return .white.opacity(0.9)
        }
    }
}
