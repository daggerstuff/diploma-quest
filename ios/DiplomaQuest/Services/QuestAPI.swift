import Foundation
import Combine
import WidgetKit

@MainActor
final class QuestAPI: ObservableObject {
    @Published private(set) var state = AppState()
    // The inbox is mirrored here as well as inside `state`, so a read/dismiss reply can
    // repaint the panel without replacing the whole bootstrap payload.
    @Published private(set) var inbox: QuestInbox?
    @Published private(set) var busy = false
    @Published private(set) var launchPhase: LaunchPhase = .loading
    @Published var lastError: String?
    @Published var celebration: CelebrationBeat?
    @Published var serverURL: String {
        didSet {
            ServerOrigin.publish(serverURL)
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    init() {
        #if targetEnvironment(simulator)
        let simulator = true
        #else
        let simulator = false
        #endif
        serverURL = ServerOrigin.configuredURL(simulator: simulator)
    }

    private func endpoint(_ path: String) throws -> URL {
        #if targetEnvironment(simulator)
        let simulator = true
        #else
        let simulator = false
        #endif
        return try Self.apiURL(serverURL: serverURL, path: path, allowSimulatorHTTP: simulator)
    }

    nonisolated static func apiURL(serverURL: String, path: String, allowSimulatorHTTP: Bool = false) throws -> URL {
        try ServerOrigin.apiURL(serverURL: serverURL, path: path, allowSimulatorHTTP: allowSimulatorHTTP)
    }

    private let session: URLSession = {
        let config = URLSessionConfiguration.default
        config.httpShouldSetCookies = true
        config.httpCookieAcceptPolicy = .onlyFromMainDocumentDomain
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.urlCache = nil
        return URLSession(configuration: config)
    }()

    private func request<T: Decodable>(_ path: String, method: String = "GET", payload: [String: Any]? = nil) async throws -> T {
        var request = URLRequest(url: try endpoint(path))
        request.httpMethod = method
        request.timeoutInterval = 25
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let payload {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: payload, options: [.fragmentsAllowed])
        }
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse else { throw APIError(message: "No HTTP response") }
        guard (200..<300).contains(response.statusCode) else {
            throw APIError.from(status: response.statusCode, body: data)
        }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw APIError(message: "Could not decode API response: \(error.localizedDescription)") }
    }

    var lastAuthenticated: Bool { LastAuthFlag(defaults: .standard, origin: serverURL).isSet }

    private func rememberAuthenticated(_ value: Bool) {
        LastAuthFlag(defaults: .standard, origin: serverURL).set(value)
    }

    func clearLastAuthentication() { rememberAuthenticated(false) }

    func refresh() async {
        if state.authenticated == nil { launchPhase = .loading }
        do {
            let fresh: AppState = try await request("bootstrap")
            if let before = state.player, let after = fresh.player, before.id == after.id, fresh.user?.role == "player",
               let beat = CelebrationBeat.worldUnseal(previousCredits: before.credits, credits: after.credits) {
                celebration = beat
            }
            state = fresh
            inbox = state.notifications
            launchPhase = .ready
            rememberAuthenticated(state.authenticated == true)
        } catch {
            if let failure = error as? APIError, failure.status == 401 {
                state = AppState()
                celebration = nil
                inbox = nil
                rememberAuthenticated(false)
                launchPhase = .ready
            } else {
                lastError = error.localizedDescription
                launchPhase = .failed
            }
        }
        await refreshCountdown()
    }

    // Bootstrap already carries the inbox, so this only re-reads it when the app returns
    // to the foreground or the panel is opened. Nothing polls in the background.
    func syncNotifications() async {
        guard state.authenticated == true else { inbox = nil; return }
        if let seed = state.notifications { inbox = seed }
        if let fresh: QuestInbox = try? await request("notifications") {
            inbox = fresh
            state.notifications = fresh
        }
    }

    @discardableResult
    func readNotifications(_ ids: [String] = []) async throws -> QuestInbox {
        let payload: QuestInbox = try await request("notifications/read", method: "POST", payload: ["ids": ids])
        inbox = payload; state.notifications = payload
        return payload
    }

    @discardableResult
    func dismissNotification(_ id: String) async throws -> QuestInbox {
        let payload: QuestInbox = try await request("notifications/dismiss", method: "POST", payload: ["id": id])
        inbox = payload; state.notifications = payload
        return payload
    }

    @discardableResult
    func clearNotifications() async throws -> QuestInbox {
        let payload: QuestInbox = try await request("notifications/clear", method: "POST", payload: [:])
        inbox = payload; state.notifications = payload
        return payload
    }

    // Coursework drafts (DIP-53). The revision travels with every write, so a device that
    // was offline cannot overwrite work it never saw.
    func drafts() async throws -> DraftList { try await request("drafts") }

    func draft(_ id: String) async throws -> DraftDetail { try await request("drafts/\(id)") }

    func saveDraft(
        id: String?,
        revision: Int?,
        assignmentRef: String,
        title: String,
        body: String
    ) async throws -> DraftSaveResponse {
        var payload: [String: Any] = ["source": "usci", "assignment_ref": assignmentRef, "title": title, "body": body]
        if let id { payload["draft_id"] = id }
        if let revision { payload["revision"] = revision }
        return try await request("drafts", method: "POST", payload: payload)
    }

    func discardDraft(_ id: String, revision: Int) async throws {
        let _: AnyCodable = try await request("drafts/\(id)?revision=\(revision)", method: "DELETE")
    }

    func workspace(courseId: String? = nil) async throws -> WorkspaceResponse {
        let path = courseId.map { "workspace/\($0)" } ?? "workspace"
        return try await request(path)
    }

    @discardableResult
    func saveCheckpoint(scope: String, ref: String, position: String, baseRevision: Int? = nil) async throws -> [String: AnyCodable] {
        var payload: [String: Any] = ["source": "usci", "scope": scope, "ref": ref, "position": position]
        if let baseRevision { payload["base_revision"] = baseRevision }
        return try await request("checkpoints", method: "PUT", payload: payload)
    }

    // The countdown is public and server-owned; the lock screen Live Activity and the widget
    // extension mirror it, so the app keeps both in step whenever it hears from the server - and
    // when it cannot hear from the server, from the last answer that origin gave.
    func refreshCountdown() async {
        let origin = serverURL
        if let payload: CountdownPayload = try? await request("countdown") {
            CountdownCache.save(payload, for: origin)
            await applyCountdown(payload)
            return
        }
        // A midnight wake can land while the phone is offline, and that is the one moment the
        // stored `days` is wrong and nothing else would repair it: the app would otherwise keep
        // showing yesterday's count - in the Live Activity and in the widget - until the server
        // answered again. The last payload for this origin is replayed with the day count
        // recomputed for now, and the next midnight's wake is re-armed from it.
        guard var last = CountdownCache.load(for: origin) else { return }
        if let target = last.targetInstant {
            last.days = CountdownCalendar.daysUntil(target, from: .now, in: last.zone)
        }
        await applyCountdown(last)
    }

    /// Moves both mirrored surfaces and the app's own wake from one payload, whether the server
    /// just sent it or it came out of the cache.
    private func applyCountdown(_ payload: CountdownPayload) async {
        await CountdownLiveActivity.sync(payload)
        // The widget keeps its own timeline between reloads, so a refresh that only moved the
        // Live Activity left the home screen counting toward the previous target after a server
        // change until WidgetKit decided to reload on its own.
        WidgetCenter.shared.reloadAllTimelines()
        scheduleMidnightRefresh(after: payload)
    }

    private var midnightRefresh: Task<Void, Never>?

    /// The Live Activity holds `days` as stored state and ActivityKit cannot recompute it, so the
    /// number goes wrong at the next midnight in the countdown's own zone. While the app is open,
    /// re-arm a wake just after that midnight and fetch a fresh count; a suspended app cannot run
    /// a timer at all, which is what `staleDate` and the widget's midnight entries cover.
    private func scheduleMidnightRefresh(after payload: CountdownPayload) {
        midnightRefresh?.cancel()
        guard payload.targetInstant != nil else {
            midnightRefresh = nil
            return
        }
        let deadline = CountdownCalendar.nextMidnight(after: .now, in: payload.zone).addingTimeInterval(60)
        midnightRefresh = Task { [weak self] in
            let wait = max(0, deadline.timeIntervalSinceNow)
            try? await Task.sleep(for: .seconds(wait))
            guard !Task.isCancelled, let self else { return }
            await self.refreshCountdown()
        }
    }

    func refreshBirthday() async {
        guard state.authenticated == true, state.user?.role == "player" else { return }
        do { state.birthday = try await request("birthday") }
        catch { /* keep the last known hints on a transient failure */ }
    }

    func submit(_ path: String, _ payload: [String: Any] = [:]) async throws {
        busy = true
        defer { busy = false }
        let _: [String: AnyCodable] = try await request(path, method: "POST", payload: payload)
        await refresh()
    }

    // Two-step sign-in (DIP-175): a correct password with the factor on answers a challenge
    // token instead of a session, and the caller shows the code field until it is finished.
    @discardableResult
    func login(username: String, password: String) async throws -> String? {
        busy = true
        defer { busy = false }
        let answer: LoginAnswer = try await request("login", method: "POST", payload: ["username": username, "password": password])
        if answer.mfaRequired == true, let challenge = answer.challenge, !challenge.isEmpty { return challenge }
        await refresh()
        return nil
    }

    func submitMfa(challenge: String, code: String) async throws {
        busy = true
        defer { busy = false }
        let _: [String: AnyCodable] = try await request("login/mfa", method: "POST", payload: ["challenge": challenge, "code": code])
        await refresh()
    }

    func mfaEnroll(password: String) async throws -> MfaEnrollment {
        busy = true
        defer { busy = false }
        return try await request("mfa/enroll", method: "POST", payload: ["password": password])
    }

    // The recovery codes are one-time and unreadable afterwards, so they come back to the
    // caller before any refresh: a refresh that fails or an app that dies must not cost them.
    func mfaConfirm(code: String) async throws -> [String] {
        busy = true
        defer { busy = false }
        let answer: MfaConfirmation = try await request("mfa/confirm", method: "POST", payload: ["code": code])
        Task { await self.refresh() }
        return answer.recoveryCodes
    }

    func mfaDisable(password: String, code: String) async throws {
        try await submit("mfa/disable", ["password": password, "code": code])
    }
    func setup(username: String, password: String) async throws { try await submit("setup", ["username": username, "password": password]) }
    func register(username: String, password: String, name: String, invite: String, acceptPolicy: Bool) async throws {
        try await submit("register", ["username": username, "password": password, "name": name, "invite": invite, "acceptPolicy": acceptPolicy])
    }
    func logout() async throws {
        try await submit("logout")
        celebration = nil
        rememberAuthenticated(false)
        // Clear server cookies on device after revocation.
        if let host = URL(string: serverURL)?.host {
            HTTPCookieStorage.shared.cookies?.filter { $0.domain == host || $0.domain.hasSuffix("." + host) }.forEach(HTTPCookieStorage.shared.deleteCookie)
        }
    }

    // The export is a zip, not JSON, so it bypasses the decoder and keeps the bytes intact.
    func exportArchive() async throws -> Data {
        var request = URLRequest(url: try endpoint("export"))
        request.httpMethod = "GET"
        request.timeoutInterval = 120
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse else { throw APIError(message: "No HTTP response") }
        guard (200..<300).contains(response.statusCode) else {
            throw APIError.from(status: response.statusCode, body: data)
        }
        return data
    }

    // Deletion revokes the session server-side. The account state goes immediately, then the
    // unauthenticated bootstrap is read back: it still reports that the server is initialized,
    // and losing that would make the sign-in screen offer a first-time setup the server refuses.
    func deleteAccount(password: String) async throws {
        let _: AccountDeleted = try await request("account", method: "DELETE", payload: PrivacyActions.deletePayload(password: password))
        state = AppState()
        inbox = nil
        rememberAuthenticated(false)
        launchPhase = .ready
        await refresh()
    }

    func changePassword(current: String, next: String) async throws {
        try await submit("password", PrivacyActions.passwordPayload(current: current, next: next))
    }

    func acceptPolicy() async throws {
        let _: PolicyState = try await request("policy/accept", method: "POST", payload: [:]); await refresh()
    }

    func setConsent(key: String, granted: Bool) async throws {
        try await submit("consent", ["category": key, "granted": granted])
    }

    // Ellie's Slots: one machine, two ways to pay. Ticket spins ride the weekly allowance;
    // coin spins stake the arcade wallet. The server owns the reels, so the screen only sends
    // the mode and the bet, then re-reads bootstrap.
    @discardableResult
    func casinoSpin(mode: String, betPerLine: Int? = nil, lines: Int? = nil) async throws -> CasinoSpinResult {
        var payload: [String: Any] = ["mode": mode]
        if let betPerLine { payload["betPerLine"] = betPerLine }
        if let lines { payload["lines"] = lines }
        let result: CasinoSpinResult = try await request("casino/spin", method: "POST", payload: payload)
        await refresh()
        return result
    }

    func setNotificationPref(kind: String, enabled: Bool) async throws {
        let payload: QuestInbox = try await request("notifications/prefs", method: "POST", payload: ["kind": kind, "enabled": enabled])
        inbox = payload
        state.notifications = payload
    }

    func focus(preset: String = "classic") async throws -> ProgressResponse {
        let result: ProgressResponse = try await request("focus", method: "POST", payload: ["preset": preset]); await refresh(); return result
    }
    func focusStart(preset: String, courseId: String?) async throws -> FocusSessionReceipt {
        var payload: [String: Any] = ["preset": preset]
        if let courseId, !courseId.isEmpty { payload["course_id"] = courseId }
        return try await request("focus/start", method: "POST", payload: payload)
    }
    func focusCancel(sessionId: String) async throws {
        let _: FocusCancelAck = try await request("focus/cancel", method: "POST", payload: ["sessionId": sessionId])
    }

    func focusComplete(sessionId: String) async throws -> ProgressResponse {
        let result: ProgressResponse = try await request("focus/complete", method: "POST", payload: ["sessionId": sessionId]); await refresh(); return result
    }
    @discardableResult
    func dailyClaim() async throws -> ProgressResponse {
        let result: ProgressResponse = try await request("daily/claim", method: "POST", payload: [:]); await refresh(); return result
    }
    @discardableResult
    func trailClaim(world: Int, tile: Int) async throws -> TrailClaimReceipt {
        let result: TrailClaimReceipt = try await request("trail/claim", method: "POST", payload: ["world": world, "tile": tile]); await refresh(); return result
    }
    func practice(course: String, module: Int) async throws -> ProgressResponse {
        let result: ProgressResponse = try await request("practice", method: "POST", payload: ["course_id": course, "index": module]); await refresh(); return result
    }
    func weekly() async throws -> MysteryResponse {
        let result: MysteryResponse = try await request("weekly", method: "POST", payload: [:]); await refresh(); return result
    }
    func invite() async throws -> InviteResponse { try await request("invite", method: "POST", payload: [:]) }
    func completeOnboarding() async throws { try await submit("onboarding/complete") }
    func saveProfile(name: String, avatar: String) async throws { try await submit("profile", ["name": name, "avatar": avatar]) }
    func gearEquip(kind: String, item: String) async throws { try await submit("gear/equip", ["kind": kind, "item": item]) }
    func gearBuy(item: String) async throws { try await submit("gear/buy", ["item": item]) }
    func gearGrant(item: String) async throws { try await submit("gear/grant", ["item": item]) }
    func powerGrant(kind: String, hours: Int, note: String) async throws { try await submit("powers", ["kind": kind, "hours": hours, "note": note]) }
    func powerRevoke(id: String) async throws { try await submit("powers/revoke", ["id": id]) }

    func birthday() async throws -> BirthdayEvent { try await request("birthday") }
    @discardableResult
    func birthdayEvent(_ path: String, eventId: String) async throws -> BirthdayEvent {
        let result: BirthdayEvent = try await request(path, method: "POST", payload: ["eventId": eventId])
        await refresh(); return result
    }
    @discardableResult
    func claimBirthdayPresent() async throws -> BirthdayGift {
        let result: BirthdayGift = try await request("birthday/present", method: "POST", payload: [:])
        await refresh(); return result
    }
    func saveBirthdayWish(_ wish: String) async throws { try await submit("birthday/wish", ["wish": wish]) }
    func adminBirthdayPreview() async throws -> BirthdayEvent { try await request("admin/birthday-preview") }

    @discardableResult
    func battleStart(setId: String? = nil) async throws -> BattleStart {
        busy = true
        defer { busy = false }
        let payload: [String: Any] = setId.map { ["set_id": $0] } ?? [:]
        return try await request("battle/start", method: "POST", payload: payload)
    }
    @discardableResult
    func battleAnswer(setId: String, version: String, answers: [Int]) async throws -> BattleAnswerResult {
        busy = true
        defer { busy = false }
        let result: BattleAnswerResult = try await request("battle/answer", method: "POST", payload: ["set_id": setId, "version": version, "answers": answers])
        await refresh(); return result
    }
    @discardableResult
    func dailyBattleAnswer(version: String, answers: [Int]) async throws -> BattleAnswerResult {
        busy = true
        defer { busy = false }
        let result: BattleAnswerResult = try await request("daily-battle/answer", method: "POST", payload: ["version": version, "answers": answers])
        await refresh(); return result
    }
}

// Study, records and ops endpoints live in an extension so the client class stays under the
// SwiftLint type_body_length budget; same-file private members remain reachable.
extension QuestAPI {
    func newYearStatus() async throws -> NewYearStatus { try await request("newyear") }
    func refreshNewYear() async {
        if state.authenticated == true {
            if let status: NewYearStatus = try? await request("newyear") { state.newyear = status }
        } else if let boot: AppState = try? await request("bootstrap") {
            state.newyear = boot.newyear
        }
    }
    @discardableResult
    func claimNewYearPromise() async throws -> NewYearClaim {
        let result: NewYearClaim = try await request("newyear/promise", method: "POST", payload: [:])
        // Settle the card from the claim itself, so a failed bootstrap refresh cannot leave
        // the claim button showing for a promise that is already open.
        if let fresh = result.newyear { state.newyear = fresh }
        await refresh()
        return result
    }

    func studyAsk(question: String, course: String, module: String, learn: String, mastery: String) async throws -> StudyReply {
        try await request("study/ask", method: "POST", payload: ["question": question, "course": course, "module": module, "learn": learn, "mastery": mastery])
    }

    func studyChat(question: String, courseId: String, index: Int, course: String, module: String, learn: String, mastery: String, history: [StudyChatTurn]) async throws -> StudyReply {
        let payload: [String: Any] = [
            "question": question,
            "course_id": courseId,
            "index": index,
            "course": course,
            "module": module,
            "learn": learn,
            "mastery": mastery,
            "history": history.map { ["role": $0.role, "content": $0.content] },
        ]
        return try await request("study/chat", method: "POST", payload: payload)
    }

    func studyExplain(courseId: String, index: Int) async throws -> StudyReply {
        try await request("study/explain", method: "POST", payload: ["course_id": courseId, "index": index])
    }

    func studyQuiz(courseId: String, index: Int) async throws -> StudyQuiz {
        try await request("study/quiz", method: "POST", payload: ["course_id": courseId, "index": index])
    }

    func studyQuizScore(quizId: String, answers: [Int]) async throws -> StudyQuizResult {
        let result: StudyQuizResult = try await request("study/quiz/score", method: "POST", payload: ["quiz_id": quizId, "answers": answers])
        await refresh()
        return result
    }

    func saveStudyNote(mode: String, courseId: String, moduleName: String, prompt: String, response: String) async throws {
        try await submit("study/notes", [
            "mode": mode,
            "course_id": courseId,
            "module_name": moduleName,
            "prompt": prompt,
            "response": response,
        ])
    }

    func deleteStudyNote(id: String) async throws {
        try await submit("study/notes/delete", ["id": id])
    }

    func iosRelease() async throws -> IOSRelease { try await request("ios-release") }
    func adminStatus() async throws -> AdminStatus { try await request("admin/status") }
    func adminUsers() async throws -> AdminUsers { try await request("admin/users") }
    func opsMetrics() async throws -> OpsMetrics { try await request("ops/metrics") }
    func opsErrors() async throws -> OpsErrors { try await request("ops/errors") }
    func opsFunnel() async throws -> OpsFunnel { try await request("ops/funnel") }

    func previewCSV(_ csv: String) async throws -> CSVPreview { try await request("import/preview", method: "POST", payload: ["csv": csv]) }
    func stageCSV(_ csv: String) async throws { try await submit("import/stage", ["csv": csv]) }

    func previewSchedule(_ schedule: String, proof: Data?) async throws -> SchedulePreview {
        var payload: [String: Any] = ["schedule": schedule]
        if let proof { payload["file"] = proof.base64EncodedString() }
        return try await request("import/schedule/preview", method: "POST", payload: payload)
    }

    func saveSchedule(_ schedule: String, proof: Data?) async throws {
        var payload: [String: Any] = ["schedule": schedule]
        if let proof { payload["file"] = proof.base64EncodedString() }
        try await submit("import/schedule", payload)
    }
    func uploadEvidence(course: String, status: String, grade: String, bytes: Data) async throws -> EvidenceReceipt {
        guard bytes.count <= 5 * 1024 * 1024 else { throw APIError(message: "Evidence must not exceed 5 MB") }
        let result: EvidenceReceipt = try await request("evidence", method: "POST", payload: ["course_id": course, "status": status, "grade": grade, "source": "portal_screenshot", "file": bytes.base64EncodedString()])
        await refresh(); return result
    }
    func evidenceData(_ id: String) async throws -> Data {
        try await fileData("evidence/\(id)/file")
    }

    // The Game Master's inspection copy of a schedule snapshot's proof attachment; the route is
    // master-only and verifies the stored bytes against the snapshot hash before serving them.
    func scheduleProofData(_ id: String) async throws -> Data {
        try await fileData("import/schedule/\(id)/file")
    }

    private func fileData(_ path: String) async throws -> Data {
        let url = try endpoint(path)
        let (data, response) = try await session.data(from: url)
        guard let response = response as? HTTPURLResponse, response.statusCode == 200 else { throw APIError(message: "File unavailable") }
        return data
    }
}

// Arcade endpoints live in their own extension for the same type_body_length budget.
extension QuestAPI {
    // Arcade Evolution M1: the visit settles the House Gift and Coin Cache; offer claims
    // pay study-gated arcade coins (and at most one ticket grant). Both re-read bootstrap.
    @discardableResult
    func casinoVisit() async throws -> CasinoVisitReceipt {
        let result: CasinoVisitReceipt = try await request("casino/visit", method: "POST", payload: [:])
        await refresh(); return result
    }
    @discardableResult
    func casinoOfferClaim(kind: String) async throws -> CasinoOfferClaimReceipt {
        let result: CasinoOfferClaimReceipt = try await request("casino/offer/claim", method: "POST", payload: ["kind": kind])
        await refresh(); return result
    }
    // Arcade Evolution M2: the chest pick is cosmetic (the server decided the prizes at
    // spin settle); a Scholar's chest then answers one review question server-side.
    @discardableResult
    func casinoBonusPick(choice: Int) async throws -> CasinoBonusPickReceipt {
        let result: CasinoBonusPickReceipt = try await request("casino/bonus/pick", method: "POST", payload: ["choice": choice])
        await refresh(); return result
    }
    @discardableResult
    func casinoBonusAnswer(choice: Int) async throws -> CasinoBonusAnswerReceipt {
        let result: CasinoBonusAnswerReceipt = try await request("casino/bonus/answer", method: "POST", payload: ["choice": choice])
        await refresh(); return result
    }
    // Arcade Evolution M3: the machine picker. The server refuses a locked or unknown
    // machine with 409/400 and spends nothing, so a failed switch never costs a spin.
    @discardableResult
    func casinoSelectMachine(_ machine: String) async throws -> CasinoMachineReceipt {
        let result: CasinoMachineReceipt = try await request("casino/machine", method: "POST", payload: ["machine": machine])
        await refresh(); return result
    }
    @discardableResult
    func casinoBuy(item: String) async throws -> BuyReceipt {
        let result: BuyReceipt = try await request("casino/buy", method: "POST", payload: ["item": item])
        await refresh(); return result
    }
    @discardableResult
    func bossStrike() async throws -> BossStrikeReceipt {
        let result: BossStrikeReceipt = try await request("boss/strike", method: "POST", payload: [:])
        await refresh(); return result
    }
}

// The sign-in and two-step answers (DIP-175): the login response either starts a session or
// carries a challenge, and confirming returns the recovery codes exactly once.
struct LoginAnswer: Decodable {
    let mfaRequired: Bool?
    let challenge: String?
}

struct MfaEnrollment: Decodable {
    let secret: String
    let otpauth: String
}

struct MfaConfirmation: Decodable {
    let recoveryCodes: [String]
}

// Responses containing only success flags, IDs, or arbitrary server metadata.
struct AnyCodable: Decodable {
    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { return }
        if (try? container.decode(String.self)) != nil { return }
        if (try? container.decode(Int.self)) != nil { return }
        if (try? container.decode(Double.self)) != nil { return }
        if (try? container.decode(Bool.self)) != nil { return }
        if (try? container.decode([String: AnyCodable].self)) != nil { return }
        if (try? container.decode([AnyCodable].self)) != nil { return }
        throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported JSON value")
    }
}
