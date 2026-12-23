import SwiftUI

struct BirthdayView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    @State private var saving = false
    @State private var error: String?

    private var event: BirthdayEvent? { api.state.birthday }

    var body: some View {
        GeometryReader { geo in
        ScrollView {
        VStack(spacing: 22) {
            Spacer()
            Image(systemName: "sparkles")
                .font(.system(size: 54, weight: .semibold))
                .foregroundStyle(QuestTheme.gold)
            Text("Happy Birthday, Tailer")
                .font(QuestFont.display(30, weight: .bold))
                .foregroundStyle(QuestTheme.gold)
                .multilineTextAlignment(.center)
            Text(event?.firstReveal == true
                 ? "A little adventure, made just for you. Ellie and your seven worlds are here whenever you want to explore."
                 : "Another year, another chapter. Ellie is here to celebrate you and every step you take.")
                .multilineTextAlignment(.center).foregroundStyle(.secondary)
            Text("Today is yours. Your next chapter can wait until you're ready.")
                .multilineTextAlignment(.center).font(.subheadline)
            if let error { Text(error).font(.caption).foregroundStyle(QuestTheme.danger) }
            ActionButton(title: saving ? "Saving…" : "Continue my adventure", symbol: "arrow.right.circle", disabled: saving) {
                Task { await dismissEvent() }
            }
            Spacer()
        }
        .padding(28)
        .frame(maxWidth: .infinity, minHeight: geo.size.height)
        }
        }
        .questCanvas()
        .interactiveDismissDisabled(saving)
        .task { await markViewed() }
    }

    private func markViewed() async {
        guard let eventId = event?.eventId else { return }
        try? await api.birthdayEvent("birthday/viewed", eventId: eventId)
    }

    private func dismissEvent() async {
        guard let eventId = event?.eventId, !saving else { return }
        saving = true; error = nil
        defer { saving = false }
        do {
            _ = try await api.birthdayEvent("birthday/dismiss", eventId: eventId)
            dismiss()
        } catch { self.error = "Could not save. Reconnect and try again; your progress is safe." }
    }
}

struct TreasureView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    @State private var claimed = false
    @State private var gift: BirthdayGift?
    @State private var busy = false
    @State private var error: String?

    private var alreadyClaimed: Bool {
        api.state.claims?.contains { $0.reward_id == "birthday-wish-2026" } ?? false
    }

    var body: some View {
        GeometryReader { geo in
        ScrollView {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: "heart.fill")
                .font(.system(size: 56, weight: .semibold))
                .foregroundStyle(QuestTheme.gold)
            Text("A treasure just for you")
                .font(QuestFont.display(26, weight: .bold))
                .multilineTextAlignment(.center)
            Text("I love you, Tailer. Some treasures are simply yours. ♡")
                .multilineTextAlignment(.center).foregroundStyle(.secondary)
            if let gift {
                Text(gift.title ?? "Birthday wish voucher").font(.headline).foregroundStyle(QuestTheme.gold)
                Text(gift.description ?? "The wish is entirely your choice, Tay. No coins to spend.")
                    .multilineTextAlignment(.center).font(.subheadline).foregroundStyle(.secondary)
            } else if alreadyClaimed || claimed {
                Text("Birthday wish voucher").font(.headline).foregroundStyle(QuestTheme.gold)
                Text("Saved in your Reward Vault. This present is already yours.")
                    .multilineTextAlignment(.center).font(.subheadline).foregroundStyle(.secondary)
            }
            if let error { Text(error).font(.caption).foregroundStyle(QuestTheme.danger) }
            if !alreadyClaimed && gift == nil {
                ActionButton(title: busy ? "Claiming…" : "Claim my birthday present", symbol: "gift.fill", disabled: busy) {
                    Task { await claim() }
                }
            }
            Button("Keep exploring") { dismiss() }.font(.subheadline)
            Spacer()
        }
        .padding(28)
        .frame(maxWidth: .infinity, minHeight: geo.size.height)
        }
        }
        .questCanvas()
    }

    private func claim() async {
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do { gift = try await api.claimBirthdayPresent(); claimed = true }
        catch let failure { error = failure.localizedDescription }
    }
}

struct OnboardingView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var page = 0
    @State private var avatar = "🐘"
    @State private var busy = false
    @State private var error: String?

    private let avatars = ["🦊", "🐉", "🐈", "🦄", "🦉", "🐼", "🐺", "🦋", "🐘"]
    private let names: [String: String] = ["🦊": "Fox", "🐉": "Dragon", "🐈": "Cat", "🦄": "Unicorn", "🦉": "Owl", "🐼": "Panda", "🐺": "Wolf", "🦋": "Butterfly", "🐘": "Ellie"]
    private let slides = [
        ("Choose your hero", "Hey, Tay! Choose the character you want to explore with. Ellie can be your avatar too."),
        ("A little progress", "Pick something to study, record your study time or practice, and watch your progress grow."),
        ("Your next chapter", "Do your real classes in the school portal. Diploma Quest tracks effort and builds momentum — no school password needed.")
    ]

    var body: some View {
        GeometryReader { geo in
        ScrollView {
        VStack(spacing: 20) {
            Spacer()
            if page < slides.count {
                Text(slides[page].0).font(.title.bold()).multilineTextAlignment(.center)
                Text(slides[page].1).multilineTextAlignment(.center).foregroundStyle(.secondary)
                HStack(spacing: 8) {
                    ForEach(0..<slides.count, id: \.self) { index in
                        Circle().fill(index == page ? QuestTheme.violet : Color.white.opacity(0.2)).frame(width: 8, height: 8)
                    }
                }
            } else {
                Text("Pick your avatar").font(.title.bold())
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 64))], spacing: 12) {
                    ForEach(avatars, id: \.self) { choice in
                        Button { avatar = choice } label: {
                            Text(choice).font(.system(size: 34))
                                .frame(width: 64, height: 64)
                                .background(avatar == choice ? QuestTheme.violet.opacity(0.35) : QuestTheme.card, in: RoundedRectangle(cornerRadius: 16))
                                .overlay(RoundedRectangle(cornerRadius: 16).stroke(avatar == choice ? QuestTheme.violet : .clear, lineWidth: 2))
                        }
                        .accessibilityLabel("\(names[choice] ?? "Avatar") avatar")
                    }
                }
            }
            if let error { Text(error).font(.caption).foregroundStyle(QuestTheme.danger) }
            HStack {
                if page > 0 { Button("Back") { page -= 1 }.font(.subheadline) }
                Spacer()
                ActionButton(title: page < slides.count ? "Continue" : "Begin my quest", symbol: "arrow.right.circle", disabled: busy) {
                    if page < slides.count { page += 1 } else { Task { await begin() } }
                }
            }
            Spacer()
        }
        .padding(24)
        .frame(maxWidth: .infinity, minHeight: geo.size.height)
        }
        }
        .questCanvas()
    }

    private func begin() async {
        guard !busy else { return }
        busy = true; error = nil
        defer { busy = false }
        do {
            try await api.saveProfile(name: api.state.player?.name ?? "Player", avatar: avatar)
            try await api.completeOnboarding()
        } catch let failure { error = failure.localizedDescription }
    }
}
