import Foundation

// DIP-233: the server allows one focus session at a time and answers 409 until the running
// window ends, so the receipt has to outlive the view that started it. It is kept per origin
// under the same canonical key the countdown cache uses, so a receipt from another server is
// never replayed here, and it carries no account state: only the id the server handed out,
// its preset, when it ends, and the client-side pause display state (pausedLeft/pausedAt).
struct FocusReceiptStore {
    let defaults: UserDefaults
    let origin: String

    private var key: String { "dq.focusReceipt.\(ServerOrigin.canonicalKey(origin))" }

    func load() -> FocusSessionReceipt? {
        guard let data = defaults.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(FocusSessionReceipt.self, from: data)
    }

    /// Passing nil removes the receipt, which is what completing or cancelling a block does.
    func save(_ receipt: FocusSessionReceipt?) {
        guard let receipt, let data = try? JSONEncoder().encode(receipt) else {
            defaults.removeObject(forKey: key)
            return
        }
        defaults.set(data, forKey: key)
    }
}
