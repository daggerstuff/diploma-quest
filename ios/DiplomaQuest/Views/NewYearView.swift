import SwiftUI

struct NewYearPromiseCard: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var notice = ""
    @State private var busy = false

    private var status: NewYearStatus? { api.state.newyear }
    private var promise: NewYearPromise? { status?.promise }

    var body: some View {
        if let status, status.active == true {
            QuestPanel {
                HStack(alignment: .center, spacing: 14) {
                    Image("EllieNewYearWelcome")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 86, height: 108)
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text("ELLIE'S NEW YEAR'S PROMISE").font(QuestFont.pixel(9)).tracking(1.2).foregroundStyle(QuestTheme.sky)
                        Text(status.greeting ?? "New Year's Eve, Tay!").font(QuestFont.display(22, weight: .bold)).foregroundStyle(QuestTheme.fg)
                        Text(status.tagline ?? "One small promise for the year ahead.").font(QuestFont.body(13)).foregroundStyle(QuestTheme.muted)
                    }
                }
                if status.phase == "eve" {
                    countdown(for: status)
                }
                if let promise {
                    promiseContent(promise)
                } else {
                    Text("New Year Mode is on for this season. The daily promise belongs to the player account.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }

    @ViewBuilder
    private func countdown(for status: NewYearStatus) -> some View {
        // The server serialises targetAt with milliseconds; CountdownCalendar.instant parses both forms.
        if let targetAt = status.targetAt, let target = CountdownCalendar.instant(targetAt), target > Date() {
            HStack(spacing: 8) {
                Text("COUNTDOWN TO MIDNIGHT").font(QuestFont.pixel(9)).tracking(1).foregroundStyle(QuestTheme.sky)
                Text(timerInterval: Date()...target, countsDown: true)
                    .font(QuestFont.pixel(10))
                    .foregroundStyle(QuestTheme.gold)
                    .monospacedDigit()
            }
        } else {
            Text("The new year is here").font(QuestFont.pixel(9)).foregroundStyle(QuestTheme.sky)
        }
    }

    @ViewBuilder
    private func promiseContent(_ promise: NewYearPromise) -> some View {
        let opened = max(0, promise.opened ?? 0)
        let goal = max(1, promise.goal ?? 12)
        let claimed = promise.claimed == true
        let bonusUnlocked = promise.bonusUnlocked == true
        let prompt = promise.prompt?.isEmpty == false ? promise.prompt ?? "" : "Pick one small step toward the year you want."
        HStack {
            Text("\(opened) / \(goal) promises")
                .font(QuestFont.pixel(9))
                .foregroundStyle(QuestTheme.sky)
            Spacer()
            if bonusUnlocked {
                Text("New Year's Resolve + Midnight Fireworks")
                    .font(.caption.bold())
                    .foregroundStyle(QuestTheme.mint)
            }
        }
        QuestProgress(value: Double(opened), total: Double(goal))
        Text("Today's promise: \(prompt)")
            .font(.subheadline.bold())
            .foregroundStyle(QuestTheme.fg)
        if claimed {
            Text("Today's promise is open: \(rewardText(promise.reward))")
                .font(.subheadline.bold())
                .foregroundStyle(QuestTheme.gold)
        } else {
            Text("One promise each day of New Year Mode. Make today's promise for a small reward and a clearer step into the year.")
                .font(.footnote)
                .foregroundStyle(.secondary)
            ActionButton(title: busy ? "Making…" : "Make today's promise", symbol: "sparkle", disabled: busy) {
                Task { await claim() }
            }
        }
        if !bonusUnlocked {
            let remaining = max(0, goal - opened)
            Text("Open \(remaining) more promise\(remaining == 1 ? "" : "s") for the New Year's Resolve title and Midnight Fireworks frame.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        if !notice.isEmpty {
            Text(notice)
                .font(.footnote)
                .foregroundStyle(QuestTheme.fgDim)
        }
    }

    private func rewardText(_ reward: NewYearReward?) -> String {
        let label = reward?.label?.isEmpty == false ? reward?.label ?? "A small New Year surprise" : "A small New Year surprise"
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
            let result = try await api.claimNewYearPromise()
            var bits: [String] = []
            if let xp = result.reward?.xp, xp > 0 { bits.append("+\(xp) XP") }
            if let coins = result.reward?.coins, coins > 0 { bits.append("+\(coins) arcade coins") }
            var line = "New Year's promise: " + (bits.isEmpty ? "a small step forward" : bits.joined(separator: " · "))
            if let label = result.milestone?.label, !label.isEmpty { line += " · \(label)" }
            notice = line
        } catch {
            notice = error.localizedDescription
        }
    }
}
