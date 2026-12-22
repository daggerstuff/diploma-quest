import SwiftUI

struct ChristmasCrackerCard: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var notice = ""
    @State private var busy = false

    private var status: ChristmasStatus? { api.state.christmas }
    private var cracker: ChristmasCracker? { status?.cracker }

    var body: some View {
        if let status, status.active == true {
            QuestPanel {
                HStack(alignment: .center, spacing: 14) {
                    Image("EllieChristmasWelcome")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 86, height: 108)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("ELLIE'S CHRISTMAS CRACKER").font(QuestFont.pixel(9)).tracking(1.2).foregroundStyle(QuestTheme.sky)
                        Text(status.greeting ?? "Merry Christmas, Tay!").font(QuestFont.display(22, weight: .bold)).foregroundStyle(QuestTheme.fg)
                        Text(status.tagline ?? "A quiet Christmas chapter awaits.").font(QuestFont.body(13)).foregroundStyle(QuestTheme.muted)
                    }
                }
                if let cracker {
                    crackerContent(cracker)
                } else {
                    Text("Christmas Mode is on for this season. The daily cracker belongs to the player account.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }

    @ViewBuilder
    private func crackerContent(_ cracker: ChristmasCracker) -> some View {
        let opened = max(0, cracker.opened ?? 0)
        let goal = max(1, cracker.goal ?? 12)
        let claimed = cracker.claimed == true
        let bonusUnlocked = cracker.bonusUnlocked == true
        HStack {
            Text("\(opened) / \(goal) crackers")
                .font(QuestFont.pixel(9))
                .foregroundStyle(QuestTheme.sky)
            Spacer()
            if bonusUnlocked {
                Text("Christmas Spirit + Frosted Holly")
                    .font(.caption.bold())
                    .foregroundStyle(QuestTheme.mint)
            }
        }
        QuestProgress(value: Double(opened), total: Double(goal))
        if claimed {
            Text("Today's cracker is open: \(rewardText(cracker.reward))")
                .font(.subheadline.bold())
                .foregroundStyle(QuestTheme.gold)
        } else {
            Text("One cracker each day of Christmas Mode. Pull today's open for a small surprise.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            ActionButton(title: busy ? "Opening…" : "Pull today's cracker", symbol: "snowflake", disabled: busy) {
                Task { await claim() }
            }
        }
        if !bonusUnlocked {
            let remaining = max(0, goal - opened)
            Text("Open \(remaining) more cracker\(remaining == 1 ? "" : "s") for the Christmas Spirit title and Frosted Holly frame.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        if !notice.isEmpty {
            Text(notice)
                .font(.footnote)
                .foregroundStyle(QuestTheme.fgDim)
        }
    }

    private func rewardText(_ reward: ChristmasReward?) -> String {
        let label = reward?.label?.isEmpty == false ? reward?.label ?? "A small Christmas surprise" : "A small Christmas surprise"
        var bits: [String] = []
        if let xp = reward?.xp, xp > 0 { bits.append("+\(xp) XP") }
        if let coins = reward?.coins, coins > 0 { bits.append("+\(coins) arcade coins") }
        return bits.isEmpty ? label : "\(label) · \(bits.joined(separator: " · "))"
    }

    private func claim() async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do {
            let result = try await api.claimChristmasCracker()
            var bits: [String] = []
            if let xp = result.reward?.xp, xp > 0 { bits.append("+\(xp) XP") }
            if let coins = result.reward?.coins, coins > 0 { bits.append("+\(coins) arcade coins") }
            var line = "Christmas cracker: " + (bits.isEmpty ? "a small surprise" : bits.joined(separator: " · "))
            if let label = result.milestone?.label, !label.isEmpty { line += " · \(label)" }
            notice = line
        } catch {
            notice = error.localizedDescription
        }
    }
}
