import SwiftUI

// Coursework drafts (DIP-53) on iOS. The draft is the player's own work-in-progress: it is
// never submitted anywhere, and the revision the server returns decides whether this device
// may write over what it last saw.

struct CourseworkView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var drafts: [DraftSummary] = []
    @State private var loading = true
    @State private var error: String?
    @State private var creating = false
    @State private var newRef = ""
    @State private var newTitle = ""

    var body: some View {
        List {
            Section {
                Text("A draft is work-in-progress. Nothing here is submitted to USCI, and no grade or credit comes from it.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button("Start a new draft") { creating = true }
            }
            if let error {
                Text(error).font(.footnote).foregroundStyle(QuestTheme.gold)
            }
            if loading {
                Text("Loading your drafts…").foregroundStyle(.secondary)
            } else if drafts.isEmpty {
                Text("No drafts yet.").foregroundStyle(.secondary)
            }
            ForEach(drafts) { draft in
                NavigationLink {
                    DraftEditorView(draftId: draft.id, onChanged: { Task { await load() } })
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(draft.title.isEmpty ? draft.assignment_ref : draft.title)
                            .font(.headline)
                        Text("\(draft.assignment_ref) · r\(draft.revision)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Text(draft.excerpt.isEmpty ? "Empty draft" : draft.excerpt)
                            .font(.footnote)
                            .lineLimit(2)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .background(QuestTheme.background)
        .navigationTitle("Coursework")
        .navigationBarTitleDisplayMode(.inline)
        .task { await load() }
        .sheet(isPresented: $creating) {
            NavigationStack {
                Form {
                    TextField("Assignment reference", text: $newRef)
                    TextField("Title", text: $newTitle)
                }
                .navigationTitle("New draft")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { creating = false } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Start") { Task { await start() } }
                            .disabled(newRef.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
            }
            .questCanvas()
        }
    }

    private func load() async {
        do {
            drafts = try await api.drafts().drafts
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        loading = false
    }

    private func start() async {
        do {
            _ = try await api.saveDraft(
                id: nil,
                revision: nil,
                assignmentRef: newRef.trimmingCharacters(in: .whitespaces),
                title: newTitle.trimmingCharacters(in: .whitespaces),
                body: ""
            )
            creating = false
            newRef = ""
            newTitle = ""
            await load()
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct DraftEditorView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    let draftId: String
    var onChanged: () -> Void

    @State private var assignmentRef = ""
    @State private var title = ""
    @State private var text = ""
    @State private var revision = 1
    @State private var status = "Loading…"
    @State private var conflictRevision: Int?
    @State private var saveTask: Task<Void, Never>?
    @State private var dirty = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(assignmentRef).font(.caption).foregroundStyle(.secondary)
            TextField("Title", text: $title)
                .textFieldStyle(.roundedBorder)
                .onChange(of: title) { _, _ in scheduleSave() }
            TextEditor(text: $text)
                .frame(minHeight: 240)
                .padding(6)
                .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 12))
                .onChange(of: text) { _, _ in scheduleSave() }
            if let conflictRevision {
                QuestPanel {
                    Text("This draft changed on another device.").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text("The server holds revision \(conflictRevision). Loading it replaces what is here; keeping yours writes over it.")
                        .font(.footnote).foregroundStyle(.secondary)
                    HStack {
                        Button("Load r\(conflictRevision)") { Task { await takeTheirs() } }
                        Button("Keep mine") { Task { await keepMine() } }
                    }
                }
            }
            Text(status).font(.caption).foregroundStyle(status.hasPrefix("Not saved") ? QuestTheme.gold : .secondary)
            HStack {
                Button("Save now") { Task { await save() } }
                    .buttonStyle(.borderedProminent).tint(QuestTheme.violet)
                Button("Discard", role: .destructive) { Task { await discard() } }
                Spacer()
            }
            Text("Local draft only. USCI remains the authority for submissions and grades.")
                .font(.caption2).foregroundStyle(.secondary)
            Spacer()
        }
        .padding(18)
        .questCanvas()
        .navigationTitle("Draft")
        .navigationBarTitleDisplayMode(.inline)
        .task { await open() }
        .onDisappear { saveTask?.cancel() }
    }

    private func open() async {
        do {
            let draft = try await api.draft(draftId)
            assignmentRef = draft.assignment_ref
            title = draft.title
            text = draft.body
            revision = draft.revision
            dirty = false
            status = "Revision \(draft.revision)"
        } catch {
            status = "Not saved: \(error.localizedDescription)"
        }
    }

    // Typing alone persists: one and a bit seconds after the last keystroke.
    private func scheduleSave() {
        dirty = true
        status = "Unsaved changes…"
        saveTask?.cancel()
        saveTask = Task {
            try? await Task.sleep(for: .seconds(1.2))
            guard !Task.isCancelled else { return }
            await save()
        }
    }

    private func save() async {
        guard dirty else { return }
        saveTask?.cancel()
        status = "Saving…"
        do {
            let response = try await api.saveDraft(
                id: draftId,
                revision: revision,
                assignmentRef: assignmentRef,
                title: title,
                body: text
            )
            revision = response.draft.revision
            dirty = false
            conflictRevision = nil
            status = "Saved · revision \(revision)"
            onChanged()
        } catch {
            status = "Not saved"
            // A refused save means another device moved on; re-read it so the player sees the
            // revision they are being asked to accept instead of a bare error.
            if let fresh = try? await api.draft(draftId), fresh.revision != revision {
                conflictRevision = fresh.revision
            } else {
                status = "Not saved: \(error.localizedDescription) Your text is still here."
            }
        }
    }

    private func takeTheirs() async {
        conflictRevision = nil
        await open()
        status = "Loaded the newer revision."
    }

    private func keepMine() async {
        if let conflictRevision { revision = conflictRevision }
        self.conflictRevision = nil
        dirty = true
        await save()
    }

    private func discard() async {
        do {
            try await api.discardDraft(draftId, revision: revision)
            onChanged()
            dismiss()
        } catch {
            status = "Not discarded: \(error.localizedDescription)"
        }
    }
}
