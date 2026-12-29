import XCTest
@testable import DiplomaQuest

final class NewYearTests: XCTestCase {
    // The server serialises targetAt with milliseconds; the eve countdown must parse it or the
    // card falls through to "The new year is here" for the whole countdown phase.
    func testEveCountdownParsesTheServerTargetAt() throws {
        let json = Data(#"""
        {"active": true, "season": "newyear", "year": 2026, "day": "2026-12-29", "phase": "eve",
         "target": "2027-01-01T00:00:00-05:00", "targetAt": "2027-01-01T05:00:00.000Z", "promiseGoal": 12}
        """#.utf8)
        let status = try JSONDecoder().decode(NewYearStatus.self, from: json)
        let target = status.targetAt.flatMap { CountdownCalendar.instant($0) }
        XCTAssertEqual(target, Date(timeIntervalSince1970: 1_798_779_600))
        XCTAssertEqual(target, CountdownCalendar.instant("2027-01-01T05:00:00Z"))
    }

    func testClaimDecodesTheSettledNewYearStatus() throws {
        let json = Data(#"""
        {
          "ok": true,
          "prompt": "Name one small habit that would make tomorrow 1% easier.",
          "reward": {"xp": 20, "coins": 2, "label": "One clear intention"},
          "milestone": null,
          "newyear": {
            "active": true,
            "season": "newyear",
            "year": 2026,
            "day": "2026-12-29",
            "phase": "eve",
            "targetAt": "2027-01-01T05:00:00.000Z",
            "promise": {
              "day": "2026-12-29",
              "available": false,
              "claimed": true,
              "prompt": "Name one small habit that would make tomorrow 1% easier.",
              "reward": {"xp": 20, "coins": 2, "label": "One clear intention"},
              "opened": 1,
              "goal": 12,
              "bonusUnlocked": false
            }
          }
        }
        """#.utf8)
        let claim = try JSONDecoder().decode(NewYearClaim.self, from: json)
        XCTAssertEqual(claim.ok, true)
        XCTAssertEqual(claim.reward?.xp, 20)
        XCTAssertEqual(claim.newyear?.promise?.claimed, true)
        XCTAssertEqual(claim.newyear?.promise?.opened, 1)
        XCTAssertEqual(claim.newyear?.targetAt, "2027-01-01T05:00:00.000Z")
    }
}
