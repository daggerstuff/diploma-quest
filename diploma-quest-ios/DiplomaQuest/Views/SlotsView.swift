import SwiftUI

struct SlotsView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    @State private var lastSpin: SpinReceipt?
    @State private var lastDig: DigReceipt?
    @State private var busy = false
    @State private var error: String?

    private var casino: CasinoState? { api.state.casino }
    private var raidActive: Bool { casino?.raid != nil }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    PageHeader(eyebrow: "Ellie's fortune machine", title: "Slots & Raids")
                    if let casino {
                        QuestPanel {
                            HStack {
                                MetricView(caption: "Spins", number: "\(casino.spins)/\(casino.spinsCap)", icon: "die.face.5.fill")
                                MetricView(caption: "Shields", number: "\(casino.shields)", icon: "shield.fill")
                            }
                            HStack {
                                MetricView(caption: "Trophies", number: "\(casino.trophies)", icon: "trophy.fill")
                                MetricView(caption: "Weekly room", number: "\(casino.room)/\(casino.roomCap)", icon: "banknote.fill")
                            }
                            VStack(alignment: .leading, spacing: 6) {
                                Text("RIVAL CAMP").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                                Text("\(casino.rivalName) · \(casino.rivalWorld)").font(.headline)
                                ProgressView(value: Double(casino.rivalMaxHp - casino.rivalHp), total: Double(max(1, casino.rivalMaxHp)))
                                    .tint(QuestTheme.violet)
                                Text("\(max(0, casino.rivalHp)) / \(casino.rivalMaxHp) HP · raids pay from a \(casino.roomCap)-coin weekly allowance (\(casino.weekCoins) used)")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                            if casino.nextSpinInSec > 0 {
                                Text("Next spin refills in \(casino.nextSpinInSec)s — spins also arrive from study sessions.").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                    QuestPanel {
                        Text("REELS").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                        HStack(spacing: 12) {
                            ForEach(0..<3, id: \.self) { index in
                                reelCell(index < (lastSpin?.reels.count ?? 0) ? lastSpin!.reels[index] : nil)
                            }
                        }
                        if let spin = lastSpin {
                            Text(spin.result.label).font(.headline).foregroundStyle(spin.jackpot ? QuestTheme.gold : .primary)
                            if spin.result.coins > 0 { Text("+\(spin.result.coins) coins").foregroundStyle(QuestTheme.mint) }
                            if let attack = spin.result.attack {
                                Text("\(casino?.rivalName ?? "Rival") takes \(attack.damage) damage\(attack.destroyed ? " — camp destroyed!" : "")")
                                    .font(.subheadline).foregroundStyle(.secondary)
                            }
                            if let counter = spin.result.counter {
                                Text(counter.label).font(.subheadline).foregroundStyle(QuestTheme.gold)
                            }
                        }
                        ActionButton(title: raidActive ? "Finish your raid first" : "SPIN", symbol: "die.face.5.fill",
                                     disabled: busy || raidActive || (casino?.spins ?? 0) < 1) {
                            Task { await spin() }
                        }
                    }
                    if let raid = casino?.raid {
                        QuestPanel {
                            Text("RAID DIG").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            Text("Pick \(max(0, 3 - raid.digs)) more dig spots at \(casino?.rivalName ?? "the rival camp").").font(.subheadline).foregroundStyle(.secondary)
                            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                                ForEach(Array(raid.holes.enumerated()), id: \.offset) { index, hole in
                                    Button {
                                        guard !hole.dug, !busy else { return }
                                        Task { await dig(index) }
                                    } label: {
                                        VStack(spacing: 6) {
                                            Image(systemName: hole.dug ? "checkmark.circle.fill" : "shovel.fill")
                                                .font(.title2)
                                                .foregroundStyle(hole.dug ? QuestTheme.mint : QuestTheme.gold)
                                            Text(hole.dug ? "\(hole.loot ?? 0) coins" : "Dig spot \(index + 1)")
                                                .font(.caption.bold())
                                        }
                                        .frame(maxWidth: .infinity, minHeight: 72)
                                        .background(QuestTheme.card.opacity(0.6), in: RoundedRectangle(cornerRadius: 14))
                                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.12)))
                                    }
                                    .disabled(hole.dug || busy)
                                }
                            }
                            if let dig = lastDig {
                                Text(dig.done ? "Raid complete!" : "Dug spot \(dig.hole + 1): +\(dig.loot) coins")
                                    .font(.subheadline).foregroundStyle(QuestTheme.mint)
                            }
                        }
                    }
                }.padding(18)
            }.questCanvas().navigationTitle("Ellie's Slots").navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
                .alert("Slots", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                    Button("OK") { error = nil }
                } message: { Text(error ?? "") }
        }
    }

    private func reelCell(_ symbol: String?) -> some View {
        VStack(spacing: 6) {
            Image(systemName: symbolIcon(symbol))
                .font(.system(size: 30))
                .foregroundStyle(symbol == nil ? .secondary : QuestTheme.gold)
            Text(symbol ?? "?").font(.caption2.bold()).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 96)
        .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(.white.opacity(0.12)))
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
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do { lastDig = nil; lastSpin = try await api.casinoSpin() }
        catch let failure { error = failure.localizedDescription }
    }

    private func dig(_ hole: Int) async {
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do { lastDig = try await api.casinoDig(hole: hole) }
        catch let failure { error = failure.localizedDescription }
    }
}
