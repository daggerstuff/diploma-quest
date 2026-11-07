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

struct UserIdentity: Codable {
    let role: String
    let username: String
    var isMaster: Bool { role == "master" }
}

struct Player: Codable {
    let id: String
    let name: String
    let avatar: String
    let xp: Int
    let coins: Int
    let fundedCents: Int
    let regularFunded: Bool
    let milestoneReserveCents: Int
    let mysteryReserveCents: Int
    let verified: [String]
    let credits: Double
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
    var initialized: Bool? = nil
    var authenticated: Bool? = nil
    var user: UserIdentity? = nil
    var player: Player? = nil
    var curriculum: [Course]? = nil
    var rewards: [Reward]? = nil
    var milestones: [Milestone]? = nil
    var activities: [QuestActivity]? = nil
    var evidence: [Evidence]? = nil
    var claims: [RewardClaim]? = nil
    var ledger: [LedgerEntry]? = nil
}

struct EmptyResponse: Decodable { let ok: Bool? }
struct InviteResponse: Decodable { let invite: String; let expiresHours: Int }
struct ProgressResponse: Decodable { let xp: Int; let coins: Int }
struct MysteryResponse: Decodable { let xp: Int; let coins: Int; let prize: String }
struct CSVPreview: Decodable {
    struct Match: Decodable { let course_id: String; let status: String; let grade: String }
    let matched: [Match]
    let unknown: [String]
}
struct EvidenceReceipt: Decodable { let id: String; let course: String; let state: String; let attached: Bool }

struct APIError: Error, LocalizedError {
    let message: String
    var errorDescription: String? { message }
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
        case "english": return ["EL001","EL002","EL003","EL004"].contains(course.id)
        case "math": return course.id.hasPrefix("MT")
        case "science": return course.id.hasPrefix("SN")
        case "history": return course.id.hasPrefix("SS")
        case "skills": return course.id == "HS002" || course.id == "CT001" || course.id.hasPrefix("FT")
        case "horizon": return ["EL008","HU001","AH001","PS001","SP001","CO001"].contains(course.id)
        default: return course.id == "ELEC"
        }
    }
}
