import SwiftUI

struct LaunchSplashView: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Image(systemName: "sparkles")
                .font(.system(size: 46, weight: .semibold))
                .foregroundStyle(QuestTheme.gold)
            PageHeader(eyebrow: "Opening the ledger", title: "DIPLOMA QUEST")
            Text("Ellie is checking your quest…").foregroundStyle(.secondary)
            ProgressView().tint(QuestTheme.gold)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .questCanvas()
    }
}

struct OfflineLaunchView: View {
    let retry: () async -> Void
    let forget: () -> Void
    @State private var retrying = false

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Image(systemName: "envelope.badge")
                .font(.system(size: 44, weight: .semibold))
                .foregroundStyle(QuestTheme.gold)
            PageHeader(eyebrow: "Offline", title: "THE LEDGER IS OUT OF REACH")
            QuestPanel {
                Text("Your quest is safe. Ellie could not reach the server, so nothing here was changed.")
                    .font(.callout)
                Text("Reconnect and try again, or use another account.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
            Button {
                Task {
                    retrying = true
                    await retry()
                    retrying = false
                }
            } label: {
                Text(retrying ? "Reaching the ledger…" : "Try again")
            }
            .buttonStyle(.borderedProminent)
            .tint(QuestTheme.violet)
            .disabled(retrying)
            Button("Use another account") { forget() }
                .font(.footnote)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .questCanvas()
    }
}

struct OfflineBanner: View {
    let retry: () async -> Void
    @State private var retrying = false

    var body: some View {
        HStack(spacing: 10) {
            Text("OFFLINE").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            Text("Showing the last answer Ellie has.").font(.caption).foregroundStyle(.secondary)
            Spacer()
            Button(retrying ? "…" : "Retry") {
                Task {
                    retrying = true
                    await retry()
                    retrying = false
                }
            }
            .font(.caption)
            .disabled(retrying)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(QuestTheme.glass)
        .overlay(alignment: .bottom) {
            Rectangle().fill(QuestTheme.line).frame(height: 1)
        }
    }
}
