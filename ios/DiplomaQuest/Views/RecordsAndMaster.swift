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
    @State private var schedule = ""
    @State private var schedulePreview: SchedulePreview?
    @State private var scheduleProof: Data?
    @State private var scheduleProofName = ""
    @State private var openScheduleProof = false
    @State private var inspectedSnapshotIDs: Set<String> = []
    @State private var pendingSnapshotReview: SchoolSnapshot?
    @State private var pendingSnapshotDecision = ""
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
                            Text("COURSE SCHEDULE COPY").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                            Text("Copy the Course Schedule table in USCI, including the column headings, and paste it here. This is a manual copy, not a live connection.")
                                .font(.footnote).foregroundStyle(.secondary)
                            TextEditor(text: $schedule)
                                .frame(minHeight: 120)
                                .padding(8)
                                .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                                .onChange(of: schedule) { _, _ in schedulePreview = nil }
                            HStack {
                                Button(scheduleProof == nil ? "Attach optional proof" : "Proof: \(scheduleProofName)") { openScheduleProof = true }
                                    .font(.footnote)
                                Spacer()
                            }
                            HStack {
                                ActionButton(title: "Preview schedule", symbol: "doc.text.magnifyingglass", disabled: api.busy || schedule.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                                    Task {
                                        do { schedulePreview = try await api.previewSchedule(schedule, proof: scheduleProof) }
                                        catch let failure { error = failure.localizedDescription }
                                    }
                                }
                                ActionButton(title: "Save schedule", symbol: "tray.and.arrow.down", disabled: api.busy || schedule.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                                    Task {
                                        do {
                                            try await api.saveSchedule(schedule, proof: scheduleProof)
                                            notice = "Schedule copy saved for review"
                                            schedulePreview = nil
                                        } catch let failure { error = failure.localizedDescription }
                                    }
                                }
                            }
                            if let schedulePreview {
                                Text("\(schedulePreview.count) course rows · \(schedulePreview.verification_status?.replacingOccurrences(of: "_", with: " ") ?? "unverified") · proof \(schedulePreview.proof_score ?? 0)/100")
                                    .font(.subheadline.bold()).foregroundStyle(QuestTheme.gold)
                                if let summary = schedulePreview.summary {
                                    Text("\(summary.earnedCredits ?? 0) of \(summary.totalCredits ?? 0) credits · \(summary.percentComplete ?? 0)% complete")
                                        .font(.footnote).foregroundStyle(.secondary)
                                }
                                ForEach(schedulePreview.integrity_checks?.failures ?? [], id: \.self) { item in
                                    Text(item).font(.footnote).foregroundStyle(QuestTheme.gold)
                                }
                                ForEach(schedulePreview.integrity_checks?.warnings ?? [], id: \.self) { item in
                                    Text(item).font(.footnote).foregroundStyle(.secondary)
                                }
                            }
                        }
                        if let snapshot = api.state.schoolSnapshot { snapshotStatusPanel(snapshot) }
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
                        Text("STUDY NOTES").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                        if let notes = api.state.studyNotes, !notes.isEmpty {
                            ForEach(notes) { note in
                                QuestPanel {
                                    HStack(alignment: .top) {
                                        VStack(alignment: .leading, spacing: 5) {
                                            Text("\(note.course_id) • \(note.module_name)").font(.headline)
                                            Text("\(note.mode.uppercased()) • \(note.prompt)").font(.caption).foregroundStyle(.secondary)
                                            Text(note.response).font(.footnote).foregroundStyle(.secondary).lineLimit(4)
                                        }
                                        Spacer()
                                        Button("Delete", role: .destructive) {
                                            Task {
                                                do { try await api.deleteStudyNote(id: note.id) }
                                                catch let failure { error = failure.localizedDescription }
                                            }
                                        }
                                        .font(.caption.bold())
                                    }
                                }
                            }
                        } else {
                            Text("Saved Ellie notes will appear here.").font(.footnote).foregroundStyle(.secondary)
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
                            if let notes = receipt.priorAudit?.notes, !notes.isEmpty {
                                notice = "Submitted \(receipt.course) for review. Your last upload for this course needed a second look: \(notes)"
                            } else {
                                notice = "Submitted \(receipt.course) for review"
                            }
                        } catch let failure { error = failure.localizedDescription }
                    }
                }
                .fileImporter(isPresented: $openScheduleProof, allowedContentTypes: [.pdf, .png, .jpeg]) { result in
                    Task {
                        do {
                            let url = try result.get()
                            guard url.startAccessingSecurityScopedResource() else { throw APIError(message: "Cannot read the selected proof") }
                            defer { url.stopAccessingSecurityScopedResource() }
                            let data = try Data(contentsOf: url)
                            guard data.count <= 5 * 1024 * 1024 else { throw APIError(message: "Proof must not exceed 5 MB") }
                            scheduleProof = data
                            scheduleProofName = url.lastPathComponent
                            schedulePreview = nil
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
                .confirmationDialog(
                    pendingSnapshotDecision == "verify" ? "Verify this schedule snapshot?" : "Flag this schedule snapshot?",
                    isPresented: Binding(get: { pendingSnapshotReview != nil }, set: { if !$0 { pendingSnapshotReview = nil } })
                ) {
                    Button(pendingSnapshotDecision == "verify" ? "Verify snapshot" : "Flag snapshot") {
                        guard let snapshot = pendingSnapshotReview else { return }
                        let decision = pendingSnapshotDecision
                        pendingSnapshotReview = nil
                        Task { await reviewSnapshot(snapshot, decision: decision) }
                    }
                    Button("Cancel", role: .cancel) { pendingSnapshotReview = nil }
                } message: {
                    Text("This updates the player's verified record and notifies them.")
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
    @ViewBuilder private func snapshotStatusPanel(_ snapshot: SchoolSnapshot) -> some View {
        QuestPanel {
            Text("SAVED SCHEDULE COPY").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            let status = snapshot.verification_status ?? "unverified_paste"
            Text("\(status.replacingOccurrences(of: "_", with: " ").capitalized) · proof \(snapshot.proof_score ?? 0)/100\(snapshot.saved.map { " · saved \($0.prefix(10))" } ?? "")")
                .font(.subheadline.bold())
            if let claimed = snapshot.summary {
                Text("Claimed: \(claimed.earnedCredits ?? 0) of \(claimed.totalCredits ?? 0) credits · \(claimed.completedCourses ?? 0) courses complete · GPA \(claimed.gpa.map { String($0) } ?? "—")")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            if let verified = api.state.verifiedSchoolSnapshot?.summary {
                Text("Verified: \(verified.earnedCredits ?? 0) credits · \(verified.completedCourses ?? 0) courses complete")
                    .font(.footnote).foregroundStyle(QuestTheme.mint)
            } else {
                Text("No verified copy yet.").font(.footnote).foregroundStyle(.secondary)
            }
            if let notes = snapshot.review_notes, !notes.isEmpty {
                Text("Review notes: \(notes)").font(.footnote).foregroundStyle(.secondary)
            }
            if api.state.user?.role == "master" {
                HStack {
                    if snapshot.evidence_ref != nil {
                        ActionButton(title: "Inspect proof", symbol: "doc.viewfinder", disabled: api.busy) {
                            Task { await inspectProof(snapshot) }
                        }
                    }
                    // A snapshot with attached proof must be inspected before it can be verified,
                    // the same gate evidence approval uses; the server cannot prove inspection.
                    let proofInspected = snapshot.evidence_ref == nil || inspectedSnapshotIDs.contains(snapshot.id)
                    ActionButton(title: "Verify snapshot", symbol: "checkmark.seal", disabled: api.busy || !proofInspected) {
                        pendingSnapshotReview = snapshot
                        pendingSnapshotDecision = "verify"
                    }
                    ActionButton(title: "Flag snapshot", symbol: "exclamationmark.triangle", disabled: api.busy) {
                        pendingSnapshotReview = snapshot
                        pendingSnapshotDecision = "flag"
                    }
                }
            }
        }
    }

    private func reviewSnapshot(_ snapshot: SchoolSnapshot, decision: String) async {
        do {
            try await api.submit("import/schedule/review", ["id": snapshot.id, "decision": decision])
            notice = decision == "verify" ? "Schedule snapshot verified" : "Schedule snapshot flagged"
        } catch let failure { error = failure.localizedDescription }
    }

    private func inspectProof(_ snapshot: SchoolSnapshot) async {
        do {
            let data = try await api.scheduleProofData(snapshot.id)
            let ext = (snapshot.evidence_ref as NSString?)?.pathExtension ?? "bin"
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("dq-schedule-\(snapshot.id).\(ext)")
            try data.write(to: url, options: .atomic)
            inspectedSnapshotIDs.insert(snapshot.id)
            previewURL = url
        } catch let failure { error = failure.localizedDescription }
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
    for url in items where url.lastPathComponent.hasPrefix("dq-evidence-") || url.lastPathComponent.hasPrefix("dq-review-") || url.lastPathComponent.hasPrefix("dq-schedule-") {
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
    @State private var powerKind = "focus-xp"
    @State private var powerHours = "24"
    @State private var powerNote = ""
    @State private var grantItem = ""
    @State private var bossName = ""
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
                QuestPanel {
                    Text("WORLD BOSS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("Fund this week's encounter. 30 HP, 40-coin bounty; each strike costs 1 ticket and deals 3–5 damage. Payouts come from the weekly arcade vault.")
                        .font(.footnote).foregroundStyle(.secondary)
                    if let boss = api.state.casino?.boss {
                        Text("\(boss.name) — \(boss.hp)/\(boss.maxHp) HP · \(boss.bounty)-coin bounty\(boss.slain ? " · slain" : "")")
                            .font(.subheadline.bold())
                    } else {
                        Text("No boss funded this week.").font(.footnote).foregroundStyle(.secondary)
                    }
                    HStack {
                        TextField("Name (optional)", text: $bossName)
                            .textFieldStyle(.roundedBorder)
                        ActionButton(title: "Fund boss", symbol: "flag.fill", disabled: api.busy) {
                            Task {
                                do {
                                    try await api.submit("boss/fund", ["name": bossName])
                                    success = "World boss funded — the player has been notified"
                                } catch let failure { error = failure.localizedDescription }
                            }
                        }
                    }
                }
                QuestPanel {
                    Text("CHEER THE PLAYER").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("One tap and Ellie sends the player a prewritten cheer. The server picks the line — no free text.")
                        .font(.footnote).foregroundStyle(.secondary)
                    ActionButton(title: "Send a cheer", symbol: "heart.fill", disabled: api.state.player == nil || api.busy) {
                        Task { do { try await api.submit("cheer"); success = "Cheer sent" } catch let failure { error = failure.localizedDescription } }
                    }
                }
                QuestPanel {
                    Text("POWERS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("Timed perks for the player. Every effect is enforced by the server until the power expires.")
                        .font(.footnote).foregroundStyle(.secondary)
                    let powerCatalog = api.state.powers?.catalog ?? []
                    let powerMaxHours = powerCatalog.first(where: { $0.kind == powerKind })?.maxHours ?? 168
                    let powerHoursValue = Int(powerHours) ?? 0
                    Picker("Power", selection: $powerKind) {
                        ForEach(powerCatalog, id: \.kind) { entry in
                            Text(entry.label).tag(entry.kind)
                        }
                    }.font(.footnote)
                    HStack {
                        TextField("Hours (1-\(powerMaxHours))", text: $powerHours)
                            .keyboardType(.numberPad)
                            .textFieldStyle(.roundedBorder)
                            .frame(width: 110)
                        TextField("Note (optional)", text: $powerNote)
                            .textFieldStyle(.roundedBorder)
                    }
                    ActionButton(title: "Grant power", symbol: "bolt.fill", disabled: api.busy || powerHoursValue < 1 || powerHoursValue > powerMaxHours) {
                        Task {
                            do {
                                try await api.powerGrant(kind: powerKind, hours: powerHoursValue, note: powerNote)
                                powerNote = ""
                            } catch let failure { error = failure.localizedDescription }
                        }
                    }
                    ForEach(api.state.powers?.active ?? []) { power in
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(power.label) — until \(powerExpiryLabel(power.expiresAt))").font(.footnote.bold())
                                if let note = power.note, !note.isEmpty {
                                    Text(note).font(.caption2).foregroundStyle(.secondary)
                                }
                            }
                            Spacer()
                            Button("Revoke") {
                                Task {
                                    do { try await api.powerRevoke(id: power.id) }
                                    catch let failure { error = failure.localizedDescription }
                                }
                            }
                            .font(.footnote.bold())
                            .disabled(api.busy)
                        }
                    }
                }
                QuestPanel {
                    Text("GEAR GRANTS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("Unlock a title or portrait frame for the player outside the milestone rules.")
                        .font(.footnote).foregroundStyle(.secondary)
                    let gearItems = api.state.gear?.items ?? []
                    Picker("Gear", selection: $grantItem) {
                        Text("Choose gear").tag("")
                        ForEach(gearItems) { item in
                            Text("\(item.label) (\(item.kind))").tag(item.id)
                        }
                    }.font(.footnote)
                    ActionButton(title: "Grant gear", symbol: "sparkles", disabled: api.busy || grantItem.isEmpty) {
                        Task {
                            do {
                                try await api.gearGrant(item: grantItem)
                                success = "Item granted — the player can equip it now"
                            } catch let failure { error = failure.localizedDescription }
                        }
                    }
                }
                EllieEventsPanel()
                DailyBattleBoardPanel()
                if let proof = api.state.proof {
                    QuestPanel {
                        Text("PROOF PORTFOLIO").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                        if (proof.courses ?? []).isEmpty {
                            Text("No evidence-verified courses yet. Accepted evidence appears here traced to its stored artifact and audit.")
                                .font(.footnote).foregroundStyle(.secondary)
                        } else {
                            Text("\(proof.courses?.count ?? 0) verified courses · \(proof.totalXp ?? 0) XP traced to stored artifacts.")
                                .font(.footnote).foregroundStyle(.secondary)
                            ForEach(proof.courses ?? []) { course in
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("\(course.name ?? course.courseId) · \(course.xp ?? 0) XP").font(.subheadline).fontWeight(.semibold)
                                    Text([
                                        course.grade.map { "grade \($0)" },
                                        course.verdict,
                                        (course.flags?.isEmpty == false ? course.flags!.joined(separator: ", ") : nil)
                                    ].compactMap { $0 }.joined(separator: " · "))
                                        .font(.caption).foregroundStyle(.secondary)
                                    Text([
                                        course.state,
                                        course.filename,
                                        course.sha256.map { String($0.prefix(12)) + "…" },
                                        course.confidence.map { "confidence \($0)" }
                                    ].compactMap { $0 }.joined(separator: " · "))
                                        .font(.caption2).foregroundStyle(.secondary)
                                }
                            }
                        }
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
                OpsPanel()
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

// The same read-only operations view the web command center shows: request counters, latency
// percentiles, the recent error ring and the activation funnel. Counts only, master-only routes.
struct OpsPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var metrics: OpsMetrics?
    @State private var errors: [OpsErrorEntry]?
    @State private var funnel: OpsFunnel?
    @State private var loaded = false
    @State private var failed = false

    var body: some View {
        QuestPanel {
            Text("SYSTEM OPS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            if let metrics {
                if let requests = metrics.requests {
                    Text("\(requests.lifetimeTotal ?? 0) requests lifetime · \(requests.lastMinute ?? 0) last minute · \(requests.errorsLastMinute ?? 0) errors")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if let latency = metrics.latency {
                    Text("Latency p50 \(latency.p50 ?? 0)ms · p95 \(latency.p95 ?? 0)ms · p99 \(latency.p99 ?? 0)ms")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if let uptime = metrics.uptimeSec {
                    Text("Uptime \(uptime / 3600)h \((uptime % 3600) / 60)m").font(.caption).foregroundStyle(.secondary)
                }
            }
            if let funnel {
                ForEach(funnel.steps ?? [], id: \.key) { step in
                    HStack {
                        Text(step.label).font(.footnote)
                        Spacer()
                        Text("\(step.count)").font(.footnote.bold()).foregroundStyle(QuestTheme.gold)
                    }
                }
                if let active = funnel.weeklyActive {
                    Text("\(active) accounts active this week").font(.caption).foregroundStyle(.secondary)
                }
            }
            if let errors, !errors.isEmpty {
                Text("RECENT ERRORS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                ForEach(errors.prefix(5)) { entry in
                    Text("\(entry.status) \(entry.method) \(entry.path) — \(entry.message)")
                        .font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
            }
            if failed { Text("Could not load ops data.").font(.footnote).foregroundStyle(QuestTheme.gold) }
            Button(loaded ? "Refresh ops" : "Load ops") {
                Task {
                    do {
                        async let m = api.opsMetrics()
                        async let e = api.opsErrors()
                        async let f = api.opsFunnel()
                        metrics = try await m
                        errors = try await e.errors
                        funnel = try await f
                        failed = false
                    } catch { failed = true }
                    loaded = true
                }
            }.font(.footnote)
        }
    }
}


// Session novelty (DIP-316): the event form and the battle board live in their own
// types so MasterView stays under the SwiftLint body-length ceiling.
private struct EllieEventsPanel: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var eventName = ""
    @State private var eventStartHours = "0"
    @State private var eventDurationHours = "48"
    @State private var eventMult = "1"
    @State private var eventBonus = "0"
    @State private var eventCosmetic = ""
    @State private var eventVaultMult = "1"
    @State private var eventJackpotFloor = "0"
    @State private var eventSpotlight = ""
    @State private var eventSpotlightXp = "0"
    @State private var eventCacheMult = "1"
    @State private var error: String?
    @State private var success: String?
    var body: some View {
        QuestPanel {
            Text("ELLIE EVENTS").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            Text("Server-owned windows every client renders: casino and vault multipliers, a jackpot floor, a machine spotlight, the coin cache and one cosmetic unlock.")
                .font(.footnote).foregroundStyle(.secondary)
            if let event = api.state.event {
                Text("Active: \(event.name) — ends \(powerExpiryLabel(event.endsAt))").font(.subheadline.bold())
                Text(event.effectText)
                    .font(.caption).foregroundStyle(.secondary)
                ActionButton(title: "End event now", symbol: "stop.fill", disabled: api.busy) {
                    Task {
                        do { try await api.submit("events/end", ["id": event.id]); success = "Event ended" }
                        catch let failure { error = failure.localizedDescription }
                    }
                }
            } else {
                Text("No event is running.").font(.footnote).foregroundStyle(.secondary)
            }
            ForEach(api.state.upcomingEvents ?? []) { scheduled in
                Text("Scheduled: \(scheduled.name) — \(powerExpiryLabel(scheduled.startsAt ?? scheduled.endsAt)) → \(powerExpiryLabel(scheduled.endsAt))")
                    .font(.caption).foregroundStyle(.secondary)
                Text(scheduled.effectText)
                    .font(.caption2).foregroundStyle(.secondary)
                ActionButton(title: "Cancel scheduled event", symbol: "xmark.circle", disabled: api.busy) {
                    Task {
                        do { try await api.submit("events/end", ["id": scheduled.id]); success = "Scheduled event cancelled" }
                        catch let failure { error = failure.localizedDescription }
                    }
                }
            }
            TextField("Event name", text: $eventName)
                .textFieldStyle(.roundedBorder)
            HStack {
                TextField("Starts in h", text: $eventStartHours)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
                TextField("Duration h", text: $eventDurationHours)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
            }
            HStack {
                TextField("Casino ×", text: $eventMult)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
                TextField("Quest +XP", text: $eventBonus)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
            }
            HStack {
                TextField("Vault ×", text: $eventVaultMult)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
                TextField("Jackpot floor", text: $eventJackpotFloor)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
            }
            let machines = api.state.casino?.machines ?? api.state.casinoMachines ?? []
            HStack {
                Picker("Spotlight", selection: $eventSpotlight) {
                    Text("None").tag("")
                    ForEach(machines) { machine in
                        Text(machine.name).tag(machine.id)
                    }
                }
                .font(.footnote)
                TextField("Spot +XP", text: $eventSpotlightXp)
                    .keyboardType(.numberPad)
                    .textFieldStyle(.roundedBorder)
            }
            TextField("Coin cache ×", text: $eventCacheMult)
                .keyboardType(.numberPad)
                .textFieldStyle(.roundedBorder)
            let gearItems = api.state.gear?.items ?? []
            Picker("Cosmetic", selection: $eventCosmetic) {
                Text("None").tag("")
                ForEach(gearItems) { item in
                    Text("\(item.kind): \(item.label)").tag(item.id)
                }
            }.font(.footnote)
            let startHours = Int(eventStartHours) ?? -1
            let durationHours = Int(eventDurationHours) ?? 0
            let mult = Int(eventMult) ?? 0
            let bonus = Int(eventBonus) ?? -1
            let vaultMult = Int(eventVaultMult) ?? 0
            let jackpotFloor = Int(eventJackpotFloor) ?? -1
            let spotlightXp = Int(eventSpotlightXp) ?? -1
            let cacheMult = Int(eventCacheMult) ?? 0
            let canOpen =
                !eventName.trimmingCharacters(in: .whitespaces).isEmpty && startHours >= 0 &&
                (1...336).contains(durationHours) && (1...5).contains(mult) && (0...100).contains(bonus) &&
                (1...3).contains(vaultMult) && (0...10000).contains(jackpotFloor) &&
                (0...100).contains(spotlightXp) && (spotlightXp == 0 || !eventSpotlight.isEmpty) &&
                (1...4).contains(cacheMult)
            ActionButton(
                title: "Open event",
                symbol: "calendar.badge.plus",
                disabled: api.busy || !canOpen
            ) {
                Task {
                    let start = Date().addingTimeInterval(Double(startHours) * 3600)
                    let end = start.addingTimeInterval(Double(durationHours) * 3600)
                    do {
                        try await api.submit("events", [
                            "name": eventName,
                            "starts_at": start.ISO8601Format(),
                            "ends_at": end.ISO8601Format(),
                            "casino_mult": mult,
                            "quest_bonus": bonus,
                            "cosmetic": eventCosmetic,
                            "vault_mult": vaultMult,
                            "jackpot_floor": jackpotFloor,
                            "spotlight_machine": eventSpotlight,
                            "spotlight_xp": spotlightXp,
                            "cache_mult": cacheMult
                        ])
                        success = "Event opened — clients pick it up on the next sync"
                    } catch let failure { error = failure.localizedDescription }
                }
            }
        }
        .alert("Error", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) { Button("OK") { error = nil } } message: { Text(error ?? "") }
        .alert("Update", isPresented: Binding(get: { success != nil }, set: { if !$0 { success = nil } })) { Button("OK") { success = nil } } message: { Text(success ?? "") }
    }
}

private struct DailyBattleBoardPanel: View {
    @EnvironmentObject private var api: QuestAPI
    var body: some View {
        QuestPanel {
            Text("DAILY BATTLE BOARD").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            let board = api.state.dailyBattleBoard ?? []
            if board.isEmpty {
                Text("No daily battles scored yet this week.").font(.footnote).foregroundStyle(.secondary)
            } else {
                ForEach(board) { row in
                    Text("\(row.day) · \(row.player) — \(row.score)/\(row.total) · +\(row.xp) XP")
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }
}
