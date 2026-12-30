import XCTest

final class ArcadeJourneyUITests: XCTestCase {
    private let username = "tailer"
    private let password = "test-password-1234"

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func testWinningSpinCelebratesAndJackpotOpensTakeover() {
        let app = XCUIApplication()
        // Audio synthesis and playback are covered by ArcadeSynthTests; the headless CI
        // simulator has no audio device, so keep the journey focused on the UI path.
        app.launchArguments = ["-dq.serverURL", "http://127.0.0.1:18993", "-dq.arcade.sound", "NO"]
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

        let freeSpin = scrollToButton("arcade-free-spin", in: app)
        XCTAssertTrue(waitEnabled(freeSpin), "the ticket spin should enable once the visit settles; \(screenSummary(app))")

        freeSpin.tap()
        let celebrationTitle = app.staticTexts["celebration-title"]
        XCTAssertTrue(celebrationTitle.waitForExistence(timeout: 15), "a winning spin shows the celebration surface")
        XCTAssertEqual(celebrationTitle.label, "BIG WIN!")
        XCTAssertTrue(app.staticTexts["+200 arcade coins"].exists, "the celebration shows the server payout")
        app.buttons["celebration-continue"].tap()
        XCTAssertTrue(waitForDisappearance(celebrationTitle), "the celebration sheet dismisses")

        let spinAgain = scrollToButton("arcade-free-spin", in: app)
        XCTAssertTrue(waitEnabled(spinAgain), "the ticket spin should re-enable after the celebration; label=\(spinAgain.label) \(screenSummary(app))")
        spinAgain.tap()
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
        while !element.isHittable && swipes < 14 {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(element.isHittable, "\(element) should be reachable by scrolling; \(screenSummary(app))")
    }

    private func scrollToButton(_ identifier: String, in app: XCUIApplication, maxSwipes: Int = 14) -> XCUIElement {
        let button = app.buttons[identifier]
        var swipes = 0
        while !(button.exists && button.isHittable) && swipes < maxSwipes {
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(button.exists && button.isHittable, "\(identifier) should be reachable by scrolling; \(screenSummary(app))")
        return button
    }

    private func screenSummary(_ app: XCUIApplication) -> String {
        let buttons = app.buttons.allElementsBoundByIndex.prefix(25).map { button in
            "\(button.identifier.isEmpty ? button.label : button.identifier):\(button.isEnabled ? "on" : "off")"
        }
        let texts = app.staticTexts.allElementsBoundByIndex.prefix(25).map(\.label)
        let tabs = app.tabBars.buttons.allElementsBoundByIndex.map { "\($0.label):\($0.isSelected ? "selected" : "idle")" }
        return "tabs=\(tabs) buttons=\(buttons) texts=\(texts)"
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
