import SwiftUI
import UniformTypeIdentifiers

struct RootView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var selected = 0
    @State private var eggTaps = 0
    @State private var lastEggTap = Date.distantPast
    @State private var showEgg = false

    var body: some View {
        Group {
            if api.state.authenticated == true, api.state.user != nil {
                TabView(selection: $selected) {
                    DashboardView(eggTap: {
                        if Date().timeIntervalSince(lastEggTap) > 2.2 { eggTaps = 0 }
                        lastEggTap = Date(); eggTaps += 1
                        if eggTaps >= 7 { eggTaps = 0; showEgg = true }
                    }).tabItem { Label("Home", systemImage: "house.fill") }.tag(0)
                    WorldsView().tabItem { Label("Worlds", systemImage: "map.fill") }.tag(1)
                    QuestsView().tabItem { Label("Quests", systemImage: "bolt.fill") }.tag(2)
                    RewardsView().tabItem { Label("Rewards", systemImage: "gift.fill") }.tag(3)
                    RecordsView().tabItem { Label("Records", systemImage: "checkmark.shield.fill") }.tag(4)
                }
                .tint(QuestTheme.violet)
                .sheet(isPresented: $showEgg) {
                    VStack(spacing: 24) {
                        Text("💜").font(.system(size: 80))
                        Text("CONCEALED_EGG_PHRASE").font(.largeTitle.bold()).multilineTextAlignment(.center)
                        Text("A secret treasure, just for you.").foregroundStyle(.secondary)
                        Button("Keep exploring") { showEgg = false }.buttonStyle(.borderedProminent).tint(QuestTheme.violet)
                    }.padding(32).frame(maxWidth: .infinity, maxHeight: .infinity).questCanvas()
                }
            } else { SignInView() }
        }
        .task { await api.refresh() }
        .alert("Connection issue", isPresented: Binding(get: { api.lastError != nil }, set: { if !$0 { api.lastError = nil } })) {
            Button("OK") { api.lastError = nil }
        } message: { Text(api.lastError ?? "") }
    }
}

struct DashboardView: View {
    @EnvironmentObject private var api: QuestAPI
    let eggTap: () -> Void
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    PageHeader(eyebrow: "Your adventure awaits", title: "Command Center")
                    if let p = api.state.player {
                        QuestPanel {
                            HStack(spacing: 18) {
                                Button(action: eggTap) { Text(p.avatar).font(.system(size: 60)) }
                                    .accessibilityLabel("Player avatar")
                                VStack(alignment: .leading, spacing: 8) {
                                    Text(p.name).font(.title2.bold())
                                    Text("LEVEL \(p.xp / 100 + 1) · EXPLORER").font(.caption.bold()).foregroundStyle(QuestTheme.mint)
                                    ProgressView(value: Double(p.xp % 100), total: 100).tint(QuestTheme.violet)
                                    Text("\(p.xp % 100) / 100 XP to next level").font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                        HStack(spacing: 12) {
                            MetricView(caption: "Total XP", number: "\(p.xp)", icon: "star.fill")
                            MetricView(caption: "Coins", number: "\(p.coins)", icon: "circle.hexagongrid.fill")
                        }
                        HStack(spacing: 12) {
                            MetricView(caption: "Verified credits", number: String(format: "%.1f / 24", p.credits), icon: "graduationcap.fill")
                            MetricView(caption: "Courses cleared", number: "\(p.verified.count)", icon: "checkmark.seal.fill")
                        }
                        QuestPanel {
                            Text("THE DIPLOMA PATH").font(.caption.bold()).tracking(1.5).foregroundStyle(QuestTheme.gold)
                            ProgressView(value: min(24, p.credits), total: 24).tint(QuestTheme.mint)
                            Text("Official credit progress requires reviewed USCI evidence. Study achievements are tracked separately.")
                                .font(.footnote).foregroundStyle(.secondary)
                        }
                    } else {
                        QuestPanel { Text("Player invitation not yet accepted.").foregroundStyle(.secondary) }
                    }
                    if api.state.user?.isMaster == true { NavigationLink("Open Game Master controls", destination: MasterView()).buttonStyle(.borderedProminent).tint(QuestTheme.violet) }
                    NavigationLink("Connection & account settings", destination: SettingsView()).font(.footnote)
                }.padding(18)
            }.questCanvas().navigationBarTitleDisplayMode(.inline)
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
    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PageHeader(eyebrow: world.subtitle, title: world.title)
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
    }
}

struct CourseDetailView: View {
    @EnvironmentObject private var api: QuestAPI
    @State private var selectedModule: Int?
    @State private var resultText: String?
    @State private var errorText: String?
    let course: Course
    private var isPlayer: Bool { api.state.user?.role == "player" }
    private func completed(_ index: Int) -> Bool {
        api.state.activities?.contains(where: { $0.kind == "module" && $0.ref == "\(course.id)::\(index)" }) ?? false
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
                            ActionButton(title: completed(index) ? "Already practiced" : "Mark independent practice done", symbol: "checkmark.circle", disabled: completed(index)) {
                                selectedModule = index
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
    }
}
