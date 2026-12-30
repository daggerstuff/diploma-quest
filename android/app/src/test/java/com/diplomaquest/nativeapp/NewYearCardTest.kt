package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test

class NewYearCardTest {
    private val target = "2027-01-01T05:00:00.000Z"
    private val targetMs = 1_798_779_600_000L

    @Test fun countdownReadsTheFractionalServerTarget() {
        assertEquals("2d 12:00:00", newYearCountdownText(target, targetMs - (2 * 86_400_000L + 12 * 3_600_000L)))
        assertEquals("0d 00:00:01", newYearCountdownText(target, targetMs - 1_000L))
    }

    @Test fun countdownSaysTheNewYearIsHereAtAndAfterMidnight() {
        assertEquals("The new year is here", newYearCountdownText(target, targetMs))
        assertEquals("The new year is here", newYearCountdownText(target, targetMs + 60_000L))
        assertEquals("The new year is here", newYearCountdownText("not a date", targetMs))
    }

    @Test fun homeSubtitleFollowsTheServerGreeting() {
        assertEquals("New Year's Eve, Tay! One small promise for the year ahead.", newYearHomeSubtitle("New Year's Eve, Tay!"))
        assertEquals("Happy New Year, Tay! One small promise for the year ahead.", newYearHomeSubtitle("Happy New Year, Tay!"))
        assertEquals("New Year's Eve, Tay! One small promise for the year ahead.", newYearHomeSubtitle(""))
        assertEquals("New Year's Eve, Tay! One small promise for the year ahead.", newYearHomeSubtitle(null))
    }
}
