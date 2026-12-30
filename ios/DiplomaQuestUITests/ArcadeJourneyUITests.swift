import XCTest

final class ArcadeJourneyUITests: XCTestCase {
    private let username = "tailer"
    private let password = "test-password-1234"

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWinningSpinCelebratesAndJackpotOpensTakeover() {
        let app = XCUIApplication()
        app.launchArguments = ["-dq.serverURL", "http://127.0.0.1:18993"]
        app.launch()

        let usernameField = app.textFields["sign-in-username"]
        XCTAssertTrue(usernameField.waitForExistence(timeout: 20), "the seeded server should show the sign-in form")
        usernameField.tap()
        usernameField.typeText(username)
        let passwordField = app.secureTextFields["sign-in-password"]
        XCTAssertTrue(passwordField.waitForExistence(timeout: 5))
        passwordField.tap()
        passwordField.typeText(password)
        dismissKeyboard(app)
        let signIn = app.buttons["sign-in-submit"]
        XCTAssertTrue(signIn.waitForExistence(timeout: 5))
        XCTAssertTrue(waitEnabled(signIn), "sign in should enable once both fields are filled")
        reveal(signIn, in: app)
        signIn.tap()

        let arcadeTab = app.tabBars.buttons["Arcade"]
        XCTAssertTrue(arcadeTab.waitForExistence(timeout: 20), "the seeded player should sign in")
        arcadeTab.tap()

        let freeSpin = app.buttons["arcade-free-spin"]
        XCTAssertTrue(freeSpin.waitForExistence(timeout: 10), "the arcade tab should show the ticket spin")
        reveal(freeSpin, in: app)
        XCTAssertTrue(waitEnabled(freeSpin), "the ticket spin should enable once the visit settles")

        freeSpin.tap()
        let celebrationTitle = app.staticTexts["celebration-title"]
        XCTAssertTrue(celebrationTitle.waitForExistence(timeout: 15), "a winning spin shows the celebration surface")
        XCTAssertEqual(celebrationTitle.label, "BIG WIN!")
        XCTAssertTrue(app.staticTexts["+200 arcade coins"].exists, "the celebration shows the server payout")
        app.buttons["celebration-continue"].tap()
        XCTAssertTrue(waitForDisappearance(celebrationTitle), "the celebration sheet dismisses")

        XCTAssertTrue(freeSpin.waitForExistence(timeout: 5))
        reveal(freeSpin, in: app)
        if !waitEnabled(freeSpin) {
            let labels = app.staticTexts.allElementsBoundByIndex.prefix(40).map(\.label)
            XCTFail("the ticket spin should re-enable after the celebration; label=\(freeSpin.label) hittable=\(freeSpin.isHittable) t3=\(app.staticTexts["arcade-t3-title"].exists) texts=\(labels)")
        }
        freeSpin.tap()
        let jackpotTitle = app.staticTexts["arcade-t3-title"]
        XCTAssertTrue(jackpotTitle.waitForExistence(timeout: 15), "a jackpot spin opens the T3 takeover")
        XCTAssertEqual(jackpotTitle.label, "VAULT JACKPOT!")
        XCTAssertTrue(app.images["arcade-t3-ellie"].exists, "the takeover renders the jackpot Ellie pose")
        let totalText = app.descendants(matching: .any)["arcade-t3-total"]
        XCTAssertTrue(totalText.waitForExistence(timeout: 5), "the takeover shows the total; texts: \(app.staticTexts.allElementsBoundByIndex.map(\.label))")
        let totalExpectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label CONTAINS '590'"), object: totalText)
        XCTAssertEqual(XCTWaiter().wait(for: [totalExpectation], timeout: 5), .completed, "total label: \(totalText.label); texts: \(app.staticTexts.allElementsBoundByIndex.map(\.label))")
        app.buttons["arcade-t3-continue"].tap()
        XCTAssertTrue(waitForDisappearance(jackpotTitle), "the takeover dismisses back to the cabinet")
        XCTAssertTrue(app.staticTexts["Paid 590 arcade coins."].waitForExistence(timeout: 5), "the settled banner stays under the takeover")
    }

    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        var swipes = 0
        while !element.isHittable && swipes < 10 {
            if app.scrollViews.firstMatch.exists {
                app.scrollViews.firstMatch.swipeUp()
            } else {
                app.swipeUp()
            }
            swipes += 1
        }
        XCTAssertTrue(element.isHittable, "\(element) should be reachable by scrolling")
    }

    private func dismissKeyboard(_ app: XCUIApplication) {
        guard app.keyboards.firstMatch.exists else { return }
        for label in ["return", "Return", "done", "Done", "Go", "go"] {
            let key = app.keyboards.buttons[label]
            if key.exists {
                key.tap()
                break
            }
        }
        _ = waitForDisappearance(app.keyboards.firstMatch, timeout: 3)
    }

    private func waitEnabled(_ element: XCUIElement, timeout: TimeInterval = 10) -> Bool {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "isEnabled == true"), object: element)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }

    private func waitForDisappearance(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }
}
