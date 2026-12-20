import XCTest
@testable import DiplomaQuest

// DIP-233: a focus block survives a relaunch. Against the old QuestsView the receipt lived only
// in `@State`, so the first two tests describe a block that a task kill could not lose.
final class FocusReceiptTests: XCTestCase {
    private let receipt = FocusSessionReceipt(
        sessionId: "session-1",
        preset: "classic",
        minutes: 25,
        startedAt: "2026-12-17T12:00:00.000Z",
        endsAt: "2026-12-17T12:25:00.000Z"
    )

    private var suite: String!
    private var defaults: UserDefaults!

    override func setUp() {
        super.setUp()
        suite = "dq.focus.tests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suite)
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suite)
        super.tearDown()
    }

    func testReceiptSurvivesARelaunch() {
        FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").save(receipt)

        let relaunched = FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").load()

        XCTAssertEqual(relaunched?.sessionId, receipt.sessionId)
        XCTAssertEqual(relaunched?.endsAt, receipt.endsAt)
    }

    func testCompletingOrCancellingRemovesTheReceipt() {
        let store = FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app")
        store.save(receipt)

        store.save(nil)

        XCTAssertNil(store.load())
    }

    func testReceiptsDoNotCrossOrigins() {
        FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").save(receipt)

        let other = FocusReceiptStore(defaults: defaults, origin: "https://staging.example").load()

        XCTAssertNil(other)
    }

    func testTwoSpellingsOfOneOriginShareTheReceipt() {
        FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").save(receipt)

        let sameServer = FocusReceiptStore(defaults: defaults, origin: "https://Quest.Pixelthis.App/").load()

        XCTAssertEqual(sameServer?.sessionId, receipt.sessionId)
    }

    func testPausedStateSurvivesARelaunch() {
        var paused = receipt
        paused.pausedLeft = 754
        paused.pausedAt = "2026-12-17T12:10:00.000Z"
        FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").save(paused)

        let relaunched = FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app").load()

        XCTAssertEqual(relaunched?.pausedLeft, 754)
        XCTAssertEqual(relaunched?.pausedAt, "2026-12-17T12:10:00.000Z")
    }

    func testReceiptWithoutPauseStateStillDecodes() throws {
        let json = Data(#"{"sessionId":"s","preset":"classic","minutes":25,"startedAt":"a","endsAt":"b"}"#.utf8)

        let decoded = try JSONDecoder().decode(FocusSessionReceipt.self, from: json)

        XCTAssertNil(decoded.pausedLeft)
        XCTAssertNil(decoded.pausedAt)
    }

    func testAnUnreadableValueReadsAsNoReceipt() {
        let store = FocusReceiptStore(defaults: defaults, origin: "https://quest.pixelthis.app")
        defaults.set(Data("not a receipt".utf8), forKey: "dq.focusReceipt.\(ServerOrigin.canonicalKey("https://quest.pixelthis.app"))")

        XCTAssertNil(store.load())
    }

    func testCancelAckDecodesTheServerAnswer() throws {
        let ack = try JSONDecoder().decode(FocusCancelAck.self, from: Data(#"{"cancelled":true}"#.utf8))

        XCTAssertTrue(ack.cancelled)
    }
}
