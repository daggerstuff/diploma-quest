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

struct AccountDeleted: Decodable {
    let ok: Bool
    let deleted: Bool
}
