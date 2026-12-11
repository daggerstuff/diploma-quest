import XCTest
@testable import DiplomaQuest

// DIP-201, DIP-248: the button ink must clear 4.5:1 on the violet it sits on. The second
// test keeps the old white-on-violet foreground as the failing case this change removes,
// so a future palette edit cannot quietly drop back under the minimum.
final class AccessibilityTests: XCTestCase {
    private let white = QuestRGB(red: 1, green: 1, blue: 1)

    func testInkOnVioletMeetsTheTextMinimum() {
        let ratio = QuestContrast.ratio(QuestContrast.ink, on: QuestContrast.violet)
        XCTAssertGreaterThanOrEqual(ratio, QuestContrast.minimumTextRatio)
    }

    func testWhiteOnVioletWouldNotMeetIt() {
        let ratio = QuestContrast.ratio(white, on: QuestContrast.violet)
        XCTAssertLessThan(ratio, QuestContrast.minimumTextRatio)
    }

    func testGoldOnTheCanvasMeetsIt() {
        let ratio = QuestContrast.ratio(QuestContrast.gold, on: QuestContrast.canvas)
        XCTAssertGreaterThanOrEqual(ratio, QuestContrast.minimumTextRatio)
    }

    func testTargetsMeetThePlatformMinimum() {
        XCTAssertGreaterThanOrEqual(QuestContrast.minimumTarget, 44)
    }
}
