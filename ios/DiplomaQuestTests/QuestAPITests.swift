import XCTest
@testable import DiplomaQuest

final class QuestAPITests: XCTestCase {
    func testHTTPSOriginsAndNestedAPIPath() throws {
        for origin in ["https://quest.example.com", " https://quest.example.com/\n"] {
            XCTAssertEqual(try QuestAPI.apiURL(serverURL: origin, path: "evidence/123/file").absoluteString,
                           "https://quest.example.com/api/evidence/123/file")
        }
        XCTAssertEqual(try QuestAPI.apiURL(serverURL: "https://localhost:3443", path: "bootstrap").port, 3443)
    }

    func testRejectsNonOrigins() {
        for origin in ["", "quest.example.com", "ftp://quest.example.com", "https://user@quest.example.com",
                       "https://user:secret@quest.example.com", "https://quest.example.com/app",
                       "https://quest.example.com/?query=1", "https://quest.example.com/#fragment"] {
            XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: origin, path: "bootstrap"), origin)
        }
    }

    func testHTTPRequiresSimulatorAndExactLoopbackHost() throws {
        for origin in ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"] {
            XCTAssertNoThrow(try QuestAPI.apiURL(serverURL: origin, path: "bootstrap", allowSimulatorHTTP: true), origin)
            XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: origin, path: "bootstrap"), origin)
        }
        for origin in ["http://quest.example.com", "http://localhost.example.com", "http://192.168.1.2"] {
            XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: origin, path: "bootstrap", allowSimulatorHTTP: true), origin)
        }
    }

    func testDeviceDefaultIsTheDeployedHTTPSOrigin() throws {
        XCTAssertEqual(QuestAPI.defaultServerURL(simulator: true), "http://127.0.0.1:3000")
        XCTAssertEqual(QuestAPI.defaultServerURL(simulator: false), "https://quest.pixelthis.app")
        // A sideloaded build opens on the default, so it has to pass the app's own origin check.
        XCTAssertNoThrow(try QuestAPI.apiURL(serverURL: QuestAPI.defaultServerURL(simulator: false), path: "bootstrap"))
    }
}
