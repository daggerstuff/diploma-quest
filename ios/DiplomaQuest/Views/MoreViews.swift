import SwiftUI
import UIKit
import UniformTypeIdentifiers

private let dqISOFractional: ISO8601DateFormatter = {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return formatter
}()

struct SignInView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var username = ""
    @State private var password = ""
    @State private var playerName = "Tailer"
    @State private var invite = ""
    @State private var acceptPolicy = false
    @State private var message: String?
    @State private var mode = 0
    @State private var mfaChallenge: String?
    private var signInPanel: some View {
        VStack(alignment: .leading, spacing: 14) {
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
                    // The server refuses a registration without this, so it is a required,
                    // never pre-ticked choice.
                    Toggle("I have read and agree to the privacy notice and the terms.", isOn: $acceptPolicy)
                        .font(.footnote)
                    HStack(spacing: 16) {
                        if let privacy = URL(string: api.serverURL + "/privacy") { Link("Privacy notice", destination: privacy).font(.footnote) }
                        if let terms = URL(string: api.serverURL + "/terms") { Link("Terms", destination: terms).font(.footnote) }
                    }
                }
                ActionButton(
                    title: mode == 0 ? "Sign in" : (api.state.initialized == true ? "Create player account" : "Create Game Master"),
                    symbol: "arrow.right.circle",
                    disabled: username.isEmpty || password.count < 12 || api.busy
                        || (mode == 1 && api.state.initialized == true && !acceptPolicy)
                ) {
                    Task {
                        do {
                            if mode == 0 { mfaChallenge = try await api.login(username: username, password: password) }
                            else if api.state.initialized == true { try await api.register(username: username, password: password, name: playerName, invite: invite, acceptPolicy: acceptPolicy) }
                            else { try await api.setup(username: username, password: password) }
                        } catch { message = error.localizedDescription }
                    }
                }
                if api.state.initialized != true {
                    Text("First-time installation: select Join to create the Game Master account.").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    Spacer(minLength: 45)
                    Image(systemName: "sparkles")
                        .font(.system(size: 46, weight: .semibold))
                        .foregroundStyle(QuestTheme.gold)
                    PageHeader(eyebrow: "Level up your diploma", title: "DIPLOMA QUEST")
                    Text("Your next chapter starts here.").foregroundStyle(.secondary)
                    if let challenge = mfaChallenge {
                        QuestPanel { MfaCodeStep(challenge: challenge, message: $message, onCancel: { mfaChallenge = nil }) }
                    } else {
                        signInPanel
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

// The second step of a two-step sign-in: the password was right and no session exists yet.
private struct MfaCodeStep: View {
    @EnvironmentObject private var api: QuestAPI
    let challenge: String
    @Binding var message: String?
    let onCancel: () -> Void
    @State private var code = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("One more code").font(.headline)
            Text("Type the six-digit code from your authenticator app, or one of the recovery codes you saved.")
                .font(.footnote).foregroundStyle(.secondary)
            TextField("123456 or ABCDE-FGHIJ", text: $code)
                .textContentType(.oneTimeCode)
                .textInputAutocapitalization(.characters)
                .autocorrectionDisabled()
                .padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
            ActionButton(title: "Continue", symbol: "arrow.right.circle", disabled: code.isEmpty || api.busy) {
                Task {
                    do { try await api.submitMfa(challenge: challenge, code: code.trimmingCharacters(in: .whitespaces)) }
                    catch {
                        message = error.localizedDescription
                        // An expired or revoked challenge is dead; a wrong code is not.
                        if (error as? APIError)?.status == 401,
                           error.localizedDescription.localizedCaseInsensitiveContains("expired")
                            || error.localizedDescription.localizedCaseInsensitiveContains("again") {
                            onCancel()
                        }
                    }
                }
            }
            Button("Start over") { onCancel() }.font(.footnote)
        }
    }
}

struct SettingsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var address = ""
    @State private var message: String?
    @State private var profileName = ""
    @State private var profileAvatar = "🦊"
    private let profileAvatars = ["🦊", "🐉", "🐈", "🦄", "🦉", "🐼", "🐺", "🦋", "🐘"]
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
            if api.state.user?.role == "player", api.state.player != nil {
                Section("Character profile") {
                    TextField("Display name", text: $profileName)
                        .onAppear { profileName = api.state.player?.name ?? "" }
                    Picker("Avatar", selection: $profileAvatar) {
                        ForEach(profileAvatars, id: \.self) { Text($0).tag($0) }
                    }
                    Button("Save profile") {
                        Task {
                            do { try await api.saveProfile(name: profileName, avatar: profileAvatar); message = "Profile saved" }
                            catch let failure { message = failure.localizedDescription }
                        }
                    }
                }
            }
            if api.state.authenticated == true {
                Section("Sign-in") {
                    NavigationLink("Two-step sign-in") { MfaSettingsView() }
                }
            }
            Section("Notifications") {
                if api.state.user?.role == "player" {
                    NavigationLink("Notification preferences") { NotificationPreferencesView() }
                }
            }
            Section("Privacy") {
                if api.state.user?.role == "player" {
                    NavigationLink("Privacy & data") { PrivacyDataView() }
                }
                Text("Sign-in is maintained using a server session cookie. No school portal password is requested or stored by this app. USCI records are pending until reviewed.")
                    .font(.footnote)
            }
        }
                .scrollContentBackground(.hidden)
                .background(QuestTheme.background).navigationTitle("Settings").questCanvas()
            .onAppear { address = api.serverURL }
            .alert("Sign-out error", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
                Button("OK") { message = nil }
            } message: { Text(message ?? "") }
    }
}

// DIP-175: two-step sign-in. The secret is typed into an authenticator app once, the recovery
// codes come back once, and turning it off needs the password and a live code; the server
// signs the other devices out when it is disabled.
struct MfaSettingsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var enteredPassword = ""
    @State private var code = ""
    @State private var enrollment: MfaEnrollment?
    @State private var recoveryCodes: [String] = []
    @State private var message: String?
    private var enabled: Bool { api.state.user?.mfa?.enabled == true }
    private var enrollReady: Bool { enteredPassword.count > 0 && !api.busy }
    private var disableReady: Bool { enteredPassword.count > 0 && !code.isEmpty && !api.busy }
    var body: some View {
        Form {
            if let enrollment {
                Section("Add to your authenticator app") {
                    Text(enrollment.secret)
                        .font(.system(.body, design: .monospaced))
                        .textSelection(.enabled)
                    Text("Type this key into your authenticator app, then enter the six-digit code it shows. Nothing changes until the code is confirmed.")
                        .font(.footnote).foregroundStyle(.secondary)
                    TextField("Code from the app", text: $code)
                        .textContentType(.oneTimeCode)
                        .keyboardType(.numberPad)
                    Button("Turn on two-step sign-in") {
                        Task {
                            do {
                                recoveryCodes = try await api.mfaConfirm(code: code.trimmingCharacters(in: .whitespaces))
                                self.enrollment = nil
                                code = ""
                            } catch { message = error.localizedDescription }
                        }
                    }
                    Button("Cancel", role: .cancel) { self.enrollment = nil }
                }
            } else if enabled {
                Section("Two-step sign-in is on") {
                    Text("\(api.state.user?.mfa?.recoveryRemaining ?? 0) recovery codes left; each one works once.")
                        .font(.footnote).foregroundStyle(.secondary)
                    SecureField("Password", text: $enteredPassword).textContentType(.password)
                    TextField("Current code", text: $code).textContentType(.oneTimeCode)
                    Button("Turn off two-step sign-in", role: .destructive) {
                        Task {
                            do {
                                try await api.mfaDisable(password: enteredPassword, code: code.trimmingCharacters(in: .whitespaces))
                                enteredPassword = ""; code = ""
                            } catch { message = error.localizedDescription }
                        }
                    }
                    .disabled(!disableReady)
                }
            } else {
                Section("Two-step sign-in is off") {
                    Text("A code from an authenticator app, on top of your password, keeps your record safe if the password is ever leaked. You will get ten recovery codes to save.")
                        .font(.footnote).foregroundStyle(.secondary)
                    SecureField("Your password", text: $enteredPassword).textContentType(.password)
                    Button("Set up two-step sign-in") {
                        Task {
                            do { enrollment = try await api.mfaEnroll(password: enteredPassword); enteredPassword = "" }
                            catch { message = error.localizedDescription }
                        }
                    }
                    .disabled(!enrollReady)
                }
            }
            if !recoveryCodes.isEmpty {
                Section("Save your recovery codes") {
                    Text("Each code signs you in once if you lose your phone. They are shown only now.")
                        .font(.footnote).foregroundStyle(.secondary)
                    ForEach(recoveryCodes, id: \.self) { Text($0).font(.system(.body, design: .monospaced)) }
                    Button("Copy all") { UIPasteboard.general.string = recoveryCodes.joined(separator: "\n") }
                    Button("Done") { recoveryCodes = [] }
                }
            }
        }
                .scrollContentBackground(.hidden)
                .background(QuestTheme.background)
        .navigationTitle("Two-step sign-in")
        .questCanvas()
        .alert("Two-step sign-in", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button("OK") { message = nil }
        } message: { Text(message ?? "") }
    }
}

// DIP-186: the switches that mute a kind of note. Delivery, quiet hours and the copy stay on
// the server; this screen only writes `notification_prefs` and shows what came back.
struct NotificationPreferencesView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var error: String?

    var body: some View {
        Form {
            Section {
                Text("A switch here turns that kind of note off on every device. The note's wording is always the server's.")
                    .font(.footnote)
            }
            Section("Kinds") {
                ForEach(NotificationKinds.ordered, id: \.key) { kind in
                    Toggle(
                        kind.label,
                        isOn: Binding(
                            get: { api.inbox?.prefs?[kind.key] ?? true },
                            set: { value in Task { await set(kind.key, value) } }
                        )
                    )
                }
            }
        }
                .scrollContentBackground(.hidden)
                .background(QuestTheme.background)
        .navigationTitle("Notifications")
        .questCanvas()
        .alert("Notifications", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }

    private func set(_ kind: String, _ enabled: Bool) async {
        do { try await api.setNotificationPref(kind: kind, enabled: enabled) }
        catch let failure { error = failure.localizedDescription }
    }
}

struct QuestsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var confirmFocus = false
    @State private var showResult: String?
    @State private var celebration: FocusCelebration?
    @State private var error: String?
    @State private var session: FocusSessionReceipt?
    @State private var sessionOrigin: String?
    @State private var starting = false
    @State private var confirmCancel = false
    // The web offers three blocks and the server already aliases them; iOS offered only the
    // 25-minute one (DIP-188). The keys are the server's own preset names.
    @State private var preset = "classic"
    private let focusPresets: [(key: String, label: String, minutes: Int)] = [
        ("sprint", "15m Sprint", 15),
        ("classic", "25m Classic", 25),
        ("deep", "45m Deep", 45),
    ]

    // The panel promises what the chosen block pays (sprint 20/6, classic 30/10, deep 55/14);
    // a running block advertises its own preset, not whatever is selected now (DIP-188).
    private var focusReward: (xp: Int, coins: Int) {
        switch session?.preset ?? preset {
        case "sprint": return (20, 6)
        case "deep": return (55, 14)
        default: return (30, 10)
        }
    }

    // The receipt belongs to the server that issued it, so every write names the origin captured
    // before the request. Reading `api.serverURL` after an await would file a block started on
    // server A under server B if the address changed while the request was in flight.
    private func receiptStore(for origin: String) -> FocusReceiptStore {
        FocusReceiptStore(defaults: .standard, origin: origin)
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PageHeader(eyebrow: "Earn your way forward", title: "Quest Board")
                    NavigationLink {
                        CourseworkView()
                    } label: {
                        QuestPanel {
                            Label("Coursework drafts", systemImage: "doc.text").font(.headline)
                            Text("Write an answer here and finish it on any device. Nothing is submitted for you.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    .buttonStyle(.plain)
                    if let streak = api.state.streak, (streak.current ?? 0) > 0 {
                        QuestPanel {
                            Text("STREAK").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            Text("\(streak.current ?? 0) day\(streak.current == 1 ? "" : "s") · best \(streak.best ?? 0)")
                                .font(.headline)
                            if streak.streakAtRisk == true {
                                Text("At risk — study today to keep it alive.")
                                    .font(.caption).foregroundStyle(QuestTheme.gold)
                            }
                        }
                    }
                    if api.state.player?.regularFunded == false {
                        QuestPanel {
                            Text("THIS WEEK IS NOT FUNDED YET").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                            Text("XP still counts, but coins will be zero until the Game Master funds the week.").font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    if let due = api.state.reviewQueue, !due.isEmpty {
                        QuestPanel {
                            Text("SPACED REVIEW").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            Text("\(due.count) module\(due.count == 1 ? "" : "s") due. A short review after seven days keeps it in memory.")
                                .font(.subheadline).foregroundStyle(.secondary)
                            ForEach(due.prefix(3)) { item in
                                HStack {
                                    VStack(alignment: .leading) {
                                        Text(item.name).font(.subheadline.bold())
                                        Text("\(item.course_id) · \(item.days_since) days").font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Button("Review") {
                                        Task {
                                            do {
                                                let result = try await api.practice(course: item.course_id, module: item.index)
                                                showResult = "Review: +\(result.xp) XP · +\(result.coins) coins"
                                            } catch let failure {
                                                error = failure.localizedDescription
                                            }
                                        }
                                    }
                                    .disabled(api.state.user?.role != "player")
                                    .font(.caption.bold())
                                }
                            }
                        }
                    }
                    if api.state.user?.role == "player", !(api.state.reviewSets ?? []).isEmpty {
                        ReviewBattlePanel()
                    }
                    if api.state.user?.role == "player", api.state.dailyBattle != nil {
                        DailyBattlePanel()
                    }
                    if let event = api.state.event {
                        EventBannerView(event: event)
                    }
                    if let daily = api.state.dailyQuest {
                        QuestPanel {
                            Text("DAILY QUEST").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            Text(daily.label).font(.headline)
                            Text("\(daily.progress) / \(daily.target) · 20 XP, no coins").font(.caption).foregroundStyle(.secondary)
                            if daily.claimed {
                                Text("✓ Claimed today — a new quest arrives tomorrow").font(.caption).foregroundStyle(QuestTheme.mint)
                            } else {
                                ActionButton(title: "Claim +20 XP", symbol: "star.fill", disabled: daily.progress < daily.target) {
                                    Task {
                                        do {
                                            let result = try await api.dailyClaim()
                                            showResult = "Daily quest: +\(result.xp) XP"
                                        } catch let failure {
                                            error = failure.localizedDescription
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if api.state.user?.role == "player", let powers = api.state.powers?.active, !powers.isEmpty {
                        QuestPanel {
                            Text("ACTIVE POWERS").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            ForEach(powers) { power in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(power.label) — \(power.detail)").font(.subheadline.bold())
                                    Text("until \(powerExpiryLabel(power.expiresAt))" + (power.note?.isEmpty == false ? " · \(power.note!)" : ""))
                                        .font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    QuestPanel {
                        Label("Focus session", systemImage: "timer").font(.title3.bold())
                        Text("The server issues the timer and checks the elapsed time, so pausing cannot earn faster. Up to two rewarded sessions per day.")
                            .foregroundStyle(.secondary)
                        HStack { Text("+\(focusReward.xp) XP"); Spacer(); Text("Up to \(focusReward.coins) study coins").foregroundStyle(QuestTheme.gold) }.font(.subheadline.bold())
                        if api.state.user?.role == "player" {
                            if let session {
                                if let frozen = session.pausedLeft {
                                    Text(frozen > 0 ? "\(frozen / 60):\(String(format: "%02d", frozen % 60)) left · paused" : "Paused")
                                        .font(.title3.bold()).monospacedDigit()
                                } else {
                                    TimelineView(.periodic(from: .now, by: 1)) { context in
                                        let end = dqISOFractional.date(from: session.endsAt) ?? Date()
                                        let left = max(0, Int(end.timeIntervalSince(context.date)))
                                        Text(left > 0 ? "\(left / 60):\(String(format: "%02d", left % 60)) left" : "Ready to finish")
                                            .font(.title3.bold()).monospacedDigit()
                                    }
                                }
                                HStack(spacing: 16) {
                                    ActionButton(title: "Finish timed session", symbol: "checkmark.circle.fill") {
                                    // Only clear the receipt this request completed; a duplicate
                                    // response must not wipe a newer timer. The token is only
                                    // valid on the server that issued it, so a block left
                                    // behind by a server switch is never sent to the new one.
                                    let completedId = session.sessionId
                                    let origin = sessionOrigin ?? api.serverURL
                                    guard stillSelected(origin) else {
                                        error = "That block belongs to the previous server. Switch back to finish or cancel it."
                                        return
                                    }
                                    Task {
                                        do {
                                            let result = try await api.focusComplete(sessionId: completedId)
                                            clearReceipt(matching: completedId, origin: origin)
                                            celebration = FocusCelebration(xp: result.xp, coins: result.coins, tickets: result.spins ?? 0)
                                        } catch let failure {
                                            if failure.localizedDescription.localizedCaseInsensitiveContains("not active") {
                                                clearReceipt(matching: completedId, origin: origin)
                                            }
                                            error = failure.localizedDescription
                                        }
                                    }
                                    }
                                    Button(session.pausedLeft == nil ? "Pause" : "Resume") {
                                        if session.pausedLeft == nil { pauseSession() } else { resumeSession() }
                                    }
                                    .font(.subheadline.bold())
                                    Button("Cancel", role: .destructive) { confirmCancel = true }
                                }
                            } else {
                                HStack(spacing: 8) {
                                    ForEach(focusPresets, id: \.key) { option in
                                        Button(option.label) { preset = option.key }
                                            .font(.caption.bold())
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 7)
                                            .background(Capsule().fill(preset == option.key ? QuestTheme.violet : QuestTheme.line))
                                            .foregroundStyle(preset == option.key ? QuestTheme.ink : .secondary)
                                            .buttonStyle(.plain)
                                    }
                                }
                                ActionButton(
                                    title: "Start \(focusPresets.first { $0.key == preset }?.minutes ?? 25)-minute timer",
                                    symbol: "play.fill",
                                    disabled: starting
                                ) {
                                    let chosen = preset
                                    let origin = api.serverURL
                                    Task {
                                        starting = true
                                        do {
                                            let started = try await api.focusStart(preset: chosen, courseId: nil)
                                            receiptStore(for: origin).save(started)
                                            // A response that lands after the address changed is
                                            // stored for its own origin but not shown here, or
                                            // the old server's timer would sit over the new one.
                                            if stillSelected(origin) {
                                                session = started
                                                sessionOrigin = origin
                                            }
                                        } catch let failure {
                                            error = failure.localizedDescription
                                        }
                                        starting = false
                                    }
                                }
                                Button("Record an offline session") { confirmFocus = true }
                                    .font(.subheadline.bold())
                            }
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
                .confirmationDialog("Did you study away from this device?", isPresented: $confirmFocus) {
                    Button("Yes, record the offline session") {
                        let chosen = preset
                        Task { do { let result = try await api.focus(preset: chosen); showResult = "+\(result.xp) XP · +\(result.coins) coins" } catch let failure { error = failure.localizedDescription } }
                    }
                }
                .confirmationDialog("Cancel this focus block?", isPresented: $confirmCancel, titleVisibility: .visible) {
                    Button("Cancel the block", role: .destructive) {
                        guard let running = session else { return }
                        Task { await cancelSession(running) }
                    }
                    Button("Keep it running", role: .cancel) {}
                } message: {
                    Text("The server frees the block immediately, but it earns no XP and no study coins.")
                }
                .onAppear { if session == nil { restoreReceipt() } }
                .onChange(of: api.serverURL) { _, _ in restoreReceipt() }
                .alert("Quest complete", isPresented: Binding(get: { showResult != nil }, set: { if !$0 { showResult = nil } })) {
                    Button("Continue") { showResult = nil }
                } message: { Text(showResult ?? "") }
                .alert("Quest unavailable", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK") { error = nil } } message: { Text(error ?? "") }
                .sheet(item: $celebration) { item in
                    FocusCelebrationView(celebration: item) { celebration = nil }
                }
        }
    }

    // The receipt is the only handle on a server-owned block, so a cancel that the server
    // refused to find still clears it locally; leaving it would keep a dead timer on screen.
    private func cancelSession(_ running: FocusSessionReceipt) async {
        let origin = sessionOrigin ?? api.serverURL
        guard stillSelected(origin) else {
            error = "That block belongs to the previous server. Switch back to cancel it."
            return
        }
        do {
            try await api.focusCancel(sessionId: running.sessionId)
            clearReceipt(matching: running.sessionId, origin: origin)
            showResult = "Block cancelled — no XP, and a new block can start now."
        } catch let failure {
            if failure.localizedDescription.localizedCaseInsensitiveContains("not active") {
                clearReceipt(matching: running.sessionId, origin: origin)
                showResult = "That block had already ended. Start a new one when you are ready."
            } else {
                error = failure.localizedDescription
            }
        }
    }

    // Pause freezes only this device's countdown: the server block keeps its wall clock, so a
    // finish after a pause still pays. Resume re-anchors endsAt to the frozen remainder, matching
    // the web timer and the Android pause/break controls. Both write through to the receipt so a
    // task kill does not silently unpause the block.
    private func pauseSession() {
        guard var running = session, running.pausedLeft == nil,
              let end = dqISOFractional.date(from: running.endsAt) else { return }
        running.pausedLeft = max(0, Int(end.timeIntervalSinceNow))
        running.pausedAt = dqISOFractional.string(from: Date())
        session = running
        if let origin = sessionOrigin { receiptStore(for: origin).save(running) }
    }

    private func resumeSession() {
        guard var running = session, let left = running.pausedLeft else { return }
        running.endsAt = dqISOFractional.string(from: Date().addingTimeInterval(TimeInterval(left)))
        running.pausedLeft = nil
        running.pausedAt = nil
        session = running
        if let origin = sessionOrigin { receiptStore(for: origin).save(running) }
    }

    private func stillSelected(_ origin: String) -> Bool {
        ServerOrigin.canonicalKey(origin) == ServerOrigin.canonicalKey(api.serverURL)
    }

    private func clearReceipt(matching id: String, origin: String) {
        guard session?.sessionId == id else { return }
        session = nil
        sessionOrigin = nil
        receiptStore(for: origin).save(nil)
    }

    // Switching servers replaces the timer on screen with the one that server holds, so a
    // block issued by the previous origin is neither shown nor cleared against the new one.
    private func restoreReceipt() {
        let origin = api.serverURL
        session = receiptStore(for: origin).load()
        sessionOrigin = session == nil ? nil : origin
    }

}

// Review Battle lives in its own type: QuestsView is already at the SwiftLint
// type_body_length ceiling, and an in-flight battle is self-contained state.
private struct ReviewBattlePanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var battle: BattleStart?
    @State private var battleAnswers: [Int?] = []
    @State private var result: String?
    @State private var failure: String?

    var body: some View {
        QuestPanel {
            Text("REVIEW BATTLE").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            if let active = battle {
                battleQuestions(active)
            } else {
                battleSetList
            }
        }
        .alert("Battle complete", isPresented: Binding(get: { result != nil }, set: { if !$0 { result = nil } })) {
            Button("Continue") { result = nil }
        } message: { Text(result ?? "") }
        .alert("Battle unavailable", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK") { failure = nil }
        } message: { Text(failure ?? "") }
    }

    @ViewBuilder
    private func battleQuestions(_ active: BattleStart) -> some View {
        Text("\(active.title) — \(active.module.isEmpty ? active.courseName : active.module)")
            .font(.headline)
        ForEach(Array(active.questions.enumerated()), id: \.offset) { qi, question in
            VStack(alignment: .leading, spacing: 6) {
                Text("\(qi + 1). \(question.question)").font(.subheadline.bold())
                ForEach(Array(question.options.enumerated()), id: \.offset) { oi, option in
                    Button {
                        if qi < battleAnswers.count { battleAnswers[qi] = oi }
                    } label: {
                        Text("\(qi < battleAnswers.count && battleAnswers[qi] == oi ? "✓ " : "")\(option)")
                            .font(.subheadline)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(
                                RoundedRectangle(cornerRadius: 10)
                                    .fill(qi < battleAnswers.count && battleAnswers[qi] == oi ? QuestTheme.gold.opacity(0.25) : Color.white.opacity(0.06))
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        ActionButton(
            title: "Submit answers",
            symbol: "checkmark",
            disabled: api.busy || battleAnswers.contains(nil)
        ) {
            Task { await answerBattle(active) }
        }
        Button("Back") {
            battle = nil
            battleAnswers = []
        }
        .font(.caption)
    }

    @ViewBuilder
    private var battleSetList: some View {
        let sets = api.state.reviewSets ?? []
        Text("Three-question reviews drawn from your spaced-repetition queue. Each set battles once a day; the server picks a due module first.")
            .font(.footnote).foregroundStyle(.secondary)
        if sets.contains(where: { $0.due && !$0.battledToday }) {
            ActionButton(title: "Battle a due set", symbol: "bolt.fill", disabled: api.busy) {
                Task { await startBattle(nil) }
            }
        }
        ForEach(sets) { set in
            HStack {
                VStack(alignment: .leading) {
                    Text(set.title).font(.subheadline.bold())
                    Text("\(set.due ? "due" : "practice")\(set.battledToday ? " · done today" : "")")
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Button("Battle") { Task { await startBattle(set.id) } }
                    .disabled(api.busy || set.battledToday)
                    .font(.caption.bold())
            }
        }
    }

    private func startBattle(_ setId: String?) async {
        do {
            let started = try await api.battleStart(setId: setId)
            battle = started
            battleAnswers = Array(repeating: nil, count: started.questions.count)
        } catch let failure {
            self.failure = failure.localizedDescription
        }
    }

    private func answerBattle(_ active: BattleStart) async {
        do {
            let answer = try await api.battleAnswer(
                setId: active.setId,
                version: active.version,
                answers: battleAnswers.map { $0 ?? -1 }
            )
            battle = nil
            battleAnswers = []
            result = "Battle: \(answer.score)/\(answer.total) · +\(answer.xp) XP · +\(answer.coins) coins"
        } catch let failure {
            self.failure = failure.localizedDescription
        }
    }
}

// Session novelty (DIP-316): the daily seeded battle and the Ellie event strip are
// self-contained panels so QuestsView stays under the SwiftLint body-length ceiling.
private struct DailyBattlePanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var answers: [Int?] = []
    @State private var loadedKey = ""
    @State private var result: String?
    @State private var failure: String?
    @State private var finished = false

    var body: some View {
        QuestPanel {
            Text("DAILY BATTLE").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            if let db = api.state.dailyBattle {
                if db.available != true {
                    Text("The pool is still growing — the Game Master can author review sets first.")
                        .font(.footnote).foregroundStyle(.secondary)
                } else if db.done == true || finished {
                    if let r = db.result {
                        Text("Today's battle is scored: \(r.score)/\(r.total) · +\(r.xp) XP · +\(r.coins) coins. A fresh set arrives tomorrow.")
                            .font(.footnote).foregroundStyle(.secondary)
                    } else {
                        Text("Today's battle is scored — a fresh set arrives tomorrow.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                } else {
                    Text("The same five questions for everyone today — one scored attempt, checked on the server.")
                        .font(.footnote).foregroundStyle(.secondary)
                    ForEach(Array((db.questions ?? []).enumerated()), id: \.offset) { qi, question in
                        VStack(alignment: .leading, spacing: 6) {
                            Text("\(qi + 1). \(question.question)").font(.subheadline.bold())
                            ForEach(Array(question.options.enumerated()), id: \.offset) { oi, option in
                                Button {
                                    if qi < answers.count { answers[qi] = oi }
                                } label: {
                                    Text("\(qi < answers.count && answers[qi] == oi ? "✓ " : "")\(option)")
                                        .font(.subheadline)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(.horizontal, 12)
                                        .padding(.vertical, 8)
                                        .background(
                                            RoundedRectangle(cornerRadius: 10)
                                                .fill(qi < answers.count && answers[qi] == oi ? QuestTheme.gold.opacity(0.25) : Color.white.opacity(0.06))
                                        )
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                    ActionButton(
                        title: "Submit answers",
                        symbol: "checkmark",
                        disabled: api.busy || answers.contains(nil) || (db.version ?? "").isEmpty
                    ) {
                        Task { await submit(db) }
                    }
                }
            }
        }
        .onAppear(perform: resetAnswers)
        .onChange(of: api.state.dailyBattle.map { "\($0.day ?? ""):\($0.version ?? "")" } ?? "") { _, _ in resetAnswers() }
        .alert("Daily battle complete", isPresented: Binding(get: { result != nil }, set: { if !$0 { result = nil } })) {
            Button("Continue") { result = nil }
        } message: { Text(result ?? "") }
        .alert("Daily battle unavailable", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
            Button("OK") { failure = nil }
        } message: { Text(failure ?? "") }
    }

    private func resetAnswers() {
        let db = api.state.dailyBattle
        let key = "\(db?.day ?? ""):\(db?.version ?? "")"
        guard key != loadedKey else { return }
        loadedKey = key
        finished = false
        answers = Array(repeating: nil, count: db?.questions?.count ?? 0)
    }

    private func submit(_ db: DailyBattle) async {
        do {
            let answer = try await api.dailyBattleAnswer(version: db.version ?? "", answers: answers.map { $0 ?? -1 })
            // Mark finished locally so a failed refresh cannot re-arm the one daily attempt.
            finished = true
            result = "Daily battle: \(answer.score)/\(answer.total) · +\(answer.xp) XP · +\(answer.coins) coins"
        } catch let failure {
            self.failure = failure.localizedDescription
        }
    }
}

private struct EventBannerView: View {
    let event: GameEvent
    var body: some View {
        QuestPanel {
            Text("ELLIE EVENT").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("\(event.name) — ends \(powerExpiryLabel(event.endsAt))").font(.subheadline.bold())
            Text("Casino ×\(event.casinoMult ?? 1) · daily quest +\(event.questBonus ?? 0) XP" + (event.cosmetic?.isEmpty == false ? " · limited cosmetic unlocked" : ""))
                .font(.caption).foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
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
                    if let player = api.state.player {
                        MetricView(caption: "Study coins · 4 = $1", number: "\(player.studyCoins ?? 0)", icon: "circle.hexagongrid.fill")
                        Text("\(player.arcadeCoins ?? 0) arcade coins are play money from Ellie's Arcade and never redeem here. Study coins are funded weekly.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    BirthdayWishPanel()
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
                                ActionButton(title: "Redeem", symbol: "gift", disabled: (api.state.player?.studyCoins ?? 0) < reward.coins) { selectedReward = reward }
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

struct BirthdayWishPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var wish = ""
    @State private var saved = false
    @State private var busy = false
    @State private var error: String?
    @State private var notice: String?

    private var gift: RewardClaim? {
        api.state.claims?.first { $0.reward_id == "birthday-wish-2026" }
    }

    var body: some View {
        if let gift {
            QuestPanel {
                Text("YOUR BIRTHDAY WISH").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                Text("The wish is entirely your choice, Tay. Choose anything you wish for. No coins to spend.")
                    .font(.footnote).foregroundStyle(.secondary)
                if api.state.user?.role == "player" && gift.fulfilled == 0 {
                    TextField("What is your birthday wish?", text: $wish, axis: .vertical)
                        .lineLimit(3...5)
                        .padding(12)
                        .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                    ActionButton(title: busy ? "Saving…" : "Save my wish", symbol: "heart.fill", disabled: busy || wish.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                        Task { await save() }
                    }
                } else {
                    Text(gift.birthday_wish?.isEmpty == false ? gift.birthday_wish! : "Tay can choose her wish whenever she is ready.")
                        .font(.subheadline)
                }
                if let error { Text(error).font(.caption).foregroundStyle(QuestTheme.danger) }
                if let notice { Text(notice).font(.caption).foregroundStyle(QuestTheme.mint) }
            }
            .onAppear { wish = gift.birthday_wish ?? "" }
            .onChange(of: gift.birthday_wish) { _, value in if !saved { wish = value ?? "" } }
        }
    }

    private func save() async {
        guard !busy else { return }
        busy = true; error = nil; notice = nil
        defer { busy = false }
        do {
            try await api.saveBirthdayWish(wish.trimmingCharacters(in: .whitespacesAndNewlines))
            saved = true
            notice = "Your birthday wish is saved. Your Game Master can see your choice."
        } catch let failure { error = failure.localizedDescription }
    }
}

// The session-complete beat: Ellie celebrates with the server's payout numbers. With
// Reduce Motion on, the pose and numbers render settled instead of springing in.
private struct FocusCelebrationView: View {
    let celebration: FocusCelebration
    let onDismiss: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var popped = false

    var body: some View {
        ZStack {
            QuestTheme.room.ignoresSafeArea()
            VStack(spacing: 12) {
                Image("EllieCelebrate")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 150, height: 175)
                    .scaleEffect(reduceMotion || popped ? 1 : 0.88)
                    .opacity(reduceMotion || popped ? 1 : 0.4)
                    .accessibilityLabel("Ellie celebrates your finished session")
                Text("TIMED SESSION COMPLETE!")
                    .font(QuestFont.pixel(9))
                    .tracking(1.2)
                    .foregroundStyle(QuestTheme.mint)
                ForEach(celebration.parts, id: \.self) { part in
                    Text(part)
                        .font(QuestFont.display(20, weight: .bold))
                        .foregroundStyle(QuestTheme.gold)
                }
                Button("Continue adventure") { onDismiss() }
                    .buttonStyle(.borderedProminent)
                    .tint(QuestTheme.violet)
                    .foregroundStyle(QuestTheme.ink)
                    .padding(.top, 6)
            }
            .padding(24)
        }
        .onAppear {
            guard !reduceMotion else {
                popped = true
                return
            }
            withAnimation(.spring(response: 0.5, dampingFraction: 0.6)) { popped = true }
        }
    }
}
