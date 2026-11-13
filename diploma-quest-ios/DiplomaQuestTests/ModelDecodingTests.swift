import XCTest
@testable import DiplomaQuest

final class ModelDecodingTests: XCTestCase {
    func testSignedOutBootstrap() throws {
        let state = try JSONDecoder().decode(AppState.self, from: Data(#"{"initialized":true,"authenticated":false}"#.utf8))
        XCTAssertEqual(state.initialized, true)
        XCTAssertEqual(state.authenticated, false)
        XCTAssertNil(state.player)
        XCTAssertNil(state.curriculum)
    }

    func testPlayerBootstrapPreservesServerBalancesAndSnakeCaseFields() throws {
        let json = #"""
        {"initialized":true,"authenticated":true,"user":{"role":"player","username":"tailer"},
         "player":{"id":"p1","name":"PLAYER_NAME_PLACEHOLDER","avatar":"elephant","xp":550,"coins":50,
                   "fundedCents":1000,"regularFunded":true,"milestoneReserveCents":1000,
                   "mysteryReserveCents":500,"verified":["HS002"],"credits":0.5},
         "curriculum":[{"id":"HS002","code":"HS002","name":"Study Skills","credits":0.5,
                         "modules":[{"name":"Start","learn":"Read","mastery":"Practice"}]}],
         "evidence":[{"id":"e1","course_id":"HS002","status":"completed","grade":null,
                      "source":"portal_screenshot","filename":"e1.png","state":"accepted",
                      "reviewer":"master","reviewed_at":"2026-11-13","created":"2026-11-12"}],
         "claims":[{"id":"c1","reward_id":"treat","coins":10,"amount_cents":100,"fulfilled":0,"created":"2026-11-13"}]}
        """#
        let state = try JSONDecoder().decode(AppState.self, from: Data(json.utf8))
        XCTAssertEqual(state.player?.xp, 550)
        XCTAssertEqual(state.player?.coins, 50)
        XCTAssertEqual(state.player?.credits, 0.5)
        XCTAssertEqual(state.player?.verified, ["HS002"])
        XCTAssertEqual(state.user?.isMaster, false)
        XCTAssertEqual(state.curriculum?.first?.modules.first?.mastery, "Practice")
        XCTAssertEqual(state.evidence?.first?.course_id, "HS002")
        XCTAssertNil(state.evidence?.first?.grade)
        XCTAssertEqual(state.claims?.first?.amount_cents, 100)
    }

    func testMissingAuthoritativeBalanceFailsDecoding() {
        XCTAssertThrowsError(try JSONDecoder().decode(Player.self, from: Data(#"{"id":"p1","name":"PLAYER_NAME_PLACEHOLDER"}"#.utf8)))
    }
}
