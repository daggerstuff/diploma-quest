import SwiftUI
import UniformTypeIdentifiers

// DIP-239: the same three rights the web profile and the Android settings screen offer, on the
// surface an iPhone player actually has. Everything it shows comes from the server: the policy
// version and the consent categories ride bootstrap, and the export is the server's own zip.
struct PrivacyDataView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var archive = ZipArchive()
    @State private var exporting = false
    @State private var confirmingDelete = false
    @State private var working = false
    @State private var message: String?
    @State private var error: String?
    @State private var pendingConsent: [String: Bool] = [:]
    @State private var consentChain: Task<Void, Never>?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                PageHeader(eyebrow: "Your data, your call", title: "Privacy & Data")
                dataPanel
                // /api/password is player-only; a Game Master session can never succeed here.
                if api.state.user?.role == "player" { PasswordChangePanel() }
                if api.state.user?.role == "player" { LoadoutPanel() }
                if let policy = api.state.policy { policyPanel(policy) }
                consentPanel
            }.padding(18)
        }
        .questCanvas()
        .navigationTitle("Privacy & Data")
        .navigationBarTitleDisplayMode(.inline)
        .fileExporter(
            isPresented: $exporting,
            document: archive,
            contentType: .zip,
            defaultFilename: PrivacyActions.exportFileName
        ) { result in
            if case let .failure(failure) = result { error = failure.localizedDescription }
            else { message = "Saved your archive." }
        }
        .sheet(isPresented: $confirmingDelete) {
            DeleteAccountSheet()
        }
        .alert("Privacy", isPresented: Binding(get: { message != nil }, set: { if !$0 { message = nil } })) {
            Button("OK") { message = nil }
        } message: { Text(message ?? "") }
        .alert("Could not finish", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }

    private var dataPanel: some View {
        QuestPanel {
            Text("YOUR DATA").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("Take a copy of everything this server holds for you, or remove the account for good.")
                .font(.subheadline).foregroundStyle(.secondary)
            HStack {
                Button("Export my data") { Task { await export() } }
                    .buttonStyle(QuestVioletButtonStyle())
                    .disabled(working)
                Button("Delete account", role: .destructive) { confirmingDelete = true }
                    .disabled(working)
            }
        }
    }

    private func policyPanel(_ policy: PolicyState) -> some View {
        QuestPanel {
            Text("POLICY").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("Privacy notice and terms, version \(policy.version).")
                .font(.subheadline).foregroundStyle(.secondary)
            if policy.accepted {
                Text("You accepted this version.").font(.footnote).foregroundStyle(QuestTheme.mint)
            } else {
                Button("Accept the current policy") {
                    Task {
                        do { try await api.acceptPolicy() }
                        catch let failure { error = failure.localizedDescription }
                    }
                }
                .disabled(working)
            }
            HStack {
                if let notice = serverPage(policy.privacyPath) {
                    Link("Privacy notice", destination: notice).font(.footnote)
                }
                if let terms = serverPage(policy.termsPath) {
                    Link("Terms", destination: terms).font(.footnote)
                }
            }
        }
    }

    @ViewBuilder private var consentPanel: some View {
        QuestPanel {
            Text("CONSENT").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("Each choice is stored on the server and applies as soon as you change it. Withdrawing coursework consent never deletes drafts you already wrote.")
                .font(.subheadline).foregroundStyle(.secondary)
        }
        if let categories = api.state.consent {
            ForEach(categories) { category in
                QuestPanel {
                    Toggle(isOn: Binding(
                        get: { pendingConsent[category.key] ?? category.granted },
                        set: { granted in Task { await setConsent(category.key, granted) } }
                    )) {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(category.label).font(.subheadline.bold())
                            Text(category.detail).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    // The configured origin may carry a trailing slash; joining the server's absolute path onto
    // it directly would ask for `//privacy`, which the static handler does not serve.
    private func serverPage(_ path: String) -> URL? {
        let origin = api.serverURL.hasSuffix("/") ? String(api.serverURL.dropLast()) : api.serverURL
        return URL(string: origin + path)
    }

    private func export() async {
        working = true
        defer { working = false }
        do {
            archive = ZipArchive(data: try await api.exportArchive())
            exporting = true
        } catch let failure {
            error = failure.localizedDescription
        }
    }

    private func setConsent(_ key: String, _ granted: Bool) async {
        pendingConsent[key] = granted
        // One shared chain for every category: each consent POST refreshes the shared
        // bootstrap, so concurrent chains could land an older snapshot after a newer one.
        let previous = consentChain
        let task = Task {
            await previous?.value
            do {
                // submit() re-reads bootstrap after the POST.
                try await api.setConsent(key: key, granted: granted)
            } catch let failure {
                pendingConsent[key] = nil
                error = failure.localizedDescription
                return
            }
            // Only retire the optimistic value once the re-read bootstrap agrees, so a
            // stale snapshot cannot snap the toggle back to the old value.
            let confirmed = api.state.consent?.first(where: { $0.key == key })?.granted
            if confirmed == granted { pendingConsent[key] = nil }
        }
        consentChain = task
    }
}

private struct LoadoutPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var error: String?

    var body: some View {
        QuestPanel {
            Text("LOADOUT").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("Titles and portrait frames earned from milestones, granted by your Game Master, or bought with arcade coins.")
                .font(.subheadline).foregroundStyle(.secondary)
            let items = api.state.gear?.items ?? []
            let loadout = api.state.gear?.loadout
            ForEach(["title", "frame"], id: \.self) { kind in
                Text(kind == "title" ? "TITLES" : "FRAMES").font(.caption.bold()).foregroundStyle(.secondary)
                ForEach(items.filter { $0.kind == kind }) { item in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.label).font(.subheadline.bold())
                            Text(item.desc).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        let equipped = kind == "title" ? loadout?.title == item.id : loadout?.frame == item.id
                        if equipped {
                            Text("Equipped").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                        } else if !item.unlocked, let price = item.price, price > 0 {
                            let coins = api.state.player?.arcadeCoins ?? 0
                            Button("Buy · \(price)") {
                                Task {
                                    do { try await api.gearBuy(item: item.id) }
                                    catch let failure { error = failure.localizedDescription }
                                }
                            }
                            .font(.footnote.bold())
                            .disabled(api.busy || coins < price)
                        } else {
                            Button("Equip") {
                                Task {
                                    do { try await api.gearEquip(kind: kind, item: item.id) }
                                    catch let failure { error = failure.localizedDescription }
                                }
                            }
                            .font(.footnote.bold())
                            .disabled(api.busy || !item.unlocked)
                        }
                    }
                }
            }
        }
        .alert("Loadout", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }
}

private struct PasswordChangePanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var current = ""
    @State private var next = ""
    @State private var confirm = ""
    @State private var working = false
    @State private var notice: String?
    @State private var error: String?

    var body: some View {
        QuestPanel {
            Text("CHANGE PASSWORD").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text("If your password is ever at risk, change it here. Every other signed-in device is signed out; this one stays signed in.")
                .font(.subheadline).foregroundStyle(.secondary)
            SecureField("Current password", text: $current)
                .textContentType(.password)
            SecureField("New password", text: $next)
                .textContentType(.newPassword)
            SecureField("Confirm new password", text: $confirm)
                .textContentType(.newPassword)
            Button("Change password") { Task { await change() } }
                .buttonStyle(QuestVioletButtonStyle())
                .disabled(!PrivacyActions.passwordReady(current: current, next: next, confirm: confirm) || working)
        }
        .alert("Password", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("OK") { notice = nil }
        } message: { Text(notice ?? "") }
        .alert("Could not change password", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }

    private func change() async {
        working = true
        defer { working = false }
        do {
            try await api.changePassword(current: current, next: next)
            current = ""
            next = ""
            confirm = ""
            notice = "Password changed. Your other devices were signed out."
        } catch let failure {
            error = failure.localizedDescription
        }
    }
}

private struct DeleteAccountSheet: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    @State private var password = ""
    @State private var typed = ""
    @State private var working = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Text("This removes your account, your progress, your drafts and your evidence files from this server. It cannot be undone.")
                        .font(.footnote)
                }
                Section {
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                    TextField("Type DELETE to confirm", text: $typed)
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                }
                Section {
                    Button("Delete forever", role: .destructive) {
                        Task { await deleteAccount() }
                    }
                    .disabled(!PrivacyActions.confirmationReady(password: password, typed: typed) || working)
                    Button("Cancel", role: .cancel) { dismiss() }
                }
            }
                .scrollContentBackground(.hidden)
                .background(QuestTheme.background)
            .navigationTitle("Delete this account?")
            .navigationBarTitleDisplayMode(.inline)
            .alert("Not deleted", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
                Button("OK") { error = nil }
            } message: { Text(error ?? "") }
        }
    }

    private func deleteAccount() async {
        working = true
        defer { working = false }
        do {
            try await api.deleteAccount(password: password)
            dismiss()
        } catch let failure {
            error = failure.localizedDescription
        }
    }
}

struct ZipArchive: FileDocument {
    static var readableContentTypes: [UTType] { [.zip] }
    var data: Data

    init(data: Data = Data()) { self.data = data }

    init(configuration: ReadConfiguration) throws {
        data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}
