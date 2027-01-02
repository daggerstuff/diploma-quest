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
        .task {
            while !Task.isCancelled {
                do { try await Task.sleep(for: .seconds(60)) } catch { break }
                await api.refreshNewYear()
            }
        }
        .onChange(of: scenePhase) { _, phase in
            // A resume refreshes the whole bootstrap (DIP-237), not only the birthday and
            // countdown: a session revoked on another device must not leave this UI up. The
            // birthday sheet is a once-only claim, and the countdown drifts while a phone sits
            // in a pocket, so both are re-read in the same pass.
            if phase == .active {
                Task {
                    await api.refresh()
                    await api.refreshNewYear()
                    await api.refreshBirthday()
                    await api.syncNotifications()
                }
            }
        }
        .alert("Connection issue", isPresented: Binding(get: { api.lastError != nil }, set: { if !$0 { api.lastError = nil } })) {
            Button("OK") { api.lastError = nil }
        } message: { Text(api.lastError ?? "") }
        .sheet(item: $api.celebration) { beat in
            CelebrationView(beat: beat) { api.celebration = nil }
        }
        .environment(\.questNewYear, api.state.newyear?.active == true)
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
    private var newyear: Bool { api.state.newyear?.active == true }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    PageHeader(eyebrow: newyear ? "A fresh year, one small step" : "Your adventure awaits", title: "Command Center")
                    LockCountdownCard()
                    if newyear { NewYearPromiseCard() }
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
                                        .foregroundStyle(QuestTheme.ink)
                                        .frame(minHeight: QuestContrast.minimumTarget)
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
                                    .padding(6)
                                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(gearFrameColor(player.frame), lineWidth: 2))
                                    .accessibilityLabel("Player avatar")
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(player.name).font(.title2.bold())
                                    if let title = api.state.gear?.items?.first(where: { $0.id == player.title })?.label, !title.isEmpty {
                                        Text(title).font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                                    }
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
                    } else if api.state.initialized == true {
                        QuestPanel { Text("Player invitation not yet accepted.").foregroundStyle(.secondary) }
                    } else {
                        QuestPanel { HStack(spacing: 10) { ProgressView(); Text("Loading your ledger…").foregroundStyle(.secondary) } }
                    }
                    NavigationLink("Academic records", destination: RecordsView()).font(.footnote)
                    if api.state.user?.isMaster == true { NavigationLink("Open Game Master controls", destination: MasterView()).buttonStyle(QuestVioletButtonStyle()) }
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
    private var newyear: Bool { api.state.newyear?.active == true }
    private var hints: [String] {
        newyear ? (api.state.newyear?.hints ?? []) : (api.state.birthday?.hints ?? [])
    }
    var body: some View {
        if !hints.isEmpty {
            QuestPanel {
                Text(newyear ? "ELLIE'S NEW YEAR CLUES" : "ELLIE'S CLUES").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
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
                    if let plots = api.state.focusPlots?.plots, !plots.isEmpty {
                        QuestPanel {
                            Text("FOCUS GARDEN").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                            Text("\(api.state.focusPlots?.grown ?? 0) grown · \(api.state.focusPlots?.withered ?? 0) withered")
                                .font(.footnote).foregroundStyle(.secondary)
                            LazyVGrid(columns: Array(repeating: GridItem(.fixed(14), spacing: 4), count: 14), spacing: 4) {
                                ForEach(plots) { plot in
                                    RoundedRectangle(cornerRadius: 3)
                                        .fill(plot.kind == "grown" ? Color(red: 0.25, green: 0.68, blue: 0.35) : Color(red: 0.29, green: 0.26, blue: 0.35))
                                        .frame(width: 14, height: 14)
                                        .accessibilityLabel("\(plot.kind == "grown" ? "Grown" : "Withered") focus plot, \(plot.preset)")
                                }
                            }
                        }
                    }
                    ForEach(World.all) { world in
                        let courses = (api.state.curriculum ?? []).filter { world.contains($0) }
                        NavigationLink {
                            WorldDetailView(world: world, courses: courses)
                        } label: {
                            QuestPanel {
                                HStack(spacing: 14) {
                                    Image(systemName: world.icon).font(.largeTitle).foregroundStyle(QuestTheme.violet).frame(width: 44, height: 44)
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
    @State private var trailNote: String?
    @State private var trailFailed = false
    private var isWildcard: Bool { world.id == "wildcard" }
    private var canFindTreasure: Bool { isWildcard && api.state.user?.role == "player" }
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PageHeader(eyebrow: world.subtitle, title: world.title)
                    .contentShape(Rectangle())
                    .onLongPressGesture(minimumDuration: 0.6) { if canFindTreasure { showTreasure = true } }
                if let trail = api.state.trail, let index = World.all.firstIndex(where: { $0.id == world.id }), index < trail.worlds.count {
                    trailCard(trail, index)
                }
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

    @ViewBuilder
    private func trailCard(_ trail: TrailState, _ index: Int) -> some View {
        let w = trail.worlds[index]
        QuestPanel {
            Text("STUDY TRAIL").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            Text("\(w.position) of \(max(0, trail.length - 1)) tiles walked · \(w.steps) steps")
                .font(.footnote).foregroundStyle(.secondary)
            HStack(spacing: 4) {
                ForEach(w.tiles) { tile in
                    RoundedRectangle(cornerRadius: 4)
                        .fill(tile.claimed ? QuestTheme.mint : (tile.reached ? QuestTheme.gold : Color(red: 0.29, green: 0.26, blue: 0.35)))
                        .frame(height: 22)
                        .accessibilityLabel(tile.tile == 0 ? "Trail start" : "Trail tile \(tile.tile), \(tile.claimed ? "claimed" : tile.reached ? "reached, \(tile.tickets) tickets available" : "locked")")
                }
            }
            if let next = w.tiles.first(where: { $0.tile > 0 && $0.reached && !$0.claimed }) {
                Button("Claim tile \(next.tile) · +\(next.tickets) tickets") {
                    Task { await claimTrail(index, next.tile) }
                }.buttonStyle(.borderedProminent)
            } else if w.crestClaimed {
                Text("★ Crest earned").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
            } else {
                Text("Walk a tile with study to claim its tickets.").font(.caption).foregroundStyle(.secondary)
            }
            if let trailNote { Text(trailNote).font(.caption).foregroundStyle(trailFailed ? QuestTheme.danger : QuestTheme.mint) }
        }
    }

    private func claimTrail(_ worldIndex: Int, _ tile: Int) async {
        do {
            let r = try await api.trailClaim(world: worldIndex, tile: tile)
            trailFailed = false
            if r.crest {
                trailNote = nil
                api.celebration = .crest(worldName: World.all[worldIndex].title, tickets: r.tickets)
            } else {
                trailNote = "+\(r.tickets) tickets"
            }
        } catch {
            trailFailed = true
            trailNote = error.localizedDescription
        }
    }
}

struct CourseDetailView: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.openURL) private var openURL
    @State private var selectedModule: Int?
    @State private var studyModule: StudyLesson?
    @State private var resultText: String?
    @State private var errorText: String?
    @State private var workspace: WorkspaceResponse?
    @State private var workspaceLoading = false
    @State private var workspaceError: String?
    @State private var draftToEdit: String?
    @State private var checkpointNote: String?
    let course: Course
    private var isPlayer: Bool { api.state.user?.role == "player" }
    private var workspaceCourse: WorkspaceCourse? { workspace?.courses.first(where: { $0.id == course.id }) ?? workspace?.courses.first }
    private func workspaceModule(_ index: Int) -> WorkspaceModule? {
        workspaceCourse?.modules.first(where: { $0.index == index })
    }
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
                if isPlayer { schoolRecordPanel }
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
                                    studyModule = StudyLesson(courseId: course.id, index: index, course: course.name, module: module.name, learn: module.learn, mastery: module.mastery)
                                } label: {
                                    Label("Ask Ellie", systemImage: "bubble.left.and.text.bubble.right.fill")
                                        .font(.subheadline.bold())
                                        .padding(.vertical, 13)
                                        .padding(.horizontal, 14)
                                        .background(QuestTheme.card, in: RoundedRectangle(cornerRadius: 13))
                                        .overlay(RoundedRectangle(cornerRadius: 13).stroke(QuestTheme.violet.opacity(0.5)))
                                }
                            }
                            HStack(spacing: 10) {
                                Button {
                                    Task { await recordCheckpoint(index) }
                                } label: {
                                    Text(workspaceModule(index)?.checkpoint == nil ? "Open lesson" : "Resume lesson")
                                        .font(.footnote.bold())
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 8)
                                        .background(QuestTheme.card, in: Capsule())
                                        .overlay(Capsule().stroke(QuestTheme.line))
                                }
                                .buttonStyle(.plain)
                                Button {
                                    Task { await openLessonDraft(index, module: module) }
                                } label: {
                                    Text(workspaceModule(index)?.draft.map { "Draft r\($0.revision)" } ?? "Lesson draft")
                                        .font(.footnote.bold())
                                        .padding(.horizontal, 10)
                                        .padding(.vertical, 8)
                                        .background(QuestTheme.card, in: Capsule())
                                        .overlay(Capsule().stroke(QuestTheme.line))
                                }
                                .buttonStyle(.plain)
                                if workspace?.provider.portal != nil {
                                    Button {
                                        Task { await openPortalLesson(index) }
                                    } label: {
                                        Text("Opens USCI ↗")
                                            .font(.footnote.bold())
                                            .padding(.horizontal, 10)
                                            .padding(.vertical, 8)
                                            .background(QuestTheme.card, in: Capsule())
                                            .overlay(Capsule().stroke(QuestTheme.line))
                                    }
                                    .buttonStyle(.plain)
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
            .task { await loadWorkspace() }
            .sheet(isPresented: Binding(get: { draftToEdit != nil }, set: { if !$0 { draftToEdit = nil } }), onDismiss: {
                Task { await loadWorkspace() }
            }) {
                if let draftToEdit {
                    DraftEditorView(draftId: draftToEdit, onChanged: {})
                }
            }
            .alert("Lesson checkpoint", isPresented: Binding(get: { checkpointNote != nil }, set: { if !$0 { checkpointNote = nil } })) {
                Button("OK") { checkpointNote = nil }
            } message: { Text(checkpointNote ?? "") }
    }

    @ViewBuilder private var schoolRecordPanel: some View {
        QuestPanel {
            Text("SCHOOL RECORD · FROM USCI").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            if workspaceLoading {
                Text("Loading your school copy…").font(.footnote).foregroundStyle(.secondary)
            } else if let workspaceError {
                Text("Could not load the workspace: \(workspaceError)").font(.footnote).foregroundStyle(QuestTheme.gold)
            } else if let view = workspaceCourse {
                if let claimed = view.school.claimed {
                    schoolFigures(claimed)
                    Text("\(claimed.code) · \(claimed.title) · a copy you pasted, not a live connection.")
                        .font(.footnote).foregroundStyle(.secondary)
                } else {
                    Text("No schedule copy includes this course yet.").font(.footnote).foregroundStyle(.secondary)
                }
                if view.school.verified != nil {
                    Text("✓ Verified by your Game Master").font(.footnote).foregroundStyle(QuestTheme.mint)
                }
                if !view.reconciliation.items.isEmpty {
                    Text("NEEDS ATTENTION").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    ForEach(view.reconciliation.items) { item in
                        Text(item.text).font(.footnote)
                    }
                }
                if let portal = workspace?.provider.portal, let url = URL(string: portal), url.scheme == "https" {
                    Link("Open USCI portal ↗", destination: url).font(.footnote.bold())
                }
                Text(workspace?.provider.notice ?? "Diploma Quest has no USCI connection.")
                    .font(.caption).foregroundStyle(.secondary)
            } else {
                Text("Loading your school copy…").font(.footnote).foregroundStyle(.secondary)
            }
        }
    }

    private func schoolFigures(_ row: WorkspaceSchoolRow) -> some View {
        HStack(spacing: 10) {
            schoolFigure("Grade", row.grade.map { "\(Int($0))%" } ?? "—")
            schoolFigure("Submitted", "\(row.submitted) / \(row.total)")
            schoolFigure("Complete", row.percent.map { "\(Int($0))%" } ?? "—")
        }
    }

    private func schoolFigure(_ label: String, _ value: String) -> some View {
        VStack(spacing: 3) {
            Text(value).font(.subheadline.bold()).foregroundStyle(QuestTheme.gold)
            Text(label).font(.caption2).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding(8)
        .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
    }

    private func loadWorkspace() async {
        guard isPlayer else { return }
        workspaceLoading = true
        workspaceError = nil
        defer { workspaceLoading = false }
        do { workspace = try await api.workspace(courseId: course.id) }
        catch let failure { workspaceError = failure.localizedDescription }
    }

    private func recordCheckpoint(_ index: Int) async {
        let ref = "\(course.id)#\(index)"
        let revision = workspaceModule(index)?.checkpoint?.revision
        do {
            _ = try await api.saveCheckpoint(scope: "module", ref: ref, position: "opened", baseRevision: revision)
            checkpointNote = "Lesson checkpoint saved."
            await loadWorkspace()
        } catch let failure {
            // A revision conflict means another device moved the checkpoint; reload so the
            // screen shows the server's position before the player retries.
            await loadWorkspace()
            errorText = failure.localizedDescription
        }
    }

    // The portal link is the lesson handoff: mark the module opened first, matching the web
    // flow, then leave for USCI. A failed checkpoint never blocks the handoff itself.
    private func openPortalLesson(_ index: Int) async {
        let ref = "\(course.id)#\(index)"
        let revision = workspaceModule(index)?.checkpoint?.revision
        do {
            _ = try await api.saveCheckpoint(scope: "module", ref: ref, position: "opened", baseRevision: revision)
            await loadWorkspace()
        } catch let failure {
            errorText = failure.localizedDescription
        }
        if let portal = workspace?.provider.portal, let url = URL(string: portal), url.scheme == "https" {
            openURL(url)
        }
    }

    private func openLessonDraft(_ index: Int, module: CourseModule) async {
        let ref = "usci:\(course.id)/module-\(index + 1)"
        if let existing = workspaceModule(index)?.draft {
            draftToEdit = existing.id
            return
        }
        do {
            let response = try await api.saveDraft(id: nil, revision: nil, assignmentRef: ref,
                                                   title: "\(course.name) · \(module.name)", body: "")
            draftToEdit = response.draft.id
            await loadWorkspace()
        } catch let failure {
            // Older servers send no code; the copy match is the fallback.
            if let apiError = failure as? APIError,
               apiError.code == "consent_required"
                || (apiError.code == nil
                    && failure.localizedDescription.localizedCaseInsensitiveContains("consent")) {
                errorText = "Allow coursework drafts in Settings first."
            } else {
                errorText = failure.localizedDescription
            }
        }
    }
}

struct StudyLesson: Identifiable {
    let courseId: String
    let index: Int
    let course: String
    let module: String
    let learn: String
    let mastery: String
    var id: String { "\(courseId)::\(index)" }
}

struct StudySheet: View {
    @EnvironmentObject private var api: QuestAPI
    @Environment(\.dismiss) private var dismiss
    let lesson: StudyLesson
    @State private var mode = "chat"
    @State private var question = ""
    @State private var answer = ""
    @State private var answerPrompt: String?
    @State private var remaining: Int?
    @State private var history: [StudyChatTurn] = []
    @State private var quiz: StudyQuiz?
    @State private var answers: [Int?] = []
    @State private var quizResult: StudyQuizResult?
    @State private var busy = false
    @State private var error: String?
    @State private var noteStatus: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    PageHeader(eyebrow: lesson.course, title: lesson.module)
                    Text(lesson.learn).font(.subheadline).foregroundStyle(.secondary)
                    Text("MASTERY TARGET").font(.caption.bold()).foregroundStyle(QuestTheme.gold)
                    Text(lesson.mastery).font(.subheadline)
                    Picker("Study mode", selection: $mode) {
                        Text("Chat").tag("chat")
                        Text("Explain").tag("explain")
                        Text("Quiz").tag("quiz")
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: mode) { _, _ in clearOutput() }
                    switch mode {
                    case "explain":
                        ActionButton(title: busy ? "Ellie is thinking…" : "Get walkthrough", symbol: "text.book.closed", disabled: busy) {
                            Task { await explain() }
                        }
                    case "quiz":
                        quizPanel
                    default:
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
                        }
                    }
                    if busy { ProgressView().tint(QuestTheme.violet) }
                    if let remaining { Text("\(remaining) questions left today").font(.caption).foregroundStyle(.secondary) }
                    if mode != "quiz", !answer.isEmpty {
                        // The prompt saved with the note is the one that produced this answer,
                        // not whatever the field holds now.
                        answerPanel(prompt: answerPrompt ?? (mode == "chat" ? "Chat with Ellie" : "Explain \(lesson.module)"), response: answer)
                    }
                    if mode == "quiz", let quizResult { quizResultPanel(quizResult) }
                    if let error { Text(error).font(.caption).foregroundStyle(QuestTheme.danger) }
                    if let noteStatus { Text(noteStatus).font(.caption).foregroundStyle(QuestTheme.mint) }
                }.padding(18)
            }.questCanvas().navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("Done") { dismiss() } } }
        }
    }

    @ViewBuilder private var quizPanel: some View {
        if let quiz {
            ForEach(Array(quiz.questions.enumerated()), id: \.offset) { index, item in
                QuestPanel {
                    Text("\(index + 1). \(item.question)").font(.subheadline.bold())
                    ForEach(Array(item.options.enumerated()), id: \.offset) { optionIndex, option in
                        Button {
                            if quizResult == nil { answers[index] = optionIndex }
                        } label: {
                            HStack {
                                Text(option).font(.subheadline)
                                Spacer()
                                if answers.indices.contains(index), answers[index] == optionIndex {
                                    Image(systemName: "checkmark.circle.fill").foregroundStyle(QuestTheme.mint)
                                }
                            }
                            .padding(10)
                            .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
                        }
                        .buttonStyle(.plain)
                        .disabled(quizResult != nil || busy)
                    }
                }
            }
            ActionButton(title: quizResult == nil ? "Submit quiz" : "Quiz scored", symbol: "checkmark.seal",
                         disabled: quizResult != nil || busy || !answersReady) {
                Task { await scoreQuiz() }
            }
            if quizResult == nil {
                Button("New quiz") { Task { await generateQuiz() } }.font(.footnote)
            }
        } else {
            ActionButton(title: busy ? "Ellie is thinking…" : "Generate quiz", symbol: "questionmark.circle", disabled: busy) {
                Task { await generateQuiz() }
            }
        }
    }

    private var answersReady: Bool {
        guard let quiz else { return false }
        return answers.count == quiz.questions.count && answers.allSatisfy { $0 != nil }
    }

    private func answerPanel(prompt: String, response: String) -> some View {
        QuestPanel {
            Text("ELLIE SAYS").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
            Text(response).font(.subheadline)
            Text("Practice here reinforces your course. Official credit still needs reviewed school evidence.")
                .font(.footnote).foregroundStyle(.secondary)
            Button("Save note") {
                Task { await saveNote(mode: mode, prompt: prompt, response: response) }
            }
            .font(.footnote.bold())
            .disabled(busy)
        }
    }

    private func quizResultPanel(_ result: StudyQuizResult) -> some View {
        QuestPanel {
            Text("QUIZ RESULT").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.mint)
            Text("\(result.score)/\(result.total) • +\(result.xp) XP • +\(result.coins) coins")
                .font(.headline).foregroundStyle(QuestTheme.gold)
            ForEach(Array(result.results.enumerated()), id: \.offset) { index, item in
                Text("\(index + 1). \(item.correct ? "Correct" : "Missed") — \(item.explanation)")
                    .font(.footnote)
            }
            Text("Practice here reinforces your course. Official credit still needs reviewed school evidence.")
                .font(.footnote).foregroundStyle(.secondary)
            Button("Save note") {
                let lines = result.results.enumerated().map { index, item in
                    "\(index + 1). \(item.correct ? "Correct" : "Missed") — \(item.explanation)"
                }.joined(separator: "\n")
                let response = "\(result.score)/\(result.total) • +\(result.xp) XP • +\(result.coins) coins\n\(lines)"
                Task { await saveNote(mode: "quiz", prompt: "Quiz \(result.score)/\(result.total)", response: response) }
            }
            .font(.footnote.bold())
            .disabled(busy)
        }
    }

    private func clearOutput() {
        answer = ""
        answerPrompt = nil
        error = nil
        noteStatus = nil
        quiz = nil
        answers = []
        quizResult = nil
    }

    private func ask() async {
        guard !busy else { return }
        busy = true; error = nil; noteStatus = nil
        let asked = question.trimmingCharacters(in: .whitespacesAndNewlines)
        defer { busy = false }
        do {
            let reply = try await api.studyChat(question: asked, courseId: lesson.courseId, index: lesson.index,
                                                course: lesson.course, module: lesson.module,
                                                learn: lesson.learn, mastery: lesson.mastery, history: history)
            answer = reply.answer
            answerPrompt = asked
            remaining = reply.remaining
            history = Array((history + [
                StudyChatTurn(role: "user", content: asked),
                StudyChatTurn(role: "assistant", content: reply.answer),
            ]).suffix(8))
        } catch let failure { error = failure.localizedDescription }
    }

    private func explain() async {
        guard !busy else { return }
        busy = true; error = nil; noteStatus = nil; answer = ""
        defer { busy = false }
        do {
            let reply = try await api.studyExplain(courseId: lesson.courseId, index: lesson.index)
            answer = reply.answer
            answerPrompt = "Explain \(lesson.module)"
            remaining = reply.remaining
        } catch let failure { error = failure.localizedDescription }
    }

    private func generateQuiz() async {
        guard !busy else { return }
        busy = true; error = nil; noteStatus = nil; answer = ""; quizResult = nil
        defer { busy = false }
        do {
            let generated = try await api.studyQuiz(courseId: lesson.courseId, index: lesson.index)
            quiz = generated
            answers = Array(repeating: nil, count: generated.questions.count)
            remaining = generated.remaining ?? remaining
        } catch let failure { error = failure.localizedDescription }
    }

    private func scoreQuiz() async {
        guard !busy, let quiz, answersReady else { return }
        busy = true; error = nil; noteStatus = nil
        defer { busy = false }
        do {
            quizResult = try await api.studyQuizScore(quizId: quiz.quiz_id, answers: answers.map { $0 ?? -1 })
        } catch let failure { error = failure.localizedDescription }
    }

    private func saveNote(mode: String, prompt: String, response: String) async {
        busy = true; error = nil; noteStatus = nil
        defer { busy = false }
        do {
            try await api.saveStudyNote(mode: mode, courseId: lesson.courseId, moduleName: lesson.module,
                                        prompt: prompt, response: response)
            noteStatus = "Study note saved."
        } catch let failure { error = failure.localizedDescription }
    }
}
