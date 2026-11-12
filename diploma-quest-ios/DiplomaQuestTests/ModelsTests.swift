import XCTest
@testable import DiplomaQuest

final class ModelsTests: XCTestCase {
    func testBootstrapDecodesSnakeCasePayload() throws {
        let json = #"""
        {
          "initialized": true,
          "authenticated": true,
          "user": {"role": "master", "username": "tay"},
          "player": {"id": "p1", "name": "PLAYER_NAME_PLACEHOLDER", "avatar": "ellie", "xp": 120, "coins": 30,
                     "fundedCents": 5000, "regularFunded": true, "milestoneReserveCents": 0,
                     "mysteryReserveCents": 0, "verified": ["CS101"], "credits": 3.5},
          "curriculum": [{"id": "c1", "code": "CS101", "name": "Intro", "credits": 3,
                          "modules": [{"name": "M1", "learn": "L", "mastery": "M"}]}],
          "evidence": [{"id": "e1", "course_id": "CS101", "status": "pending", "grade": "A",
                        "source": "csv", "filename": null, "state": "staged", "reviewer": null,
                        "reviewed_at": null, "created": "2026-01-01"}]
        }
        """#.data(using: .utf8)!
        let state = try JSONDecoder().decode(AppState.self, from: json)
        XCTAssertEqual(state.player?.xp, 120)
        XCTAssertEqual(state.player?.credits, 3.5)
        XCTAssertEqual(state.player?.verified, ["CS101"])
        XCTAssertEqual(state.curriculum?.first?.modules.first?.mastery, "M")
        XCTAssertEqual(state.evidence?.first?.course_id, "CS101")
        XCTAssertTrue(state.user?.isMaster == true)
    }

    func testPlayerRequiresEveryServerField() {
        let json = #"{"id":"p1"}"#.data(using: .utf8)!
        XCTAssertThrowsError(try JSONDecoder().decode(Player.self, from: json))
    }
}
