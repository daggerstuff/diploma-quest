import XCTest
@testable import DiplomaQuest

final class CountdownPayloadTests: XCTestCase {
    private let zone = TimeZone(identifier: "America/New_York") ?? .gmt

    func testServerFractionalTargetParsesToTheSameInstantAsTheWholeSecondForm() {
        let fractional = CountdownCalendar.instant("2027-05-15T13:00:00.000Z")
        let whole = CountdownCalendar.instant("2027-05-15T13:00:00Z")
        XCTAssertEqual(fractional, whole)
        XCTAssertEqual(fractional, Date(timeIntervalSince1970: 1_810_386_000))
    }

    func testPayloadCarriesTheParsedTargetAndTheServerZone() {
        let payload = CountdownPayload(
            title: "GRADUATION DAY",
            target: "2027-05-15T13:00:00.000Z",
            targetDate: "2027-05-15",
            timeZone: "America/New_York",
            days: 171,
            hours: nil,
            minutes: nil,
            seconds: nil,
            reached: false,
            label: nil,
            clock: nil,
            dateLabel: "MAY 15, 2027 · 9:00 AM EDT"
        )
        XCTAssertEqual(payload.targetInstant, CountdownCalendar.instant("2027-05-15T13:00:00Z"))
        XCTAssertEqual(payload.zone, zone)
    }

    func testGarbageTargetsAreNilAndFallBackToTheProjectZone() {
        for text in ["", "   ", "not a date", "2027-05-15T13:00:00.000", "2027-05-15"] {
            XCTAssertNil(CountdownCalendar.instant(text), text)
        }
        let payload = CountdownPayload(
            title: nil,
            target: "not a date",
            targetDate: nil,
            timeZone: nil,
            days: nil,
            hours: nil,
            minutes: nil,
            seconds: nil,
            reached: nil,
            label: nil,
            clock: nil,
            dateLabel: nil
        )
        XCTAssertNil(payload.targetInstant)
        XCTAssertEqual(payload.zone, CountdownCalendar.defaultZone)
    }

    func testDaysUntilCountsCalendarDaysAcrossSpringForward() {
        let saturday = Date(timeIntervalSince1970: 1_804_914_000)
        let sunday = Date(timeIntervalSince1970: 1_805_000_400)
        let monday = Date(timeIntervalSince1970: 1_805_083_200)
        XCTAssertEqual(CountdownCalendar.daysUntil(sunday, from: saturday, in: zone), 1)
        XCTAssertEqual(CountdownCalendar.daysUntil(monday, from: sunday, in: zone), 1)
        XCTAssertEqual(CountdownCalendar.daysUntil(monday, from: saturday, in: zone), 2)
        XCTAssertEqual(CountdownCalendar.daysUntil(saturday, from: sunday, in: zone), 0)
        XCTAssertEqual(CountdownCalendar.daysUntil(sunday, from: Date(timeIntervalSince1970: 1_805_025_600), in: zone), 0)
    }

    func testCanonicalKeyCollapsesSpellingsOfOneServer() {
        let key = ServerOrigin.canonicalKey("https://quest.pixelthis.app")
        XCTAssertEqual(ServerOrigin.canonicalKey("https://Quest.Pixelthis.App/"), key)
        XCTAssertEqual(ServerOrigin.canonicalKey("  https://quest.pixelthis.app/  "), key)
        XCTAssertEqual(ServerOrigin.canonicalKey("HTTPS://quest.pixelthis.app"), key)
        XCTAssertEqual(CountdownCache.key(for: "https://Quest.Pixelthis.App/"),
                       CountdownCache.key(for: "https://quest.pixelthis.app"))
    }

    func testCanonicalKeyKeepsDifferentOriginsApart() {
        let base = ServerOrigin.canonicalKey("https://quest.pixelthis.app")
        XCTAssertNotEqual(ServerOrigin.canonicalKey("https://lock.pixelthis.app"), base)
        XCTAssertNotEqual(ServerOrigin.canonicalKey("http://quest.pixelthis.app"), base)
        XCTAssertNotEqual(ServerOrigin.canonicalKey("https://quest.pixelthis.app:8443"), base)
        XCTAssertNotEqual(ServerOrigin.canonicalKey("http://127.0.0.1:3000"),
                          ServerOrigin.canonicalKey("http://127.0.0.1"))
        // A default port is the same origin, so it must not fork a second entry.
        XCTAssertEqual(ServerOrigin.canonicalKey("https://quest.pixelthis.app:443"), base)
        XCTAssertEqual(ServerOrigin.canonicalKey("http://quest.pixelthis.app:80"),
                       ServerOrigin.canonicalKey("http://quest.pixelthis.app"))
    }

    func testCountdownCacheReFilesARawSpellingEntryUnderTheCanonicalKey() throws {
        let store = try XCTUnwrap(ServerOrigin.sharedStore())
        let legacy = "https://quest.pixelthis.app/"
        // The key an earlier build wrote: the configured string, unprefixed by canonicalisation.
        let legacyKey = "dq.countdown.cache." + legacy
        let canonicalKey = CountdownCache.key(for: legacy)
        defer {
            store.removeObject(forKey: legacyKey)
            store.removeObject(forKey: canonicalKey)
        }
        store.removeObject(forKey: legacyKey)
        store.removeObject(forKey: canonicalKey)
        let payload = CountdownPayload(
            title: "GRADUATION DAY",
            target: "2027-05-15T13:00:00.000Z",
            targetDate: "2027-05-15",
            timeZone: "America/New_York",
            days: 171,
            hours: nil,
            minutes: nil,
            seconds: nil,
            reached: false,
            label: nil,
            clock: nil,
            dateLabel: "MAY 15, 2027 · 9:00 AM EDT"
        )
        try store.set(JSONEncoder().encode(payload), forKey: legacyKey)
        let loaded = CountdownCache.load(for: legacy)
        XCTAssertEqual(loaded?.days, 171)
        XCTAssertNotNil(store.data(forKey: canonicalKey))
        XCTAssertNil(store.data(forKey: legacyKey))
    }

    func testNextMidnightLandsOnTheRolloverAcrossSpringForward() {
        let evening = Date(timeIntervalSince1970: 1_804_998_600)
        let midnight = CountdownCalendar.nextMidnight(after: evening, in: zone)
        XCTAssertEqual(midnight, Date(timeIntervalSince1970: 1_805_000_400))
        let next = CountdownCalendar.nextMidnight(after: midnight, in: zone)
        XCTAssertEqual(next, Date(timeIntervalSince1970: 1_805_083_200))
        XCTAssertEqual(next.timeIntervalSince(midnight), 23 * 60 * 60)
    }
}
