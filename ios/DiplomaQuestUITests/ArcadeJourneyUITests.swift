import XCTest

final class ArcadeJourneyUITests: XCTestCase {
    private var server: ArcadeStubServer!

    override func setUpWithError() throws {
        continueAfterFailure = false
        server = try ArcadeStubServer(spins: [ArcadeStubServer.twoKindWin, ArcadeStubServer.jackpot])
        try server.start()
    }

    override func tearDownWithError() throws {
        server.stop()
        server = nil
    }

    func testWinningSpinCelebratesAndJackpotOpensTakeover() {
        let app = XCUIApplication()
        app.launchArguments = ["-dq.serverURL", "http://127.0.0.1:\(ArcadeStubServer.defaultPort)"]
        app.launch()

        let arcadeTab = app.tabBars.buttons["Arcade"]
        XCTAssertTrue(arcadeTab.waitForExistence(timeout: 20), "the stub bootstrap should sign the player in")
        arcadeTab.tap()

        let freeSpin = app.buttons["arcade-free-spin"]
        XCTAssertTrue(freeSpin.waitForExistence(timeout: 10), "the arcade tab should show the ticket spin")
        reveal(freeSpin, in: app)

        freeSpin.tap()
        let celebrationTitle = app.staticTexts["celebration-title"]
        XCTAssertTrue(celebrationTitle.waitForExistence(timeout: 15), "a winning spin shows the celebration surface")
        XCTAssertEqual(celebrationTitle.label, "BIG WIN!")
        XCTAssertTrue(app.staticTexts["+200 arcade coins"].exists, "the celebration shows the server payout")
        app.buttons["celebration-continue"].tap()
        XCTAssertTrue(waitForDisappearance(celebrationTitle), "the celebration sheet dismisses")

        XCTAssertTrue(freeSpin.waitForExistence(timeout: 5))
        reveal(freeSpin, in: app)
        freeSpin.tap()
        let jackpotTitle = app.staticTexts["arcade-t3-title"]
        XCTAssertTrue(jackpotTitle.waitForExistence(timeout: 15), "a jackpot spin opens the T3 takeover")
        XCTAssertEqual(jackpotTitle.label, "VAULT JACKPOT!")
        XCTAssertTrue(app.images["arcade-t3-ellie"].exists, "the takeover renders the jackpot Ellie pose")
        XCTAssertTrue(app.staticTexts["+630 arcade coins"].waitForExistence(timeout: 5), "the takeover counts up to the server total")
        app.buttons["arcade-t3-continue"].tap()
        XCTAssertTrue(waitForDisappearance(jackpotTitle), "the takeover dismisses back to the cabinet")
        XCTAssertTrue(app.staticTexts["Paid 630 arcade coins."].waitForExistence(timeout: 5), "the settled banner stays under the takeover")
    }

    private func reveal(_ element: XCUIElement, in app: XCUIApplication) {
        var swipes = 0
        while swipes < 10 {
            if element.exists && element.isHittable {
                let window = app.windows.firstMatch.frame
                if element.frame.midY > window.maxY - 120 {
                    app.swipeUp()
                    swipes += 1
                    continue
                }
                if element.frame.midY < window.minY + 120 {
                    app.swipeDown()
                    swipes += 1
                    continue
                }
                return
            }
            app.swipeUp()
            swipes += 1
        }
        XCTAssertTrue(element.isHittable, "\(element) should be reachable by scrolling")
    }

    private func waitForDisappearance(_ element: XCUIElement, timeout: TimeInterval = 5) -> Bool {
        let expectation = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: element)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }
}
