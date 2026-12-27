import SwiftUI

// The iOS half of Quest Notes. Presentation only: the server owns the copy and the
// read/dismiss/clear state, so a clear on the laptop is visible here on the next sync.

/// Tone is semantic on the server, so the colour is chosen here rather than sent as one.
func questNoteTone(_ tone: String) -> Color {
    switch tone {
    case "good": return QuestTheme.mint
    case "warn": return QuestTheme.gold
    case "celebrate": return QuestTheme.violet
    default: return Color(red: 0.45, green: 0.78, blue: 1)
    }
}

/// One mark per kind, mirroring the set the web and Android panels use.
func questNoteMark(_ kind: String) -> String {
    switch kind {
    case "week-funded": return "dollarsign.circle.fill"
    case "weekly-goal-partial": return "dollarsign.circle"
    case "evidence-accepted", "schedule-verified": return "checkmark.seal.fill"
    case "evidence-rejected", "schedule-flagged": return "exclamationmark.triangle.fill"
    case "reward-redeemed": return "gift.fill"
    case "reward-fulfilled", "milestone-reached": return "trophy.fill"
    case "birthday-claimed", "birthday-wish": return "heart.fill"
    default: return "sparkles"
    }
}

func questNoteBadge(_ unread: Int) -> String { unread > 9 ? "9+" : String(unread) }

func questNoteBellLabel(_ unread: Int) -> String {
    unread > 0 ? "Quest notes, \(unread) unread" : "Quest notes"
}

/// Relative age from the server's ISO timestamp. The device clock is only used for the
/// "ago" wording; the note itself and its ordering come from the server.
func questNoteAge(_ iso: String) -> String {
    let formatter = ISO8601DateFormatter()
    formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    let date = formatter.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
    guard let date else { return "" }
    let minutes = Int(Date().timeIntervalSince(date) / 60)
    if minutes < 1 { return "just now" }
    if minutes < 60 { return "\(minutes)m ago" }
    let hours = minutes / 60
    if hours < 24 { return "\(hours)h ago" }
    let days = hours / 24
    if days < 7 { return days == 1 ? "yesterday" : "\(days)d ago" }
    return DateFormatter.localizedString(from: date, dateStyle: .medium, timeStyle: .none)
}

struct QuestNotesBell: View {
    @EnvironmentObject private var api: QuestAPI
    let onOpen: (String?) -> Void
    @State private var open = false

    private var unread: Int { api.inbox?.unread ?? 0 }

    var body: some View {
        Button {
            open = true
        } label: {
            ZStack(alignment: .topTrailing) {
                Image(systemName: unread > 0 ? "bell.badge.fill" : "bell.fill")
                    .font(.body)
                    .foregroundStyle(QuestTheme.gold)
                    .frame(width: QuestContrast.minimumTarget, height: QuestContrast.minimumTarget)
                if unread > 0 {
                    Text(questNoteBadge(unread))
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(QuestTheme.background)
                        .padding(.horizontal, 3)
                        .padding(.vertical, 1)
                        .background(QuestTheme.gold, in: Capsule())
                        .offset(x: 6, y: -4)
                }
            }
        }
        .accessibilityLabel(questNoteBellLabel(unread))
        .accessibilityHint("Opens your quest notes")
        .sheet(isPresented: $open) {
            QuestNotesSheet(onOpen: onOpen)
        }
    }
}

struct QuestNotesSheet: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let onOpen: (String?) -> Void

    private var notes: [QuestNote] { api.inbox?.items ?? [] }

    var body: some View {
        NavigationStack {
            Group {
                if notes.isEmpty {
                    VStack(spacing: 10) {
                        Image(systemName: "bell.slash").font(.largeTitle).foregroundStyle(QuestTheme.mint)
                        Text("All quiet. Ellie is keeping watch.").foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    List {
                        ForEach(notes) { note in
                            row(note)
                                .listRowBackground(QuestTheme.card)
                                .listRowSeparator(.hidden)
                        }
                    }
                    .listStyle(.plain)
                    .scrollContentBackground(.hidden)
                }
            }
            .background(QuestTheme.background)
            .navigationTitle("Quest Notes")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Close") { dismiss() }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Clear all") {
                        Task { try? await api.clearNotifications() }
                    }
                    .disabled(notes.isEmpty)
                }
            }
        }
        .questCanvas()
        .task {
            await api.syncNotifications()
            let unread = (api.inbox?.items ?? []).filter { !$0.read }.map(\.id)
            if !unread.isEmpty { try? await api.readNotifications(unread) }
        }
    }

    @ViewBuilder
    private func row(_ note: QuestNote) -> some View {
        let tone = questNoteTone(note.tone)
        HStack(alignment: .top, spacing: 10) {
            Rectangle().fill(tone).frame(width: 4)
            Image(systemName: questNoteMark(note.kind))
                .foregroundStyle(tone)
                .frame(width: 22)
                .padding(.top, 2)
            VStack(alignment: .leading, spacing: 4) {
                Text(note.title)
                    .font(.caption.bold())
                    .foregroundStyle(QuestTheme.gold)
                Text(note.body)
                    .font(.footnote)
                    .foregroundStyle(.white.opacity(0.9))
                Text(questNoteAge(note.created) + (note.read ? "" : " · new"))
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 4)
            Button {
                Task { try? await api.dismissNotification(note.id) }
            } label: {
                Image(systemName: "xmark")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .frame(width: QuestContrast.minimumTarget, height: QuestContrast.minimumTarget)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Dismiss \(note.title)")
        }
        .padding(.vertical, 6)
        .contentShape(Rectangle())
        .onTapGesture { open(note) }
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button(role: .destructive) {
                Task { try? await api.dismissNotification(note.id) }
            } label: {
                Label("Dismiss", systemImage: "xmark")
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityHint("Opens the note")
        .accessibilityAction { open(note) }
        .accessibilityAction(named: "Dismiss") {
            Task { try? await api.dismissNotification(note.id) }
        }
    }

    private func open(_ note: QuestNote) {
        if !note.read { Task { try? await api.readNotifications([note.id]) } }
        onOpen(note.action)
        dismiss()
    }
}
