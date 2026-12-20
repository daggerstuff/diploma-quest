import XCTest
@testable import DiplomaQuest

// DIP-239/DIP-240: the rights flow on iOS uses the same server contract as the web and Android
// screens. These cover the confirmation rule, the payload the server checks, and the bootstrap
// fields the panel reads, so a divergence fails here instead of at the API.
final class PrivacyDataTests: XCTestCase {
    func testDeleteNeedsBothThePasswordAndTheTypedWord() {
        XCTAssertFalse(PrivacyActions.confirmationReady(password: "", typed: "DELETE"))
        XCTAssertFalse(PrivacyActions.confirmationReady(password: "twelve-chars-1", typed: ""))
        XCTAssertTrue(PrivacyActions.confirmationReady(password: "twelve-chars-1", typed: "DELETE"))
    }

    func testTheTypedWordMustMatchExactly() {
        XCTAssertFalse(PrivacyActions.confirmationReady(password: "twelve-chars-1", typed: "delete"))
        XCTAssertFalse(PrivacyActions.confirmationReady(password: "twelve-chars-1", typed: "DELETE NOW"))
        XCTAssertTrue(PrivacyActions.confirmationReady(password: "twelve-chars-1", typed: "  DELETE  "))
    }

    func testDeletePayloadCarriesTheServerContract() {
        let payload = PrivacyActions.deletePayload(password: "twelve-chars-1")

        XCTAssertEqual(payload["confirm"] as? String, "DELETE")
        XCTAssertEqual(payload["password"] as? String, "twelve-chars-1")
    }

    func testExportFileNameMatchesTheServerAttachment() {
        XCTAssertEqual(PrivacyActions.exportFileName, "diploma-quest-export.zip")
    }

    func testPasswordChangeNeedsCurrentMatchingNewPasswords() {
        XCTAssertFalse(PrivacyActions.passwordReady(current: "", next: "twelve-chars-1", confirm: "twelve-chars-1"))
        XCTAssertFalse(PrivacyActions.passwordReady(current: "old-password", next: "short", confirm: "short"))
        XCTAssertFalse(PrivacyActions.passwordReady(current: "old-password", next: "twelve-chars-1", confirm: "twelve-chars-2"))
        XCTAssertTrue(PrivacyActions.passwordReady(current: "old-password", next: "twelve-chars-1", confirm: "twelve-chars-1"))
    }

    func testPasswordChangeEnforcesTheServerByteCap() {
        // Over the server's 256 UTF-8 byte maximum even though it has enough characters.
        let oversized = String(repeating: "a", count: 12) + String(repeating: "é", count: 200)
        XCTAssertFalse(PrivacyActions.passwordReady(current: "old-password", next: oversized, confirm: oversized))
        // Emoji count as UTF-16 units for the minimum, like the server's length check.
        let unicode = String(repeating: "🔑", count: 12)
        XCTAssertTrue(PrivacyActions.passwordReady(current: "old-password", next: unicode, confirm: unicode))
    }

    func testPasswordPayloadMatchesTheServerContract() {
        let payload = PrivacyActions.passwordPayload(current: "old-password", next: "twelve-chars-1")

        XCTAssertEqual(payload["current"] as? String, "old-password")
        XCTAssertEqual(payload["new"] as? String, "twelve-chars-1")
    }

    func testBootstrapCarriesPolicyAndConsent() throws {
        let json = """
        {
          "authenticated": true,
          "policy": {
            "version": 1,
            "acceptedVersion": 1,
            "accepted": true,
            "acceptedAt": "2026-12-17T12:00:00.000Z",
            "privacyPath": "/privacy",
            "termsPath": "/terms"
          },
          "consent": [
            {
              "key": "coursework",
              "label": "Coursework drafts",
              "detail": "Store the drafts you write here on this server.",
              "enforced": true,
              "granted": false,
              "updated": null
            }
          ]
        }
        """

        let state = try JSONDecoder().decode(AppState.self, from: Data(json.utf8))

        XCTAssertEqual(state.policy?.accepted, true)
        XCTAssertEqual(state.policy?.privacyPath, "/privacy")
        XCTAssertEqual(state.consent?.count, 1)
        XCTAssertEqual(state.consent?.first?.key, "coursework")
        XCTAssertEqual(state.consent?.first?.enforced, true)
        XCTAssertEqual(state.consent?.first?.granted, false)
    }

    func testAnOlderBootstrapWithoutTheNewFieldsStillDecodes() throws {
        let state = try JSONDecoder().decode(AppState.self, from: Data(#"{"authenticated":true}"#.utf8))

        XCTAssertNil(state.policy)
        XCTAssertNil(state.consent)
    }

    func testAccountDeletedDecodesTheServerAnswer() throws {
        let ack = try JSONDecoder().decode(AccountDeleted.self, from: Data(#"{"ok":true,"deleted":true}"#.utf8))

        XCTAssertTrue(ack.ok)
        XCTAssertTrue(ack.deleted)
    }
}
