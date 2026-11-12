import XCTest
@testable import DiplomaQuest

final class QuestAPITests: XCTestCase {
    func testHTTPSOriginBuildsAPIPath() throws {
        let url = try QuestAPI.apiURL(serverURL: "https://quest.example.com", path: "bootstrap", environment: [:])
        XCTAssertEqual(url.absoluteString, "https://quest.example.com/api/bootstrap")
    }

    func testTrailingSlashOriginIsAccepted() throws {
        let url = try QuestAPI.apiURL(serverURL: "https://quest.example.com/", path: "state", environment: [:])
        XCTAssertEqual(url.absoluteString, "https://quest.example.com/api/state")
    }

    func testOriginWithPathIsRejected() {
        XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: "https://quest.example.com/app", path: "bootstrap", environment: [:]))
    }

    func testCredentialsAndQueryAreRejected() {
        XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: "https://user:pass@quest.example.com", path: "bootstrap", environment: [:]))
        XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: "https://quest.example.com?x=1", path: "bootstrap", environment: [:]))
    }

    func testPlainHTTPIsRejectedOutsideSimulator() {
        XCTAssertThrowsError(try QuestAPI.apiURL(serverURL: "http://127.0.0.1:3000", path: "bootstrap", environment: [:]))
    }

    func testPlainHTTPLoopbackIsAllowedInSimulator() throws {
        let url = try QuestAPI.apiURL(
            serverURL: "http://127.0.0.1:3000",
            path: "bootstrap",
            environment: ["SIMULATOR_DEVICE_NAME": "iPhone 16"]
        )
        XCTAssertEqual(url.absoluteString, "http://127.0.0.1:3000/api/bootstrap")
    }
}
