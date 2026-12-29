import Foundation

struct CourseModule: Codable, Hashable {
    let name: String
    let learn: String
    let mastery: String
}

struct Course: Codable, Identifiable, Hashable {
    let id: String
    let code: String
    let name: String
    let credits: Double
    let modules: [CourseModule]
}

// Two-step sign-in state as bootstrap reports it (DIP-175). The secret, the code hashes and
// the challenge token never ride bootstrap; this is only whether the factor is on.
struct MfaState: Codable {
    let enabled: Bool?
    let pending: Bool?
    let recoveryRemaining: Int?
}

struct UserIdentity: Codable {
    let role: String
    let username: String
    let mfa: MfaState?
    var isMaster: Bool { role == "master" }
}

struct Player: Codable {
    let id: String
    let name: String
    let avatar: String
    let xp: Int
    let coins: Int
    let studyCoins: Int?
    let arcadeCoins: Int?
    let fundedCents: Int
    let regularFunded: Bool
    let milestoneReserveCents: Int
    let mysteryReserveCents: Int
    let verified: [String]
    let credits: Double
    let level: Int?
    let rank: String?
    let nextRank: String?
    let nextRankLevel: Int?
    let title: String?
    let frame: String?
}

struct ModuleMasteryState: Codable, Equatable {
    let state: String
    let lastPracticed: String?
    let daysSince: Int?
}

struct ModuleSummary: Codable {
    let practiced: Int
    let reviewed: Int
    let mastered: Int
    let total: Int
}

struct ReviewItem: Codable, Identifiable {
    let course_id: String
    let index: Int
    let name: String
    let course_name: String
    let learn: String
    let mastery: String
    let last_practiced: String
    let days_since: Int
    var id: String { "\(course_id)::\(index)" }
}

struct QuestActivity: Codable, Identifiable {
    let kind: String
    let ref: String
    let xp: Int
    let coins: Int
    let week: String
    let created: String
    var id: String { "\(kind):\(ref)" }
}

struct Reward: Codable, Identifiable {
    let id: String
    let name: String
    let coins: Int
}

struct Milestone: Codable, Identifiable {
    let id: String
    let name: String
    let courses: Int?
    let credits: Double?
    let cents: Int
}

struct Evidence: Codable, Identifiable {
    let id: String
    let course_id: String
    let status: String
    let grade: String?
    let source: String
    let filename: String?
    let state: String
    let reviewer: String?
    let reviewed_at: String?
    let created: String
}

struct RewardClaim: Codable, Identifiable {
    let id: String
    let reward_id: String
    let coins: Int
    let amount_cents: Int
    let fulfilled: Int
    let created: String
    let birthday_wish: String?
}

struct LedgerEntry: Codable, Identifiable {
    let kind: String
    let coins: Int
    let amount_cents: Int
    let detail: String
    let created: String
    var id: String { "\(created):\(kind):\(detail)" }
}

struct AppState: Codable {
    var initialized: Bool?
    var authenticated: Bool?
    var user: UserIdentity?
    var player: Player?
    var curriculum: [Course]?
    var rewards: [Reward]?
    var milestones: [Milestone]?
    var activities: [QuestActivity]?
    var evidence: [Evidence]?
    var claims: [RewardClaim]?
    var ledger: [LedgerEntry]?
    var birthday: BirthdayEvent?
    var christmas: ChristmasStatus?
    var onboardingComplete: Bool?
    var casino: CasinoState?
    var dailyQuest: DailyQuest?
    var streak: Streak?
    var modules: [String: ModuleMasteryState]?
    var moduleSummary: ModuleSummary?
    var reviewQueue: [ReviewItem]?
    var notifications: QuestInbox?
    var policy: PolicyState?
    var consent: [ConsentCategory]?
    var studyNotes: [StudyNote]?
    var gear: GearState?
    var powers: PowersState?
    var reviewSets: [ReviewSet]?
    var focusPlots: FocusPlots?
    var proof: ProofPortfolio?
    var dailyBattle: DailyBattle?
    var event: GameEvent?
    var upcomingEvents: [GameEvent]?
    var dailyBattleBoard: [DailyBattleBoardRow]?
    var schoolSnapshot: SchoolSnapshot?
    var verifiedSchoolSnapshot: SchoolSnapshot?
    var trail: TrailState?
}

// The server owns the copy and the read/dismiss/clear state, so a note cleared on the
// phone is gone from the laptop on its next sync. This client only renders what it is
// handed and reports the player's taps back.
struct ChristmasReward: Codable, Equatable {
    let xp: Int?
    let coins: Int?
    let label: String?
}

struct ChristmasCracker: Codable, Equatable {
    let day: String?
    let available: Bool?
    let claimed: Bool?
    let reward: ChristmasReward?
    let opened: Int?
    let goal: Int?
    let bonusUnlocked: Bool?
}

struct ChristmasStatus: Codable, Equatable {
    let active: Bool?
    let season: String?
    let year: Int?
    let eventId: String?
    let timeZone: String?
    let day: String?
    let startDate: String?
    let endDate: String?
    let daysLeft: Int?
    let crackerGoal: Int?
    let greeting: String?
    let tagline: String?
    let ellieLine: String?
    let hints: [String]?
    let cracker: ChristmasCracker?
}

struct ChristmasMilestone: Codable, Equatable {
    let unlocked: [String]?
    let label: String?
}

struct ChristmasClaim: Codable, Equatable {
    let ok: Bool?
    let reward: ChristmasReward?
    let milestone: ChristmasMilestone?
    let christmas: ChristmasStatus?
}

struct QuestNote: Codable, Identifiable, Equatable {
    let id: String
    let kind: String
    let title: String
    let body: String
    let tone: String
    let action: String?
    let created: String
    let read: Bool
}

struct QuestInbox: Codable, Equatable {
    var items: [QuestNote]
    var unread: Int
    var clearedAt: String?
    var prefs: [String: Bool]?
}

// Coursework drafts (DIP-53). A draft is the player's own work-in-progress: it never
// implies a submission, a grade or USCI state. The revision is the server's, so a save
// that carries a stale one is refused instead of overwriting newer work.
struct DraftSummary: Codable, Identifiable, Equatable {
    let id: String
    let source: String?
    let assignmentRef: String
    let assignmentVersion: String?
    let title: String
    let revision: Int
    let updated: String
    let excerpt: String

    // The API speaks snake_case; Swift names stay camelCase.
    private enum CodingKeys: String, CodingKey {
        case id, source, title, revision, updated, excerpt
        case assignmentRef = "assignment_ref"
        case assignmentVersion = "assignment_version"
    }
}

struct DraftCheckpoint: Codable, Equatable {
    let source: String
    let scope: String
    let ref: String
    let position: String
    let updated: String
}

struct DraftList: Codable, Equatable {
    var drafts: [DraftSummary]
    var checkpoints: [DraftCheckpoint]?
}

struct DraftDetail: Codable, Equatable {
    let id: String
    let assignmentRef: String
    let title: String
    let revision: Int
    let body: String

    // The API speaks snake_case; Swift names stay camelCase.
    private enum CodingKeys: String, CodingKey {
        case id, title, revision, body
        case assignmentRef = "assignment_ref"
    }
}

// A save answers with the summary, not the full body: the editor already holds the text it
// just sent, and all it needs back is the revision the server assigned.
struct DraftSaveResponse: Codable, Equatable {
    let ok: Bool?
    let draft: DraftSummary
}

// The workspace joins the pasted school copy with local checkpoints and drafts. It is
// presentation state only: the school rows are claims, never a live USCI read.
struct WorkspaceProvider: Codable, Equatable {
    let name: String
    let portal: String
    let connected: Bool
    let notice: String
}

struct WorkspaceSchoolRow: Codable, Equatable {
    let code: String
    let title: String
    let grade: Double?
    let submitted: Int
    let total: Int
    let percent: Double?
    let started: String
    let canceled: String
    let deadline: String
    let completed: String
}

struct WorkspaceSchool: Codable, Equatable {
    let claimed: WorkspaceSchoolRow?
    let verified: WorkspaceSchoolRow?
    let saved: String?
    let verified_at: String?
}

struct WorkspaceAttentionItem: Codable, Equatable, Identifiable {
    let id: String
    let kind: String
    let severity: String
    let source: String
    let text: String
    let action: String?
}

struct WorkspaceReconciliation: Codable, Equatable {
    let status: String
    let items: [WorkspaceAttentionItem]
}

struct WorkspaceCheckpoint: Codable, Equatable {
    let position: String
    let updated: String
    let revision: Int?
}

struct WorkspaceDraftRef: Codable, Equatable {
    let id: String
    let revision: Int
    let updated: String
}

struct WorkspaceModule: Codable, Equatable {
    let index: Int
    let name: String
    let learn: String
    let mastery: String
    let practice: ModuleMasteryState?
    let checkpoint: WorkspaceCheckpoint?
    let draft: WorkspaceDraftRef?
}

struct WorkspaceLastVisited: Codable, Equatable {
    let index: Int
    let updated: String
}

struct WorkspaceCourse: Codable, Equatable, Identifiable {
    let id: String
    let code: String
    let name: String
    let credits: Double
    let school: WorkspaceSchool
    let reconciliation: WorkspaceReconciliation
    let modules: [WorkspaceModule]
    let lastVisited: WorkspaceLastVisited?
}

struct WorkspaceResponse: Codable, Equatable {
    let provider: WorkspaceProvider
    let checkedAt: String?
    let courses: [WorkspaceCourse]
    let attention: Int?
}

struct GearItem: Codable, Identifiable {
    let id: String
    let kind: String
    let label: String
    let desc: String
    let unlocked: Bool
    let price: Int?
}

struct GearLoadout: Codable {
    var title: String?
    var frame: String?
}

struct GearState: Codable {
    var items: [GearItem]?
    var loadout: GearLoadout?
}

struct ActivePower: Codable, Identifiable {
    let id: String
    let kind: String
    let label: String
    let detail: String
    let note: String?
    let expiresAt: String
    let created: String?
}

struct PowerCatalogEntry: Codable {
    let kind: String
    let label: String
    let detail: String
    let maxHours: Int
}

struct PowersState: Codable {
    var active: [ActivePower]?
    var catalog: [PowerCatalogEntry]?
}

// Focus plots: the server clock alone decides what grows and what withers, so the
// garden can never be faked client-side.
struct FocusPlot: Codable, Identifiable {
    var kind: String
    var preset: String
    var courseId: String?
    var created: String
    var id: String { "\(created):\(preset):\(kind)" }
}

struct FocusPlots: Codable {
    var grown: Int?
    var withered: Int?
    var plots: [FocusPlot]?
}

// The proof portfolio traces every evidence-verified course grant back to the
// stored artifact: XP, evidence row, SHA-256 and the pre-screen audit.
struct ProofCourse: Codable, Identifiable {
    var courseId: String
    var name: String?
    var xp: Int?
    var evidenceId: String?
    var filename: String?
    var sha256: String?
    var grade: String?
    var state: String?
    var reviewedAt: String?
    var verdict: String?
    var confidence: Int?
    var flags: [String]?
    var id: String { courseId }
}

struct ProofPortfolio: Codable {
    var courses: [ProofCourse]?
    var totalXp: Int?
}

struct Streak: Codable {
    var current: Int?
    var best: Int?
    var lastStudyDate: String?
    var studiedToday: Bool?
    var streakAtRisk: Bool?
}

struct BirthdayEvent: Codable {
    var eligible: Bool?
    var eventId: String?
    var year: Int?
    var firstReveal: Bool?
    var shouldShow: Bool?
    var hints: [String]?
    var viewedAt: String?
    var dismissedAt: String?
    var timeZone: String?
    var preview: Bool?
}

struct DailyQuest: Codable {
    let id: String
    let label: String
    let progress: Int
    let target: Int
    let claimed: Bool
    let day: String
}
// pausedLeft/pausedAt are client-side display state, written only by the pause/resume controls;
// the server block keeps its own wall clock either way. Optional so older receipts and the
// server's focus/start response still decode.
struct FocusSessionReceipt: Codable {
    let sessionId: String
    let preset: String
    let minutes: Int
    let startedAt: String
    var endsAt: String
    var pausedLeft: Int? = nil
    var pausedAt: String? = nil
}
struct FocusCancelAck: Decodable { let cancelled: Bool }

// Ellie's Slots. The server owns the reels, the wallet and the weekly allowance; these
// types only carry what it sends so the screen can draw it. They live here because the
// widget target compiles this file and AppState names the casino state.
struct CasinoWallet: Codable, Equatable {
    let arcadeCoins: Int?
    let studyCoins: Int?
    let coins: Int?
}

struct HighRollerWin: Codable, Equatable {
    let line: Int
    let symbol: String
    let count: Int
    let payout: Int
    let cells: [[Int]]?
}

struct HighRollerRound: Codable, Equatable {
    // The engine's reel strips start as nulls and return them unchanged, so a blank cell is a
    // real payload value, not a missing one (DIP-186).
    let reels: [[String?]]
    let wins: [HighRollerWin]
    let payout: Int
    let scatters: Int
    // The unified casino round carries `mode`/`ticketsWon` instead of these two, so both decode
    // as absent there; the High Roller payload still sends them.
    let free: Bool?
    let freeSpinsAwarded: Int?
}

struct CasinoSpinResult: Decodable {
    let reels: [[String?]]
    let wins: [HighRollerWin]
    let payout: Int
    let scatters: Int
    let mode: String
    let betPerLine: Int
    let lines: Int
    let totalBet: Int
    let ticketsWon: Int
    let tickets: Int
    let jackpotPaid: Int?
    let casino: CasinoState
}

// Bootstrap carries both for a player (DIP-239). They live here rather than beside the privacy
// screen because the widget target compiles this file, so AppState has to resolve them there too.
struct PolicyState: Codable, Equatable {
    let version: Int
    let acceptedVersion: Int?
    let accepted: Bool
    let acceptedAt: String?
    let privacyPath: String
    let termsPath: String
}

struct ConsentCategory: Codable, Identifiable, Equatable {
    let key: String
    let label: String
    let detail: String
    let enforced: Bool
    var granted: Bool
    let updated: String?

    var id: String { key }
}

// Arcade Evolution M1: the House Gift, Coin Cache and Study Offers ride the casino
// block. All optional so an older server payload still decodes.
struct CasinoGift: Codable, Equatable {
    let available: Bool
    let amount: Int
    let first: Bool
}

struct CasinoCache: Codable, Equatable {
    let coins: Int
    let cap: Int
    let rate: Int
    let nextInMs: Int?
}

struct CasinoOfferReward: Codable, Equatable {
    let coins: Int?
    let tickets: Int?
}

struct CasinoOffer: Codable, Equatable, Identifiable {
    let kind: String
    let label: String
    let detail: String
    let reward: CasinoOfferReward
    let progress: Int
    let claimed: Bool
    let day: String
    var id: String { kind }
}

struct CasinoVisitReceipt: Codable {
    let gift: Int
    let cacheCoins: Int
    let coins: Int
    let casino: CasinoState
}

struct CasinoOfferClaimReceipt: Codable {
    let kind: String
    let reward: CasinoOfferReward
    let casino: CasinoState
}

// Arcade Evolution M2: the Vault Jackpot meter, comped respins and the bonus chest.
// `bonus` is absent until a 4+ kind opens it; `scholar` appears only while the
// Scholar's question is unanswered, so a reload never leaks the hidden prizes.
struct CasinoJackpot: Codable, Equatable {
    let pool: Int
    let cap: Int
    let seed: Int
}

struct CasinoBonusPrize: Codable, Equatable {
    let kind: String
    let coins: Int?
    let spins: Int?
    let count: Int?
}

struct CasinoScholar: Codable, Equatable {
    let question: String
    let options: [String]
    let module: String
    let course: String
}

struct CasinoBonus: Codable, Equatable {
    let pending: Bool
    let picked: Bool
    let options: Int?
    let prize: CasinoBonusPrize?
    let scholar: CasinoScholar?
}

struct CasinoBonusPickReceipt: Codable {
    let prize: CasinoBonusPrize?
    let scholar: CasinoScholar?
    let casino: CasinoState
}

struct CasinoBonusAnswerReceipt: Codable {
    let correct: Bool
    let paid: Int
    let prize: CasinoBonusPrize?
    let casino: CasinoState
}

struct CasinoState: Codable {
    let spins: Int
    let weekCoins: Int
    let week: String
    let room: Int
    let roomCap: Int
    let paytable: [String: [String: Int]]?
    let betOptions: [Int]?
    let maxLines: Int?
    let betPerLine: Int
    let lines: Int
    let lastRound: HighRollerRound?
    let boss: BossState?
    let wallet: CasinoWallet?
    let gift: CasinoGift?
    let cache: CasinoCache?
    let offers: [CasinoOffer]?
    let jackpot: CasinoJackpot?
    let freeRespins: Int?
    let bonus: CasinoBonus?
}

struct BossState: Codable {
    let name: String
    let hp: Int
    let maxHp: Int
    let bounty: Int
    let slain: Bool
    let week: String
}

struct BossStrikeReceipt: Codable {
    let damage: Int
    let hp: Int
    let slain: Bool
    let bounty: Int
    let coins: Int
    let boss: BossState
    let casino: CasinoState
}

struct ReviewSet: Codable, Identifiable {
    let id: String
    let course_id: String
    let index: Int
    let title: String
    let source: String?
    let created: String?
    let questionCount: Int
    let due: Bool
    let battledToday: Bool
}

struct BattleQuestion: Codable {
    let question: String
    let options: [String]
}

struct BattleStart: Codable {
    let setId: String
    let version: String
    let courseId: String
    let index: Int
    let title: String
    let module: String
    let courseName: String
    let due: Bool
    let questions: [BattleQuestion]
}

struct BattleAnswerResult: Codable {
    let xp: Int
    let coins: Int
    let score: Int
    let total: Int
}

struct DailyBattleResult: Codable {
    let score: Int
    let total: Int
    let xp: Int
    let coins: Int
}

struct DailyBattle: Codable {
    let day: String
    let available: Bool
    let questions: [BattleQuestion]?
    let version: String?
    let done: Bool?
    let result: DailyBattleResult?
}

struct GameEvent: Codable, Identifiable {
    let id: String
    let name: String
    let startsAt: String?
    let endsAt: String
    let casinoMult: Int?
    let questBonus: Int?
    let cosmetic: String?
}

struct DailyBattleBoardRow: Codable, Identifiable {
    let day: String
    let player: String
    let score: Int
    let total: Int
    let xp: Int
    let coins: Int
    let created: String?
    var id: String { "\(day)-\(player)-\(created ?? "")" }
}

struct BuyReceipt: Codable { let item: String; let cost: Int; let spins: Int?; let casino: CasinoState }
struct StudyReply: Codable { let answer: String; let remaining: Int }

struct StudyChatTurn: Codable, Equatable {
    let role: String
    let content: String
}

struct StudyQuizQuestion: Codable, Identifiable, Equatable {
    let question: String
    let options: [String]
    var id: String { question }
}

struct StudyQuiz: Codable {
    let quiz_id: String
    let total: Int
    let questions: [StudyQuizQuestion]
    let remaining: Int?
}

struct StudyQuizResultItem: Codable, Equatable {
    let correct: Bool
    let explanation: String
}

struct StudyQuizResult: Codable {
    let score: Int
    let total: Int
    let xp: Int
    let coins: Int
    let results: [StudyQuizResultItem]
    let quiz_id: String?
    let mastered: Bool?
}

struct StudyNote: Codable, Identifiable, Equatable {
    let id: String
    let course_id: String
    let module_name: String
    let prompt: String
    let response: String
    let mode: String
    let created: String
}
struct IOSRelease: Codable {
    let available: Bool
    let version: String?
    let build: Int?
    let sha256: String?
    let size: Int?
    let downloadPath: String?
    let filename: String?
    let publishedAt: String?
}
struct BirthdayGift: Codable {
    struct Gift: Codable { let id: String; let reward_id: String; let coins: Int; let amount_cents: Int; let fulfilled: Int; let created: String }
    let gift: Gift?
    let title: String?
    let description: String?
}
struct AdminPlayer: Codable {
    let name: String
    let username: String
    let registeredAt: String
    let onboardingComplete: Bool?
    let activityCount: Int?
    let evidenceCount: Int?
}
struct AdminStatus: Codable { let playerRegistered: Bool?; let player: AdminPlayer? }
struct AdminUser: Codable, Identifiable {
    let username: String
    let role: String
    let registeredAt: String
    let playerName: String?
    let avatar: String?
    var id: String { username }
}
struct AdminUsers: Codable { let users: [AdminUser]; let activeSessions: Int; let count: Int }

struct EmptyResponse: Decodable { let ok: Bool? }
struct InviteResponse: Decodable { let invite: String; let expiresHours: Int }
struct ProgressResponse: Decodable { let xp: Int; let coins: Int; let spins: Int? }

// A victory beat, mirroring the web celebration popup: a title and the server's numbers.
// Session complete, a jackpot or four-of-a-kind spin, a world unseal and the world crest
// claim all share it.
struct CelebrationBeat: Identifiable, Equatable {
    let id = UUID()
    let title: String
    let parts: [String]

    static func focusComplete(xp: Int, coins: Int, tickets: Int) -> CelebrationBeat {
        CelebrationBeat(title: "Timed session complete!", parts: ["+\(xp) XP", "+\(coins) study coins", "+\(tickets) tickets"])
    }

    static func spin(_ result: CasinoSpinResult) -> CelebrationBeat? {
        let big = result.wins.filter { $0.count >= 4 }
        guard let best = big.max(by: { ($0.count, $0.payout) < ($1.count, $1.payout) }) else { return nil }
        let labels = [
            "diamond": "diamond", "seven": "seven", "bell": "bell", "cherry": "cherry", "lemon": "lemon",
            "orange": "orange", "a": "ace", "k": "king", "q": "queen", "j": "jack", "ten": "ten"
        ]
        let label = labels[best.symbol] ?? best.symbol
        return CelebrationBeat(
            title: best.count >= 5 ? "JACKPOT!" : "Four of a kind!",
            parts: ["+\(result.payout) arcade coins", "\(best.count)× \(label)"]
        )
    }

    static func worldUnseal(previousCredits: Double, credits: Double) -> CelebrationBeat? {
        let opened = (1...5).filter { previousCredits < Double($0 * 3) && credits >= Double($0 * 3) }.map { World.all[$0].title }
        guard !opened.isEmpty else { return nil }
        if opened.count == 1 {
            let shown = credits.truncatingRemainder(dividingBy: 1) == 0 ? String(Int(credits)) : String(credits)
            return CelebrationBeat(title: "A new region unsealed!", parts: [opened[0], "\(shown) verified credits"])
        }
        return CelebrationBeat(title: "\(opened.count) new regions unsealed!", parts: opened)
    }

    static func crest(worldName: String, tickets: Int) -> CelebrationBeat {
        CelebrationBeat(title: "World crest earned!", parts: ["\(worldName) crest", "+\(tickets) tickets"])
    }

    static func vaultJackpot(totalCoins: Int) -> CelebrationBeat {
        CelebrationBeat(title: "VAULT JACKPOT!", parts: ["+\(totalCoins) arcade coins", "The pot refills from unspent allowance"])
    }
}
struct TrailClaimReceipt: Decodable { let world: Int; let tile: Int; let tickets: Int; let crest: Bool }
struct MysteryResponse: Decodable { let xp: Int; let coins: Int; let prize: String }
struct CSVPreview: Decodable {
    struct Match: Decodable { let course_id: String; let status: String; let grade: String }
    let matched: [Match]
    let unknown: [String]
}
struct SchedulePreview: Decodable {
    struct Summary: Decodable {
        let earnedCredits: Double?
        let totalCredits: Double?
        let percentComplete: Double?
        let cumulativeGrade: Double?
        let gpa: Double?
    }
    struct Checks: Decodable {
        let passed: [String]?
        let warnings: [String]?
        let failures: [String]?
    }
    let count: Int
    let verification_status: String?
    let proof_score: Int?
    let integrity_checks: Checks?
    let summary: Summary?
}
// The latest pasted schedule copy and its verified counterpart, exactly as
// /api/bootstrap formats them. Rows are claims until the Game Master reviews.
struct SchoolSnapshot: Codable, Equatable {
    struct Course: Codable, Equatable {
        let code: String?
        let title: String?
        let grade: Double?
        let submitted: Int?
        let total: Int?
        let percent: Double?
        let started: String?
        let canceled: String?
        let deadline: String?
        let completed: String?
    }
    struct Summary: Codable, Equatable {
        let totalCourses: Int?
        let completedCourses: Int?
        let activeCourses: Int?
        let upcomingCourses: Int?
        let canceledCourses: Int?
        let earnedCredits: Double?
        let totalCredits: Double?
        let percentComplete: Double?
        let cumulativeGrade: Double?
        let gpa: Double?
    }
    struct Checks: Codable, Equatable {
        let passed: [String]?
        let warnings: [String]?
        let failures: [String]?
    }
    let id: String
    let courses: [Course]?
    let saved: String?
    let verification_status: String?
    let proof_score: Int?
    let integrity_checks: Checks?
    let evidence_ref: String?
    let verified_by: String?
    let verified_at: String?
    let review_notes: String?
    let summary: Summary?
}
// Read-only operations views behind the Game Master's /api/ops/* routes: request counters,
// latency percentiles, the recent error ring and the activation funnel. Counts only - the
// server never ships learner content here.
struct OpsErrorEntry: Decodable, Equatable, Identifiable {
    let id: String
    let at: String
    let method: String
    let path: String
    let status: Int
    let message: String
}
struct OpsMetrics: Decodable {
    struct Requests: Decodable {
        let lifetimeTotal: Int?
        let lastMinute: Int?
        let errorsLastMinute: Int?
    }
    struct Latency: Decodable {
        let p50: Double?
        let p95: Double?
        let p99: Double?
    }
    let uptimeSec: Int?
    let requests: Requests?
    let latency: Latency?
    let recentErrors: [OpsErrorEntry]?
}
struct OpsErrors: Decodable { let errors: [OpsErrorEntry] }
struct OpsFunnel: Decodable {
    struct Step: Decodable {
        let key: String
        let label: String
        let count: Int
    }
    let steps: [Step]?
    let weeklyActive: Int?
}
struct PriorAudit: Decodable {
    let verdict: String?
    let grade: String?
    let flags: [String]?
    let notes: String?
    let created: String?
}

struct EvidenceReceipt: Decodable { let id: String; let course: String; let state: String; let attached: Bool; let priorAudit: PriorAudit? }

struct APIError: Error, LocalizedError {
    let message: String
    var status: Int?
    var errorDescription: String? { message }

    static func from(status: Int, body: Data) -> APIError {
        let parsed = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any]
        return APIError(message: (parsed?["error"] as? String) ?? "Server returned HTTP \(status)", status: status)
    }
}

// The study trail: a ten-tile board per world, derived server-side from the activity ledger.
struct TrailTile: Codable, Identifiable {
    let tile: Int
    let tickets: Int
    let crest: Bool
    let reached: Bool
    let claimed: Bool
    var id: Int { tile }
}

struct TrailWorld: Codable, Identifiable {
    let world: Int
    let name: String
    let steps: Int
    let position: Int
    let crestClaimed: Bool
    let tiles: [TrailTile]
    var id: Int { world }
}

struct TrailState: Codable {
    let length: Int
    let worlds: [TrailWorld]
    let crests: Int
}

struct World: Identifiable {
    let id: String
    let title: String
    let subtitle: String
    let icon: String
    let prefix: String
    static let all: [World] = [
        .init(id: "english", title: "Wordsmith Citadel", subtitle: "English", icon: "text.book.closed.fill", prefix: "EL"),
        .init(id: "math", title: "Number Forge", subtitle: "Mathematics", icon: "function", prefix: "MT"),
        .init(id: "science", title: "Discovery Wilds", subtitle: "Science", icon: "atom", prefix: "SN"),
        .init(id: "history", title: "History Archives", subtitle: "Social Science", icon: "globe.americas.fill", prefix: "SS"),
        .init(id: "skills", title: "Skill Trials", subtitle: "Required electives", icon: "bolt.shield.fill", prefix: "SKILLS"),
        .init(id: "horizon", title: "Horizon Isles", subtitle: "General Education", icon: "sparkles.rectangle.stack.fill", prefix: "HORIZON"),
        .init(id: "wildcard", title: "Wildcard Realm", subtitle: "Additional electives", icon: "star.square.on.square.fill", prefix: "ELEC")
    ]
    func contains(_ course: Course) -> Bool {
        switch id {
        case "english": return ["EL001", "EL002", "EL003", "EL004"].contains(course.id)
        case "math": return course.id.hasPrefix("MT")
        case "science": return course.id.hasPrefix("SN")
        case "history": return course.id.hasPrefix("SS")
        case "skills": return course.id == "HS002" || course.id == "CT001" || course.id.hasPrefix("FT")
        case "horizon": return ["EL008", "HU001", "AH001", "PS001", "SP001", "CO001"].contains(course.id)
        default: return course.id == "ELEC"
        }
    }
}
