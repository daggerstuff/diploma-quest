import SwiftUI
import UniformTypeIdentifiers
import QuickLook

struct RecordsView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var selectedCourse = ""
    @State private var status = "completed"
    @State private var grade = ""
    @State private var csv = ""
    @State private var preview: CSVPreview?
    @State private var openEvidence = false
    @State private var openCSV = false
    @State private var previewURL: URL?
    @State private var notice: String?
    @State private var error: String?

    private var courses: [Course] { api.state.curriculum ?? [] }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    PageHeader(eyebrow: "Verified versus practiced", title: "USCI Records")
                    QuestPanel {
                        Label("No direct school connection", systemImage: "lock.shield").font(.headline)
                        Text("""
                        Imported records are claims until inspected by the Game Master. \
                        We don't request USCI credentials, and manual review isn't independent verification.
                        """)
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    if api.state.player != nil {
                        QuestPanel {
                            Text("IMPORT SCHOOL EVIDENCE").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                            Picker("Course", selection: $selectedCourse) {
                                ForEach(courses) { course in Text("\(course.code) · \(course.name)").tag(course.id) }
                            }
                            Picker("Course status", selection: $status) {
                                Text("Completed").tag("completed")
                                Text("In progress").tag("in_progress")
                            }
                            TextField("Grade (optional)", text: $grade)
                                .textFieldStyle(.roundedBorder)
                            ActionButton(title: "Attach PNG, JPG or PDF", symbol: "paperclip") { openEvidence = true }
                            Text("5MB maximum. Original record uploads remain private on the server.").font(.caption).foregroundStyle(.secondary)
                        }
                        QuestPanel {
                            Text("CSV PROGRESS IMPORT").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                            Text("Header: course_code,status,grade").font(.footnote).foregroundStyle(.secondary)
                            ActionButton(title: "Choose CSV file", symbol: "doc.text") { openCSV = true }
                            if let preview {
                                Text("\(preview.matched.count) matched · \(preview.unknown.count) unmatched").font(.subheadline)
                                ActionButton(title: "Stage as unverified records", symbol: "tray.and.arrow.down") {
                                    Task {
                                        do { try await api.stageCSV(csv); notice = "CSV staged for review"; self.preview = nil }
                                        catch let failure { error = failure.localizedDescription }
                                    }
                                }
                            }
                        }
                        Text("EVIDENCE INBOX").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                        ForEach(api.state.evidence ?? []) { item in
                            QuestPanel {
                                HStack {
                                    VStack(alignment: .leading, spacing: 5) {
                                        Text(item.course_id).font(.headline)
                                        Text("\(item.status) · \(item.grade ?? "No grade")").font(.caption).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Text(item.state.uppercased()).font(.caption.bold())
                                        .foregroundStyle(item.state == "accepted" ? QuestTheme.mint : QuestTheme.gold)
                                }
                                if item.filename != nil && api.state.user?.isMaster == true {
                                    Button("Download evidence for inspection") {
                                        Task { await inspect(item) }
                                    }.font(.footnote)
                                }
                            }
                        }
                    } else { Text("Register the player to begin importing records.").foregroundStyle(.secondary) }
                }.padding(18)
            }.questCanvas()
                .quickLookPreview($previewURL)
                .onChange(of: previewURL) { oldValue, newValue in if newValue == nil { removeEvidenceCopy(oldValue) } }
                .onAppear { purgeStaleEvidenceCopies(); if selectedCourse.isEmpty { selectedCourse = courses.first?.id ?? "" } }
                .fileImporter(isPresented: $openEvidence, allowedContentTypes: [.pdf, .png, .jpeg]) { result in
                    Task {
                        do {
                            let url = try result.get()
                            guard url.startAccessingSecurityScopedResource() else { throw APIError(message: "Cannot read the selected file") }
                            defer { url.stopAccessingSecurityScopedResource() }
                            let data = try Data(contentsOf: url)
                            let receipt = try await api.uploadEvidence(course: selectedCourse, status: status, grade: grade, bytes: data)
                            notice = "Submitted \(receipt.course) for review"
                        } catch let failure { error = failure.localizedDescription }
                    }
                }
                .fileImporter(isPresented: $openCSV, allowedContentTypes: [.commaSeparatedText, .plainText]) { result in
                    Task {
                        do {
                            let url = try result.get()
                            guard url.startAccessingSecurityScopedResource() else { throw APIError(message: "Cannot read CSV") }
                            defer { url.stopAccessingSecurityScopedResource() }
                            let text = try String(contentsOf: url, encoding: .utf8)
                            csv = text
                            preview = try await api.previewCSV(text)
                        } catch let failure { error = failure.localizedDescription }
                    }
                }
                .alert(
                    "Record update",
                    isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })
                ) { Button("OK") { notice = nil } } message: { Text(notice ?? "") }
                .alert(
                    "Import error",
                    isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
                ) { Button("OK") { error = nil } } message: { Text(error ?? "") }
        }
    }
    private func inspect(_ item: Evidence) async {
        do {
            let data = try await api.evidenceData(item.id)
            let ext = (item.filename as NSString?)?.pathExtension ?? "pdf"
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("dq-evidence-\(item.id).\(ext)")
            try data.write(to: url, options: .atomic)
            previewURL = url
        } catch let failure { error = failure.localizedDescription }
    }
}

/// QuickLook temp files hold school evidence; never leave them behind.
private func removeEvidenceCopy(_ url: URL?) {
    guard let url else { return }
    try? FileManager.default.removeItem(at: url)
}

/// Backstop for copies orphaned by an earlier launch: drop dq-evidence-*/dq-review-* older than an hour.
private func purgeStaleEvidenceCopies() {
    let dir = FileManager.default.temporaryDirectory
    guard let items = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey]) else { return }
    let cutoff = Date().addingTimeInterval(-3600)
    for url in items where url.lastPathComponent.hasPrefix("dq-evidence-") || url.lastPathComponent.hasPrefix("dq-review-") {
        let modified = (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
        if modified < cutoff { try? FileManager.default.removeItem(at: url) }
    }
}

struct MasterView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var invitation: String?
    @State private var inspectedIDs: Set<String> = []
    @State private var previewURL: URL?
    @State private var pendingReview: Evidence?
    @State private var pendingMilestone: Milestone?
    @State private var pendingClaim: RewardClaim?
    @State private var error: String?
    @State private var success: String?
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                PageHeader(eyebrow: "Verified controls", title: "Game Master")
                QuestPanel {
                    Text("INVITE PLAYER").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                    ActionButton(title: "Generate one-time invitation", symbol: "person.badge.plus") {
                        Task { do { invitation = try await api.invite().invite } catch let failure { error = failure.localizedDescription } }
                    }
                    if let invitation {
                        Text(invitation).font(.caption.monospaced()).textSelection(.enabled)
                        ShareLink(item: invitation) { Label("Share invite", systemImage: "square.and.arrow.up") }
                    }
                }
                QuestPanel {
                    Text("WEEKLY FUNDING").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("$25: $15 regular · $7.50 milestones · $2.50 mystery")
                    let funded = api.state.player?.regularFunded == true
                    ActionButton(
                        title: funded ? "Current week funded" : "Record weekly funding",
                        symbol: "wallet.pass",
                        disabled: api.state.player == nil || funded
                    ) {
                        Task { do { try await api.submit("fund"); success = "Funding recorded" } catch let failure { error = failure.localizedDescription } }
                    }
                }
                Text("REVIEW EVIDENCE").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                ForEach((api.state.evidence ?? []).filter { $0.state == "pending" }) { record in
                    QuestPanel {
                        Text("\(record.course_id) · \(record.status)").font(.headline)
                        Text(record.filename == nil ? "Metadata only: cannot approve" : "Attached file must be inspected before approval")
                            .font(.footnote).foregroundStyle(.secondary)
                        if record.filename != nil {
                            Button("Inspect attached record") {
                                Task {
                                    do {
                                        let data = try await api.evidenceData(record.id)
                                        let ext = (record.filename! as NSString).pathExtension
                                        let url = FileManager.default.temporaryDirectory.appendingPathComponent("dq-review-\(record.id).\(ext)")
                                        try data.write(to: url, options: .atomic)
                                        inspectedIDs.insert(record.id)
                                        previewURL = url
                                    } catch let failure { error = failure.localizedDescription }
                                }
                            }.font(.footnote)
                        }
                        if record.status == "completed", record.filename != nil {
                            ActionButton(
                                title: "Approve after inspecting evidence",
                                symbol: "checkmark.shield",
                                disabled: !inspectedIDs.contains(record.id)
                            ) { pendingReview = record }
                        }
                        Button("Reject record", role: .destructive) {
                            Task {
                                do { try await api.submit("evidence/review", ["id": record.id, "decision": "reject"]) }
                                catch let failure { error = failure.localizedDescription }
                            }
                        }
                    }
                }
                Text("MILESTONES").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                ForEach(api.state.milestones ?? []) { milestone in
                    let eligible = isEligible(milestone, player: api.state.player)
                    QuestPanel {
                        HStack {
                            VStack(alignment: .leading) {
                                Text(milestone.name).font(.headline)
                                Text(money(milestone.cents)).foregroundStyle(QuestTheme.gold)
                            }
                            Spacer()
                            Button("Award") { pendingMilestone = milestone }.disabled(!eligible)
                        }
                    }
                }
                Text("REWARD FULFILLMENT").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                ForEach((api.state.claims ?? []).filter { $0.fulfilled == 0 }) { claim in
                    QuestPanel {
                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text(claim.reward_id == "birthday-wish-2026" ? "Birthday wish voucher" : claim.reward_id)
                                Spacer()
                                Button("Mark delivered") { pendingClaim = claim }
                            }
                            if claim.reward_id == "birthday-wish-2026" {
                                Text(claim.birthday_wish?.isEmpty == false ? "Wish: \(claim.birthday_wish!)" : "Waiting for Tay to choose her wish")
                                    .font(.caption).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                PlayerStatusPanel()
                RegisteredUsersPanel()
                QuestPanel {
                    Text("BIRTHDAY EVENT").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("Preview what the player sees on her birthday, without changing her record.").font(.footnote).foregroundStyle(.secondary)
                    ActionButton(title: "Preview birthday event", symbol: "eye") {
                        Task {
                            do {
                                let preview = try await api.adminBirthdayPreview()
                                success = preview.eligible == true ? "Birthday event is live for the player." : "Birthday event is not currently eligible."
                            } catch let failure { error = failure.localizedDescription }
                        }
                    }
                }
            }.padding(18)
        }.questCanvas()
            .quickLookPreview($previewURL)
            .onChange(of: previewURL) { oldValue, newValue in if newValue == nil { removeEvidenceCopy(oldValue) } }
            .onAppear { purgeStaleEvidenceCopies() }
            .confirmationDialog(
                "Have you inspected the original school record and confirmed completion?",
                isPresented: Binding(get: { pendingReview != nil }, set: { if !$0 { pendingReview = nil } })
            ) {
                Button("Approve reviewed evidence") {
                    guard let record = pendingReview else { return }; pendingReview = nil
                    Task {
                        do { try await api.submit("evidence/review", ["id": record.id, "decision": "accept"]) }
                        catch let failure { error = failure.localizedDescription }
                    }
                }
            }
            .confirmationDialog(
                "Award milestone from funded reserve?",
                isPresented: Binding(get: { pendingMilestone != nil }, set: { if !$0 { pendingMilestone = nil } })
            ) {
                Button("Award") {
                    guard let milestone = pendingMilestone else { return }
                    pendingMilestone = nil
                    Task {
                        do { try await api.submit("milestone", ["id": milestone.id]) } catch let failure { error = failure.localizedDescription }
                    }
                }
            }
            .confirmationDialog(
                "Confirm reward has been delivered?",
                isPresented: Binding(get: { pendingClaim != nil }, set: { if !$0 { pendingClaim = nil } })
            ) {
                Button("Mark delivered") {
                    guard let claim = pendingClaim else { return }
                    pendingClaim = nil
                    Task {
                        do { try await api.submit("fulfill", ["id": claim.id]) } catch let failure { error = failure.localizedDescription }
                    }
                }
            }
            .alert(
                "Error",
                isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })
            ) { Button("OK") { error = nil } } message: { Text(error ?? "") }
            .alert(
                "Update",
                isPresented: Binding(get: { success != nil }, set: { if !$0 { success = nil } })
            ) { Button("OK") { success = nil } } message: { Text(success ?? "") }
    }
    private func isEligible(_ milestone: Milestone, player: Player?) -> Bool {
        guard let player else { return false }
        if let courses = milestone.courses, player.verified.count < courses { return false }
        if let credits = milestone.credits, player.credits < credits { return false }
        return player.milestoneReserveCents >= milestone.cents
    }
    private func money(_ cents: Int) -> String {
        String(format: "$%.2f", Double(cents) / 100)
    }
}

struct PlayerStatusPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var status: AdminStatus?
    @State private var loaded = false
    var body: some View {
        QuestPanel {
            Text("PLAYER ACCOUNT STATUS").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
            if let status, let player = status.player {
                Text("\(player.name) (@\(player.username))").font(.headline)
                Text("""
                Registered \(String(player.registeredAt.prefix(10))) · \
                intro \(player.onboardingComplete == true ? "completed" : "not completed") · \
                \(player.activityCount ?? 0) activities · \(player.evidenceCount ?? 0) records
                """)
                    .font(.footnote).foregroundStyle(.secondary)
            } else if loaded {
                Text("No player account has been registered yet.").font(.footnote).foregroundStyle(.secondary)
            }
            if !loaded {
                Button("Check player status") {
                    Task {
                        status = try? await api.adminStatus()
                        loaded = true
                    }
                }.font(.footnote)
            }
        }
    }
}

struct RegisteredUsersPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var users: AdminUsers?
    @State private var loaded = false
    var body: some View {
        QuestPanel {
            Text("REGISTERED USERS").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
            if let users {
                Text("\(users.count) account\(users.count == 1 ? "" : "s") · \(users.activeSessions) active session\(users.activeSessions == 1 ? "" : "s")")
                    .font(.footnote).foregroundStyle(.secondary)
                ForEach(users.users) { user in
                    HStack {
                        Text(user.avatar ?? "")
                        VStack(alignment: .leading, spacing: 2) {
                            Text(user.username).font(.subheadline.bold())
                            Text("""
                            \(user.role == "master" ? "Game Master" : "Player")\
                            \(user.playerName.map { " · \($0)" } ?? "") · \(String(user.registeredAt.prefix(10)))
                            """)
                                .font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            } else if loaded {
                Text("Could not load users.").font(.footnote).foregroundStyle(.secondary)
            }
            Button(loaded ? "Refresh users" : "Load users") {
                Task {
                    users = try? await api.adminUsers()
                    loaded = true
                }
            }.font(.footnote)
        }
    }
}
