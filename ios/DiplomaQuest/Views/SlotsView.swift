import SwiftUI

private let arcadeSymbols = ["bag", "stack", "attack", "raid", "shield", "energy"]

struct ArcadeView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var lastSpin: SpinReceipt?
    @State private var lastDig: DigReceipt?
    @State private var lastGamble: GambleReceipt?
    @State private var message = "Pull the lever when you are ready."
    @State private var busy = false
    @State private var spinning = false
    @State private var stoppedReels = 0
    @State private var leverPull: CGFloat = 0
    @State private var error: String?

    private var casino: CasinoState? { api.state.casino }
    private var raidActive: Bool { casino?.raid != nil }
    private var arcadeCoins: Int { api.state.player?.arcadeCoins ?? 0 }
    private var studyCoins: Int { api.state.player?.studyCoins ?? 0 }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    stage
                    hud
                    machine
                    NavigationLink("High Roller · 20 paylines", destination: HighRollerView())
                        .font(.subheadline.bold())
                        .foregroundStyle(QuestTheme.gold)
                    if let raid = casino?.raid { raidBoard(raid) }
                    collection
                }
                .padding(16)
            }
            .questCanvas()
            .navigationTitle("Ellie's Arcade")
            .navigationBarTitleDisplayMode(.inline)
            .alert("Arcade", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK") { error = nil }
            } message: { Text(error ?? "") }
        }
    }

    private var stage: some View {
        ZStack(alignment: .bottomLeading) {
            if reduceMotion {
                Color.clear
            } else {
                TimelineView(.animation(minimumInterval: 1 / 24)) { context in
                    Canvas { ctx, size in
                        let t = context.date.timeIntervalSinceReferenceDate
                        for i in 0..<14 {
                            let x = (CGFloat(i) / 14) * size.width + CGFloat(sin(t * 0.6 + Double(i))) * 14
                            let y = size.height * (0.3 + 0.55 * CGFloat(0.5 + 0.5 * sin(t * 0.9 + Double(i) * 1.7)))
                            let rect = CGRect(x: x, y: y, width: 3, height: 3)
                            ctx.fill(Path(ellipseIn: rect), with: .color(QuestTheme.gold.opacity(0.7)))
                        }
                    }
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                Text("THE LIT VALLEY").font(.caption2.bold()).tracking(2).foregroundStyle(QuestTheme.gold)
                Text(casino?.rivalName ?? "A quiet camp").font(.headline)
                Text("\(max(0, casino?.rivalHp ?? 0)) / \(casino?.rivalMaxHp ?? 1) HP · tier \((casino?.rivalTier ?? 0) + 1) · vault \(casino?.rivalVault ?? 0)")
                    .font(.caption).foregroundStyle(.secondary)
            }
            .padding(12)
        }
        .frame(height: 150)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(QuestTheme.gold.opacity(0.5)))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Rival camp \(casino?.rivalName ?? "none")")
    }

    private var hud: some View {
        QuestPanel {
            HStack(spacing: 10) {
                MetricView(caption: "Spins", number: "\(casino?.spins ?? 0)/\(casino?.spinsCap ?? 50)", icon: "die.face.5.fill")
                MetricView(caption: "Shields", number: "\(casino?.shields ?? 0)", icon: "shield.fill")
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
        QuestPanel {
            Text("ELLIE'S SLOTS").font(.caption.bold()).tracking(2).foregroundStyle(QuestTheme.gold)
            HStack(spacing: 10) {
                ForEach(0..<3, id: \.self) { index in
                    reel(index)
                }
                lever
            }
            .gesture(
                DragGesture()
                    .onEnded { value in
                        if value.translation.height < -40 { Task { await spin() } }
                    }
            )
            Text(message).font(.subheadline).foregroundStyle(QuestTheme.gold)
            ActionButton(
                title: raidActive ? "Finish your raid first" : (spinning ? "SPINNING…" : "SPIN"),
                symbol: "die.face.5.fill",
                disabled: busy || spinning || raidActive || (casino?.spins ?? 0) < 1
            ) { Task { await spin() } }
            Text("Swipe the reels up or pull the lever. The server decides every stop.").font(.caption).foregroundStyle(.secondary)
        }
    }

    private func reel(_ index: Int) -> some View {
        let stopped = !spinning || stoppedReels > index
        let symbol = (lastSpin?.reels.count ?? 0) > index && stopped ? lastSpin?.reels[index] : nil
        return VStack(spacing: 4) {
            if spinning && !stopped && !reduceMotion {
                TimelineView(.animation(minimumInterval: 0.08)) { context in
                    let tick = Int(context.date.timeIntervalSinceReferenceDate * 12) % arcadeSymbols.count
                    Image(systemName: symbolIcon(arcadeSymbols[tick]))
                        .font(.system(size: 30))
                        .foregroundStyle(QuestTheme.gold)
                }
            } else {
                Image(systemName: symbolIcon(symbol))
                    .font(.system(size: 30))
                    .foregroundStyle(symbol == nil ? .secondary : QuestTheme.gold)
            }
            Text(symbol ?? (spinning ? "…" : "?"))
                .font(.caption2.bold())
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, minHeight: 92)
        .background(QuestTheme.background, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(QuestTheme.gold.opacity(0.35)))
        .accessibilityLabel("Reel \(index + 1)")
    }

    private var lever: some View {
        VStack(spacing: 2) {
            Text("PULL").font(.system(size: 8, weight: .black)).foregroundStyle(QuestTheme.gold)
            Capsule().fill(QuestTheme.gold).frame(width: 5, height: 52 + leverPull)
            Circle().fill(QuestTheme.violet).frame(width: 16, height: 16)
        }
        .frame(width: 34)
        .gesture(
            DragGesture()
                .onChanged { value in leverPull = min(40, max(0, value.translation.height * 0.6)) }
                .onEnded { value in
                    leverPull = 0
                    if value.translation.height > 26 { Task { await spin() } }
                }
        )
        .accessibilityLabel("Pull lever to spin")
    }

    private func raidBoard(_ raid: CasinoRaid) -> some View {
        QuestPanel {
            Text(raid.digs >= 3 ? "RAID CLEARED" : "TREASURE RAID")
                .font(.caption.bold()).tracking(2).foregroundStyle(QuestTheme.gold)
            Text("Three digs. One spot is trapped: digging it costs 3 arcade coins, or a spin when your arcade wallet is empty, and ends the raid.")
                .font(.caption).foregroundStyle(.secondary)
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 10) {
                ForEach(Array(raid.holes.enumerated()), id: \.offset) { index, hole in
                    Button {
                        Task { await dig(index) }
                    } label: {
                        VStack(spacing: 4) {
                            Image(systemName: hole.dug ? "checkmark.circle.fill" : "shovel.fill")
                                .font(.title3)
                                .foregroundStyle(hole.dug ? QuestTheme.mint : QuestTheme.gold)
                            Text(hole.dug ? "\(hole.loot ?? 0)" : raid.scoutedHole == index ? "Spot \(index + 1) · Safe" : "Spot \(index + 1)")
                                .font(.caption.bold())
                        }
                        .frame(maxWidth: .infinity, minHeight: 62)
                        .background(QuestTheme.background, in: RoundedRectangle(cornerRadius: 12))
                    }
                    .disabled(hole.dug || busy || raid.digs >= 3)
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
            if let dig = lastDig, dig.trap == true {
                Text("A trap sprung — the raid is over.").font(.caption).foregroundStyle(QuestTheme.gold)
            }
        }
    }

    private var collection: some View {
        QuestPanel {
            Text("CAMP COLLECTION").font(.caption.bold()).tracking(2).foregroundStyle(QuestTheme.gold)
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
        do {
            let receipt = try await api.casinoSpin()
            if reduceMotion {
                lastSpin = receipt
                message = receipt.result.label
                stoppedReels = 3
                spinning = false
            } else {
                try? await Task.sleep(for: .milliseconds(1600))
                lastSpin = receipt
                for index in 0..<3 {
                    stoppedReels = index + 1
                    try? await Task.sleep(for: .milliseconds(index == 2 ? 520 : 300))
                }
                message = receipt.result.label
                spinning = false
            }
        } catch let failure {
            error = failure.localizedDescription
            spinning = false
            stoppedReels = 3
        }
        busy = false
    }

    private func dig(_ hole: Int) async {
        guard !busy else { return }
        busy = true
        error = nil
        do {
            let receipt = try await api.casinoDig(hole: hole)
            lastDig = receipt
            if receipt.trap == true {
                message = "A trap sprung — the raid is over."
            } else if receipt.done {
                message = "Final dig +\(receipt.loot). Bank it or risk it."
            } else {
                message = "Dug up \(receipt.loot) arcade coins."
            }
        } catch let failure {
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
}
