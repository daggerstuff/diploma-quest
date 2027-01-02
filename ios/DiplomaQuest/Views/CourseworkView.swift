import SwiftUI

// Coursework drafts (DIP-53) on iOS. The draft is the player's own work-in-progress: it is
// never submitted anywhere, and the revision the server returns decides whether this device
// may write over what it last saw.

// A dirty editor outlives its view but not the process: if the app is killed between the
// last keystroke and the debounced save, the text would be gone. Every dirty snapshot is
// mirrored here so the next open can offer it back to the server under its original
// revision; the revision check still decides whether it may land.
private struct PendingDraft: Codable {
    var origin: String
    var assignmentRef: String
    var title: String
    var body: String
    var revision: Int
}

private enum PendingDraftStore {
    private static func key(draftId: String, origin: String) -> String {
        "dq.pendingDraft.\(draftId).\(origin)"
    }

    static func save(_ pending: PendingDraft, draftId: String) {
        guard let data = try? JSONEncoder().encode(pending) else { return }
        UserDefaults.standard.set(data, forKey: key(draftId: draftId, origin: pending.origin))
    }

    static func load(draftId: String, origin: String) -> PendingDraft? {
        guard let data = UserDefaults.standard.data(forKey: key(draftId: draftId, origin: origin)) else { return nil }
        return try? JSONDecoder().decode(PendingDraft.self, from: data)
    }

    static func clear(draftId: String, origin: String) {
        UserDefaults.standard.removeObject(forKey: key(draftId: draftId, origin: origin))
    }
}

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
                        Text(draft.title.isEmpty ? draft.assignmentRef : draft.title)
                            .font(.headline)
                        Text("\(draft.assignmentRef) · r\(draft.revision)")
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
                .scrollContentBackground(.hidden)
                .background(QuestTheme.background)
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
    @State private var inFlightSave: Task<Void, Never>?
    @State private var dirty = false
    @State private var confirmingDiscard = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
            Text(assignmentRef).font(.caption).foregroundStyle(.secondary)
            TextField("Title", text: $title)
                .textFieldStyle(.roundedBorder)
                .onChange(of: title) { _, _ in scheduleSave() }
            TextEditor(text: $text)
                .scrollContentBackground(.hidden)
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
                    .buttonStyle(QuestVioletButtonStyle())
                Button("Discard", role: .destructive) { confirmingDiscard = true }
                Spacer()
            }
            Text("Local draft only. USCI remains the authority for submissions and grades.")
                .font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(18)
        .questCanvas()
        .navigationTitle("Draft")
        .navigationBarTitleDisplayMode(.inline)
        .task { await open() }
        .onDisappear { dismissNow() }
        .confirmationDialog(
            "Discard “\(title.isEmpty ? assignmentRef : title)”?",
            isPresented: $confirmingDiscard,
            titleVisibility: .visible
        ) {
            Button("Discard", role: .destructive) { Task { await discard() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This deletes the draft and revision \(revision) from the server. It cannot be undone.")
        }
    }

    private func open() async {
        do {
            let draft = try await api.draft(draftId)
            assignmentRef = draft.assignmentRef
            title = draft.title
            text = draft.body
            revision = draft.revision
            dirty = false
            status = "Revision \(draft.revision)"
            // Work captured before a kill comes back under the revision it was written
            // against; if the server moved on, the save conflicts into the usual choice.
            if let pending = PendingDraftStore.load(draftId: draftId, origin: api.serverURL) {
                PendingDraftStore.clear(draftId: draftId, origin: api.serverURL)
                title = pending.title
                text = pending.body
                revision = pending.revision
                dirty = true
                status = "Recovered unsaved changes"
                await save()
            }
        } catch {
            status = "Not saved: \(error.localizedDescription)"
        }
    }

    // Typing alone persists: one and a bit seconds after the last keystroke.
    private func scheduleSave() {
        dirty = true
        status = "Unsaved changes…"
        persistPending()
        saveTask?.cancel()
        saveTask = Task {
            try? await Task.sleep(for: .seconds(1.2))
            guard !Task.isCancelled else { return }
            await save()
        }
    }

    // Mirrors the dirty snapshot so a process kill cannot take the text with it. Written
    // on the main actor only, from the same values the next save would send.
    private func persistPending() {
        PendingDraftStore.save(
            PendingDraft(origin: api.serverURL, assignmentRef: assignmentRef,
                         title: title, body: text, revision: revision),
            draftId: draftId
        )
    }

    private var currentContent: DraftSaveSnapshot {
        DraftSaveSnapshot(assignmentRef: assignmentRef, title: title, body: text)
    }

    private func save() async {
        guard dirty else { return }
        saveTask?.cancel()
        // A save already on the wire must finish first; awaiting it also guarantees this
        // save's snapshot is captured after the earlier response resolved.
        if let inFlightSave { await inFlightSave }
        guard dirty else { return }
        inFlightSave = Task { await performSave(snapshot: currentContent) }
    }

    // The request itself. `snapshot` was captured before it went out, so the response
    // decides the dirty flag by comparing it with what the editor holds now (DIP-234):
    // text typed while the request was in flight keeps the editor dirty and arms
    // another save instead of being marked clean.
    private func performSave(snapshot: DraftSaveSnapshot) async {
        defer { inFlightSave = nil }
        status = "Saving…"
        do {
            let response = try await api.saveDraft(
                id: draftId,
                revision: revision,
                assignmentRef: snapshot.assignmentRef,
                title: snapshot.title,
                body: snapshot.body
            )
            revision = response.draft.revision
            conflictRevision = nil
            PendingDraftStore.clear(draftId: draftId, origin: api.serverURL)
            if snapshot.dirty(after: .saved, editorNowHolds: currentContent) {
                dirty = true
                persistPending()
                scheduleSave()
                status = "Saved · revision \(revision) · unsaved changes"
            } else {
                dirty = false
                status = "Saved · revision \(revision)"
                onChanged()
            }
        } catch {
            dirty = snapshot.dirty(after: .failed, editorNowHolds: currentContent)
            if dirty { persistPending() }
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

    // Dismissing must not drop work (DIP-235): the debounce timer stops, but if the
    // editor is dirty and nothing is on the wire, the captured content is flushed on
    // the api object, which outlives this view. A save already in flight is left to
    // finish; its response re-checks the dirty rule and re-saves if newer text won the
    // race. All values are captured before anything is awaited.
    private func dismissNow() {
        saveTask?.cancel()
        if dirty { persistPending() }
        if case .flush(let snapshot) = DraftDismissPlan.plan(dirty: dirty, saveInFlight: inFlightSave != nil, content: currentContent) {
            inFlightSave = Task { await performSave(snapshot: snapshot) }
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
        // Let a save on the wire finish before the DELETE, or it would land after it and
        // the draft would come back. Only the confirmed action gets here.
        saveTask?.cancel()
        if let inFlightSave { await inFlightSave }
        do {
            try await api.discardDraft(draftId, revision: revision)
            saveTask?.cancel()
            PendingDraftStore.clear(draftId: draftId, origin: api.serverURL)
            dirty = false
            conflictRevision = nil
            onChanged()
            dismiss()
        } catch {
            status = "Not discarded: \(error.localizedDescription)"
        }
    }
}
