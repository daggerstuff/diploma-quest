import XCTest
@testable import DiplomaQuest

// docs/CELEBRATION.md: the win tier and honest-anticipation rules are pure functions
// of the server receipt — these tests pin the contract the three clients share.
final class ArcadeCelebrationTests: XCTestCase {
    private let casinoJSON = #"""
    {"spins":3,"weekCoins":0,"week":"2026-W01","room":4000,"roomCap":4000,
     "betPerLine":1,"lines":20,"lastRound":null,"boss":null,"wallet":null,
     "gift":null,"cache":null,"offers":null,"jackpot":null,"freeRespins":0,
     "bonus":null,"machine":"ellies-slots","machines":[],"level":null}
    """#

    private func spin(
        payout: Int = 0,
        ticketsWon: Int = 0,
        jackpotPaid: Int? = nil,
        totalBet: Int = 20,
        wins: String = "[]",
        scatters: Int = 0,
        reels: String = "[]"
    ) throws -> CasinoSpinResult {
        let jackpot = jackpotPaid.map { #","jackpotPaid":\#($0)"# } ?? ""
        let json = """
        {"reels":\(reels),"wins":\(wins),"payout":\(payout),"scatters":\(scatters),
         "mode":"ticket","betPerLine":1,"lines":20,"totalBet":\(totalBet),
         "ticketsWon":\(ticketsWon),"tickets":2\(jackpot),"machine":"ellies-slots",
         "casino":\(casinoJSON)}
        """
        return try JSONDecoder().decode(CasinoSpinResult.self, from: Data(json.utf8))
    }

    func testWinTiersFollowTheReceipt() throws {
        XCTAssertEqual(try spin(payout: 40, jackpotPaid: 590).winTier, .t3)
        XCTAssertEqual(try spin(wins: #"[{"line":0,"symbol":"j","count":5,"payout":500,"cells":[]}]"#).winTier, .t3)
        XCTAssertEqual(try spin(wins: #"[{"line":0,"symbol":"j","count":4,"payout":200,"cells":[]}]"#).winTier, .t2)
        XCTAssertEqual(try spin(payout: 500, totalBet: 20).winTier, .t2)
        XCTAssertEqual(try spin(payout: 40).winTier, .t1)
        XCTAssertEqual(try spin(payout: 40, totalBet: 0).winTier, .t1)
        XCTAssertEqual(try spin(payout: 500, totalBet: 0).winTier, .t2)
        XCTAssertEqual(try spin(ticketsWon: 10).winTier, .t1)
        XCTAssertEqual(try spin().winTier, .t0)
    }

    func testAnticipationNeedsPaylineAgreementOnReelsZeroToThree() throws {
        let paylines = [[0, 0, 0, 0, 0], [1, 1, 1, 1, 1]]
        let agreed = #"[["j","q","k"],["j","q","k"],["j","q","k"],["j","q","k"],["x","y","z"]]"#
        let wild = #"[["wild","q","k"],["j","q","k"],["wild","q","k"],["j","q","k"],["x","y","z"]]"#
        let split = #"[["j","q","k"],["b","x","k"],["j","q","k"],["j","q","k"],["x","y","z"]]"#
        let scatter = #"[["star","q","k"],["star","x","k"],["star","q","k"],["star","x","k"],["x","y","z"]]"#
        XCTAssertTrue(try spin(reels: agreed).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
        XCTAssertTrue(try spin(reels: wild).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
        XCTAssertFalse(try spin(reels: split).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
        XCTAssertFalse(try spin(reels: scatter).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
        XCTAssertFalse(try spin(reels: agreed).lastReelMattered(paylines: nil, wild: "wild", scatter: "star", lines: 20))
        // Scatter and jackpot receipts always qualify.
        XCTAssertTrue(try spin(scatters: 3, reels: split).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
        XCTAssertTrue(try spin(jackpotPaid: 50, reels: split).lastReelMattered(paylines: paylines, wild: "wild", scatter: "star", lines: 20))
    }

    func testPersistedRoundDecodesTicketWinsForTheFeverFallback() throws {
        let json = #"{"reels":[],"wins":[],"payout":0,"scatters":3,"ticketsWon":10,"machine":"ellies-slots"}"#
        let round = try JSONDecoder().decode(HighRollerRound.self, from: Data(json.utf8))
        XCTAssertEqual(round.ticketsWon, 10)
    }
}
