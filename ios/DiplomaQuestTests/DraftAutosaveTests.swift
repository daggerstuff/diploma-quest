import XCTest
@testable import DiplomaQuest

// DIP-235: the dirty/snapshot rule the draft editor applies when a save resolves, and
// the dismissal decision that flushes pending work. The old editor set `dirty = false`
// after every save, so testTextTypedDuringSaveStaysDirty fails against it: text typed
// while the request was in flight was marked clean and never sent again.
final class DraftAutosaveTests: XCTestCase {
    private let sent = DraftSaveSnapshot(assignmentRef: "CS101", title: "Essay", body: "First paragraph.")

    func testUnchangedEditorIsCleanAfterSave() {
        XCTAssertFalse(sent.dirty(after: .saved, editorNowHolds: sent))
    }

    func testTextTypedDuringSaveStaysDirty() {
        let typedDuringSave = DraftSaveSnapshot(assignmentRef: "CS101", title: "Essay", body: "First paragraph. And a second.")
        XCTAssertTrue(sent.dirty(after: .saved, editorNowHolds: typedDuringSave))
    }

    func testTitleAndAssignmentRefParticipateInComparison() {
        let retitled = DraftSaveSnapshot(assignmentRef: "CS101", title: "Essay, revised", body: "First paragraph.")
        let refiled = DraftSaveSnapshot(assignmentRef: "CS102", title: "Essay", body: "First paragraph.")
        XCTAssertTrue(sent.dirty(after: .saved, editorNowHolds: retitled))
        XCTAssertTrue(sent.dirty(after: .saved, editorNowHolds: refiled))
        XCTAssertFalse(sent.dirty(after: .saved, editorNowHolds: DraftSaveSnapshot(assignmentRef: "CS101", title: "Essay", body: "First paragraph.")))
    }

    func testRefusedSaveKeepsTheEditorDirty() {
        XCTAssertTrue(sent.dirty(after: .failed, editorNowHolds: sent))
    }

    func testDismissWithPendingSaveFlushesTheCapturedContent() {
        XCTAssertEqual(DraftDismissPlan.plan(dirty: true, saveInFlight: false, content: sent), .flush(sent))
    }

    func testDismissOfCleanEditorDoesNothing() {
        XCTAssertEqual(DraftDismissPlan.plan(dirty: false, saveInFlight: false, content: sent), .done)
    }

    func testDismissLeavesAnInFlightSaveAlone() {
        XCTAssertEqual(DraftDismissPlan.plan(dirty: true, saveInFlight: true, content: sent), .awaitInFlight)
        XCTAssertEqual(DraftDismissPlan.plan(dirty: false, saveInFlight: true, content: sent), .awaitInFlight)
    }
}
