import SwiftUI
import UniformTypeIdentifiers

struct SignInView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var username = ""
    @State private var password = ""
    @State private var playerName = "Tailer"
    @State private var invite = ""
    @State private var message: String?
    @State private var mode = 0
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Spacer(minLength: 45)
                    Text("✦").font(.system(size: 64)).foregroundStyle(QuestTheme.violet)
                    PageHeader(eyebrow: "Level up your diploma", title: "DIPLOMA QUEST")
                    Text("Your next chapter starts here.").foregroundStyle(.secondary)
                    QuestPanel {
                        Picker("Account action", selection: $mode) {
                            Text("Sign in").tag(0)
                            Text("Join").tag(1)
                        }.pickerStyle(.segmented)
                        TextField("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                        SecureField("Password (12+ characters)", text: $password).textContentType(mode == 0 ? .password : .newPassword)
                            .padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                        if mode == 1 && api.state.initialized == true {
                            TextField("Player display name", text: $playerName).padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                            TextField("Game Master invitation", text: $invite).textInputAutocapitalization(.never).autocorrectionDisabled()
                                .padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                        }
                        ActionButton(title: mode == 0 ? "Sign in" : (api.state.initialized == true ? "Create player account" : "Create Game Master"), symbol: "arrow.right.circle", disabled: username.isEmpty || password.count < 12 || api.busy) {
                            Task {
                                do {
                                    if mode == 0 { try await api.login(username: username, password: password) }
                                    else if api.state.initialized == true { try await api.register(username: username, password: password, name: playerName, invite: invite) }
                                    else { try await api.setup(username: username, password: password) }
                                } catch { message = error.localizedDescription }
                            }
                        }
                        if api.state.initialized != true {
                            Text("First-time installation: select Join to create the Game Master account.").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    NavigationLink("Configure server connection", destination: SettingsView())
                        .font(.footnote).foregroundStyle(QuestTheme.mint)
                }.padding(24)
            }.questCanvas()
                .alert("Account error", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                    Button("OK") { message = nil }
                } message: { Text(message ?? "") }
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var address = ""
    @State private var message: String?
    var body: some View {
        Form {
            Section("Diploma Quest server") {
                TextField("https://your-server.example", text: $address).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                Button("Save and test connection") {
                    api.serverURL = address.trimmingCharacters(in: .whitespacesAndNewlines)
                    Task { await api.refresh() }
                }
                Text("On the iOS simulator, 127.0.0.1:3000 reaches a Mac-hosted development server. A physical iPhone needs a properly secured HTTPS deployment.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            Section("Account") {
                if api.state.authenticated == true {
                    Button("Sign out", role: .destructive) {
                        Task { do { try await api.logout() } catch { message = error.localizedDescription } }
                    }
                }
            }
            Section("Privacy") {
                Text("Sign-in is maintained using a server session cookie. No school portal password is requested or stored by this app. USCI records are pending until reviewed.")
                    .font(.footnote)
            }
        }.navigationTitle("Settings").questCanvas()
            .onAppear { address = api.serverURL }
            .alert("Sign-out error", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK") { message = nil }
            } message: { Text(message ?? "") }
    }
}

struct QuestsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var confirmFocus = false
    @State private var showResult: String?
    @State private var error: String?
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PageHeader(eyebrow: "Earn your way forward", title: "Quest Board")
                    QuestPanel {
                        Label("Focus session", systemImage: "timer").font(.title3.bold())
                        Text("Complete 25 focused minutes of study. Up to two rewarded sessions per day.").foregroundStyle(.secondary)
                        HStack { Text("+30 XP"); Spacer(); Text("Up to 10 coins").foregroundStyle(QuestTheme.gold) }.font(.subheadline.bold())
                        if api.state.user?.role == "player" {
                            ActionButton(title: "Record completed focus session", symbol: "bolt.fill") { confirmFocus = true }
                        }
                    }
                    QuestPanel {
                        Label("Mystery Vault", systemImage: "gift.fill").font(.title3.bold()).foregroundStyle(QuestTheme.gold)
                        Text("Study on four different days in the same week to unlock a surprise backed by the mystery reserve.").foregroundStyle(.secondary)
                        if api.state.user?.role == "player" {
                            ActionButton(title: "Attempt vault unlock", symbol: "sparkles") {
                                Task {
                                    do { let result = try await api.weekly(); showResult = "\(result.prize) · +\(result.xp) XP" }
                                    catch let failure { error = failure.localizedDescription }
                                }
                            }
                        }
                    }
                    Text("RECENT ACTIVITY").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                    ForEach(api.state.activities ?? []) { activity in
                        QuestPanel {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(activity.kind.capitalized).font(.headline)
                                    Text(activity.ref).font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text("+\(activity.xp) XP").foregroundStyle(QuestTheme.mint)
                            }
                        }
                    }
                }.padding(18)
            }.questCanvas()
                .confirmationDialog("Did you complete 25 focused minutes of studying?", isPresented: $confirmFocus) {
                    Button("Yes, record session") {
                        Task { do { let result = try await api.focus(); showResult = "+\(result.xp) XP · +\(result.coins) coins" } catch let failure { error = failure.localizedDescription } }
                    }
                }
                .alert("Quest complete", isPresented: Binding(get: { showResult != nil }, set: { if !$0 { showResult = nil } })) {
                    Button("Continue") { showResult = nil }
                } message: { Text(showResult ?? "") }
                .alert("Quest unavailable", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK") { error = nil } } message: { Text(error ?? "") }
        }
    }
}

struct RewardsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var selectedReward: Reward?
    @State private var error: String?
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PageHeader(eyebrow: "Your rewards", title: "Treasure Shop")
                    if let p = api.state.player {
                        MetricView(caption: "Available coins · 4 = $1", number: "\(p.coins)", icon: "circle.hexagongrid.fill")
                    }
                    ForEach(api.state.rewards ?? []) { reward in
                        QuestPanel {
                            HStack {
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(reward.name).font(.headline)
                                    Text("$\(Double(reward.coins) / 4, specifier: "%.2f") value").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text("\(reward.coins) ◈").font(.title3.bold()).foregroundStyle(QuestTheme.gold)
                            }
                            if api.state.user?.role == "player" {
                                ActionButton(title: "Redeem", symbol: "gift", disabled: (api.state.player?.coins ?? 0) < reward.coins) { selectedReward = reward }
                            }
                        }
                    }
                    Text("REWARD HISTORY").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                    ForEach(api.state.claims ?? []) { claim in
                        QuestPanel {
                            HStack {
                                Text(claim.reward_id).font(.subheadline.bold())
                                Spacer()
                                Text(claim.fulfilled == 1 ? "Delivered" : "Awaiting delivery")
                                    .foregroundStyle(claim.fulfilled == 1 ? QuestTheme.mint : QuestTheme.gold).font(.caption)
                            }
                        }
                    }
                }.padding(18)
            }.questCanvas()
                .confirmationDialog("Redeem \(selectedReward?.name ?? "reward")?", isPresented: Binding(get: { selectedReward != nil }, set: { if !$0 { selectedReward = nil } })) {
                    Button("Confirm redemption") {
                        guard let reward = selectedReward else { return }
                        selectedReward = nil
                        Task { do { try await api.submit("redeem", ["id": reward.id]) } catch let failure { error = failure.localizedDescription } }
                    }
                } message: { Text("Your coins will be debited. The Game Master will mark the reward delivered.") }
                .alert("Redemption failed", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK") { error = nil } } message: { Text(error ?? "") }
        }
    }
}
