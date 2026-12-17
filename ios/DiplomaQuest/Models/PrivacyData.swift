import Foundation

// DIP-239: the data-rights flow the web profile and the Android settings screen already use,
// kept as plain values so the confirmation rule and the server payloads are testable without
// a view. The rule is the server's: a password plus the exact word, and no undo.
enum PrivacyActions {
    static let confirmWord = "DELETE"
    static let exportFileName = "diploma-quest-export.zip"

    static func confirmationReady(password: String, typed: String) -> Bool {
        !password.isEmpty && typed.trimmingCharacters(in: .whitespacesAndNewlines) == confirmWord
    }

    static func deletePayload(password: String) -> [String: Any] {
        ["confirm": confirmWord, "password": password]
    }
}

// Bootstrap carries both of these for a player, so the panel renders from `api.state` and
// never invents the notice text: the paths are the server's own /privacy and /terms pages.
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

struct AccountDeleted: Decodable {
    let ok: Bool
    let deleted: Bool
}
