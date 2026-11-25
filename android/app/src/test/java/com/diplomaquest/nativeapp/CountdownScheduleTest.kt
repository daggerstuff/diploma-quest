package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

class CountdownScheduleTest {
    private val newYork = ZoneId.of("America/New_York")

    @Test fun nextWakeFollowsTheStoredZone() {
        val now = Instant.parse("2027-05-15T18:00:00Z")
        assertEquals(Instant.parse("2027-05-16T04:00:00Z"), CountdownSchedule.nextMidnight(newYork, now))
        assertEquals(
            Instant.parse("2027-05-16T15:00:00Z"),
            CountdownSchedule.nextMidnight(ZoneId.of("Asia/Tokyo"), now)
        )
    }

    @Test fun nextWakeStopsAtTheTargetInstant() {
        val now = Instant.parse("2027-05-15T18:00:00Z")
        val target = Instant.parse("2027-05-15T21:00:00Z")
        assertEquals(target, CountdownSchedule.nextWake(newYork, target, now))
    }

    @Test fun nextWakeFallsBackToMidnightOnceTheTargetPasses() {
        val target = Instant.parse("2027-05-15T21:00:00Z")
        assertEquals(
            Instant.parse("2027-05-16T04:00:00Z"),
            CountdownSchedule.nextWake(newYork, target, Instant.parse("2027-05-15T22:00:00Z"))
        )
    }

    @Test fun nextWakeIgnoresATargetPastMidnight() {
        assertEquals(
            Instant.parse("2027-05-16T04:00:00Z"),
            CountdownSchedule.nextWake(
                newYork,
                Instant.parse("2027-05-20T15:00:00Z"),
                Instant.parse("2027-05-15T18:00:00Z")
            )
        )
    }

    @Test fun nextWakeCrossesTheDaylightSavingShift() {
        assertEquals(
            Instant.parse("2027-03-14T05:00:00Z"),
            CountdownSchedule.nextMidnight(newYork, Instant.parse("2027-03-13T20:00:00Z"))
        )
    }
}
