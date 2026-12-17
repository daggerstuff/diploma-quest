import SwiftUI
import UniformTypeIdentifiers

struct RootView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.scenePhase) private var scenePhase
    @State private var selected = 0
    @State private var showBirthday = false
    @State private var birthdayDismissed = false

    private var needsOnboarding: Bool {
        api.state.authenticated == true && api.state.user?.role == "player" && api.state.onboardingComplete == false
    }

    private var screen: LaunchScreen {
        LaunchRouter.screen(
            authenticated: api.state.authenticated,
            phase: api.launchPhase,
            lastAuthenticated: api.lastAuthenticated
        )
    }

    var body: some View {
        Group {
            switch screen {
            case .splash:
                LaunchSplashView()
            case .offline:
                OfflineLaunchView(
                    retry: { await api.refresh() },
                    forget: { api.clearLastAuthentication() }
                )
            case .signedOut:
                SignInView()
            case .signedIn:
                if api.state.user == nil {
                    SignInView()
                } else if needsOnboarding {
                    OnboardingView()
                } else {
                    signedInTabs
                }
            }
        }
        .task { await api.refresh() }
        .onChange(of: scenePhase) { _, phase in
            // A resume refreshes the whole bootstrap (DIP-237), not only the birthday and
            // countdown: a session revoked on another device must not leave this UI up. The
            // birthday sheet is a once-only claim, and the countdown drifts while a phone sits
            // in a pocket, so both are re-read in the same pass.
            if phase == .active {
                Task {
                    await api.refresh()
                    await api.refreshBirthday()
                    await api.syncNotifications()
                }
            }
        }
        .alert("Connection issue", isPresented: Binding(get: { api.lastError != nil }, set: { if !$0 { api.lastError = nil } })) {
            Button("OK") { api.lastError = nil }
        } message: { Text(api.lastError ?? "") }
    }

    private var signedInTabs: some View {
        VStack(spacing: 0) {
            if api.launchPhase == .failed {
                OfflineBanner(retry: { await api.refresh() })
            }
            TabView(selection: $selected) {
                DashboardView(selectedTab: $selected).tabItem { Label("Home", systemImage: "house.fill") }.tag(0)
                WorldsView().tabItem { Label("Worlds", systemImage: "map.fill") }.tag(1)
                QuestsView().tabItem { Label("Quests", systemImage: "bolt.fill") }.tag(2)
                ArcadeView().tabItem { Label("Arcade", systemImage: "sparkles") }.tag(3)
                RewardsView().tabItem { Label("Rewards", systemImage: "gift.fill") }.tag(4)
            }
            .tint(QuestTheme.violet)
            .fullScreenCover(isPresented: $showBirthday, onDismiss: { birthdayDismissed = true }, content: { BirthdayView() })
            .onChange(of: api.state.birthday?.shouldShow) { _, shouldShow in
                if shouldShow == false { birthdayDismissed = false }
                if shouldShow == true && !birthdayDismissed { showBirthday = true }
            }
            .onAppear {
                if api.state.birthday?.shouldShow == true && !birthdayDismissed { showBirthday = true }
            }
        }
    }
}

struct DashboardView: View {
    @EnvironmentObject private var api: QuestAPI
    @Binding var selectedTab: Int
    @State private var update: IOSRelease?
    @State private var updateDismissed = false
    @State private var showBirthday = false
    // Records and Coursework moved off the tab bar (DIP-187): iOS 17 pushes a sixth tab into
    // "More", which buried the review queue. Both stay one tap from Home and reachable by a
    // note's own action (DIP-188).
    @State private var showRecords = false
    @State private var showCoursework = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    PageHeader(eyebrow: "Your adventure awaits", title: "Command Center")
                    LockCountdownCard()
                    if let update, !updateDismissed {
                        QuestPanel {
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text("UPDATE \(update.version ?? "") AVAILABLE").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                                    Text("A newer unsigned build is published. Open the iOS install guide to update through SideStore, AltStore or TrollStore.").font(.footnote).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Button("Dismiss") { updateDismissed = true }.font(.caption)
                            }
                            if let base = URL(string: api.serverURL) {
                                Link(destination: base.appendingPathComponent("ios")) {
                                    Label("Open iOS install guide", systemImage: "arrow.down.circle.fill")
                                        .font(.subheadline.bold())
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 11)
                                        .background(QuestTheme.violet, in: RoundedRectangle(cornerRadius: 12))
                                        .foregroundStyle(.white)
                                }
                            }
                        }
                    }
                    ElliesClueStrip()
                    if api.state.birthday?.eligible == true {
                        Button("Your birthday celebration") { showBirthday = true }
                            .font(.subheadline.bold())
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 11)
                            .background(QuestTheme.violet.opacity(0.25), in: RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(QuestTheme.violet.opacity(0.6)))
                    }
                    if let player = api.state.player {
                        QuestPanel {
                            HStack(spacing: 18) {
                                Text(player.avatar).font(.system(size: 60))
                                    .accessibilityLabel("Player avatar")
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(player.name).font(.title2.bold())
                                    Text("LEVEL \(player.level ?? (player.xp / 300 + 1)) · \(player.rank ?? "APPRENTICE SCHOLAR")").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                                    QuestProgress(value: Double(player.xp % 300), total: 300)
                                    Text("\(player.xp % 300) / 300 XP to next level").font(.caption).foregroundStyle(.secondary)
                                    if let nextRank = player.nextRank, let nextRankLevel = player.nextRankLevel {
                                        Text("Next rank: \(nextRank) at level \(nextRankLevel)").font(.caption).foregroundStyle(.secondary)
                                    } else {
                                        Text("Highest rank reached").font(.caption).foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                        HStack(spacing: 12) {
                            MetricView(caption: "Total XP", number: "\(player.xp)", icon: "star.fill")
                            MetricView(caption: "Coins", number: "\(player.coins)", icon: "circle.hexagongrid.fill")
                        }
                        HStack(spacing: 12) {
                            MetricView(caption: "Verified credits", number: String(format: "%.1f / 24", player.credits), icon: "graduationcap.fill")
                            MetricView(caption: "Courses cleared", number: "\(player.verified.count)", icon: "checkmark.seal.fill")
                        }
                        QuestPanel {
                            Text("THE DIPLOMA PATH").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            QuestProgress(value: min(24, player.credits), total: 24)
                            Text("Official credit progress requires reviewed USCI evidence. Study achievements are tracked separately.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    } else {
                        QuestPanel { Text("Player invitation not yet accepted.").foregroundStyle(.secondary) }
                    }
                    NavigationLink("Academic records", destination: RecordsView()).font(.footnote)
                    if api.state.user?.isMaster == true { NavigationLink("Open Game Master controls", destination: MasterView()).buttonStyle(.borderedProminent).tint(QuestTheme.violet) }
                    NavigationLink("Connection & account settings", destination: SettingsView()).font(.footnote)
                }.padding(18)
            }.questCanvas().navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        QuestNotesBell { action in openNote(action) }
                    }
                }
                .task { await checkForUpdate() }
                .fullScreenCover(isPresented: $showBirthday) { BirthdayView() }
                .navigationDestination(isPresented: $showRecords) { RecordsView() }
                .navigationDestination(isPresented: $showCoursework) { CourseworkView() }
        }
    }

    // A note's `action` is a screen name the server owns, so every client routes it the
    // same way instead of inventing its own mapping.
    private func openNote(_ action: String?) {
        switch action {
        case "quests": selectedTab = 2
        case "map": selectedTab = 1
        case "arcade": selectedTab = 3
        case "shop", "claims": selectedTab = 4
        case "import", "master", "records": showRecords = true
        case "coursework": showCoursework = true
        case "dashboard", "profile": selectedTab = 0
        default: break
        }
    }

    private func checkForUpdate() async {
        guard let release = try? await api.iosRelease(), release.available,
              let remote = release.build,
              let local = Int(Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "") else { return }
        if remote > local { update = release }
    }
}

struct ElliesClueStrip: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var index = 0
    private var hints: [String] { api.state.birthday?.hints ?? [] }
    var body: some View {
        if !hints.isEmpty {
            QuestPanel {
                Text("ELLIE'S CLUES").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                Text(hints[index % hints.count]).font(.subheadline)
                HStack {
                    Button("Another thought from Ellie") { index += 1 }.font(.caption)
                    Spacer()
                    Text("\(min(index + 1, hints.count)) / \(hints.count)").font(.caption).foregroundStyle(.secondary)
                }
            }
        }
    }
}

struct WorldsView: View {
    @EnvironmentObject private var api: QuestAPI
    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 16) {
                    PageHeader(eyebrow: "Seven worlds", title: "Chapter Map")
                    ForEach(World.all) { world in
                        let courses = (api.state.curriculum ?? []).filter { world.contains($0) }
                        NavigationLink {
                            WorldDetailView(world: world, courses: courses)
                        } label: {
                            QuestPanel {
                                HStack(spacing: 14) {
                                    Image(systemName: world.icon).font(.largeTitle).foregroundStyle(QuestTheme.violet).frame(width: 52)
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text(world.title).font(.headline).foregroundStyle(.white)
                                        Text("\(world.subtitle) · \(courses.count) chapters").font(.footnote).foregroundStyle(.secondary)
                                    }
                                    Spacer()
                                    Image(systemName: "chevron.right").foregroundStyle(.secondary)
                                }
                            }
                        }.buttonStyle(.plain)
                    }
                }.padding(18)
            }.questCanvas()
        }
    }
}

struct WorldDetailView: View {
    @EnvironmentObject private var api: QuestAPI
    let world: World
    let courses: [Course]
    @State private var showTreasure = false
    private var isWildcard: Bool { world.id == "wildcard" }
    private var canFindTreasure: Bool { isWildcard && api.state.user?.role == "player" }
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PageHeader(eyebrow: world.subtitle, title: world.title)
                    .contentShape(Rectangle())
                    .onLongPressGesture(minimumDuration: 0.6) { if canFindTreasure { showTreasure = true } }
                ForEach(courses) { course in
                    NavigationLink(destination: CourseDetailView(course: course)) {
                        QuestPanel {
                            HStack {
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(course.code).font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                                    Text(course.name).font(.headline).foregroundStyle(.white)
                                    Text("\(course.modules.count) companion modules · \(course.credits.formatted()) credits").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: (api.state.player?.verified.contains(course.id) == true) ? "checkmark.seal.fill" : "lock.shield")
                                    .foregroundStyle((api.state.player?.verified.contains(course.id) == true) ? QuestTheme.mint : .secondary)
                            }
                        }
                    }.buttonStyle(.plain)
                }
            }.padding(18)
        }.questCanvas()
            .sheet(isPresented: $showTreasure) { TreasureView() }
    }
}

struct CourseDetailView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var selectedModule: Int?
    @State private var studyModule: StudyLesson?
    @State private var resultText: String?
    @State private var errorText: String?
    let course: Course
    private var isPlayer: Bool { api.state.user?.role == "player" }
    private func completed(_ index: Int) -> Bool {
        api.state.activities?.contains(where: { $0.kind == "module" && $0.ref == "\(course.id)::\(index)" }) ?? false
    }
    private func mastery(_ index: Int) -> ModuleMasteryState? {
        api.state.modules?["\(course.id)::\(index)"]
    }
    private func reviewDue(_ index: Int) -> Bool {
        guard let state = mastery(index), state.state != "mastered", let days = state.daysSince else { return false }
        return days >= 7
    }
    private func moduleButtonTitle(_ index: Int) -> String {
        guard let state = mastery(index) else { return completed(index) ? "Already practiced" : "Mark independent practice done" }
        if state.state == "mastered" { return "★ Mastered" }
        if reviewDue(index) { return "Review (+15 XP)" }
        return "Practiced \(state.daysSince ?? 0) days ago"
    }
    private func moduleButtonDisabled(_ index: Int) -> Bool {
        guard let state = mastery(index) else { return completed(index) }
        return state.state == "mastered" || !reviewDue(index)
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                PageHeader(eyebrow: course.code, title: course.name)
                Text("Companion study modules, not official USCI lesson records.").font(.subheadline).foregroundStyle(.secondary)
                ForEach(Array(course.modules.enumerated()), id: \.offset) { index, module in
                    QuestPanel {
                        HStack {
                            Image(systemName: completed(index) ? "checkmark.circle.fill" : "circle.dotted")
                                .foregroundStyle(completed(index) ? QuestTheme.mint : QuestTheme.violet)
                            Text("\(index + 1). \(module.name)").font(.headline)
                            Spacer()
                        }
                        Text(module.learn).font(.subheadline).foregroundStyle(.secondary)
                        Text("MASTERY TARGET").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                        Text(module.mastery).font(.subheadline)
                        if isPlayer {
                            HStack(spacing: 10) {
                                ActionButton(title: moduleButtonTitle(index), symbol: mastery(index)?.state == "mastered" ? "star.fill" : "checkmark.circle", disabled: moduleButtonDisabled(index)) {
                                    selectedModule = index
                                }
                                Button {
                                    studyModule = StudyLesson(course: course.name, module: module.name, learn: module.learn, mastery: module.mastery)
                                } label: {
                                    Label("Ask Ellie", systemImage: "bubble.left.and.text.bubble.right.fill")
                                        .font(.subheadline.bold())
                                        .padding(.vertical, 13)
                                        .padding(.horizontal, 14)
                                        .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 13))
                                        .overlay(RoundedRectangle(cornerRadius: 13).stroke(QuestTheme.violet.opacity(0.5)))
                                }
                            }
                        }
                    }
                }
            }.padding(18)
        }.questCanvas()
            .confirmationDialog("Confirm independent practice completed", isPresented: Binding(get: { selectedModule != nil }, set: { if !$0 { selectedModule = nil } })) {
                Button("Record practice") {
                    guard let index = selectedModule else { return }
                    selectedModule = nil
                    Task {
                        do { let result = try await api.practice(course: course.id, module: index); resultText = "+\(result.xp) XP · +\(result.coins) coins" }
                        catch { errorText = error.localizedDescription }
                    }
                }
                Button("Cancel", role: .cancel) { selectedModule = nil }
            } message: { Text("This is a self-reported study activity. It does not mark an official USCI course completed.") }
            .alert("Practice recorded", isPresented: Binding(get: { resultText != nil }, set: { if !$0 { resultText = nil } })) { Button("Continue") { resultText = nil } } message: { Text(resultText ?? "") }
            .alert("Could not record practice", isPresented: Binding(get: { errorText != nil }, set: { if !$0 { errorText = nil } })) { Button("OK") { errorText = nil } } message: { Text(errorText ?? "") }
            .sheet(item: $studyModule) { lesson in
                StudySheet(lesson: lesson)
            }
    }
}

struct StudyLesson: Identifiable {
    let course: String
    let module: String
    let learn: String
    let mastery: String
    var id: String { "\(course)::\(module)" }
}

struct StudySheet: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    let lesson: StudyLesson
    @State private var question = ""
    @State private var answer = ""
    @State private var remaining: Int?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    PageHeader(eyebrow: lesson.course, title: lesson.module)
                    Text(lesson.learn).font(.subheadline).foregroundStyle(.secondary)
                    Text("MASTERY TARGET").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text(lesson.mastery).font(.subheadline)
                    QuestPanel {
                        Text("ASK ELLIE").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
                        TextField("What part should we untangle?", text: $question, axis: .vertical)
                            .lineLimit(3...6)
                            .padding(12)
                            .background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 10))
                        ActionButton(title: busy ? "Ellie is thinking…" : "Ask Ellie", symbol: "bubble.left.fill",
                                     disabled: busy || question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
                            Task { await ask() }
                        }
                        if let remaining { Text("\(remaining) questions left today").font(.caption).foregroundStyle(.secondary) }
                    }
                    if !answer.isEmpty {
                        QuestPanel {
                            Text("ELLIE SAYS").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            Text(answer).font(.subheadline)
                        }
                    }
                    if let error { Text(error).font(.caption).foregroundStyle(.red) }
                }.padding(18)
            }.questCanvas().navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
        }
    }

    private func ask() async {
        guard !busy else { return }
        busy = true; error = nil; answer = ""
        defer { busy = false }
        do {
            let reply = try await api.studyAsk(question: question.trimmingCharacters(in: .whitespacesAndNewlines),
                                               course: lesson.course, module: lesson.module,
                                               learn: lesson.learn, mastery: lesson.mastery)
            answer = reply.answer
            remaining = reply.remaining
        } catch let failure { error = failure.localizedDescription }
    }
}
