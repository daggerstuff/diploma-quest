package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FocusPersistenceTest {
    private val minute = 60_000L

    private fun snapshot(
        phase: FocusPhase = FocusPhase.FOCUS_RUNNING,
        totalPhaseMs: Long = 25 * minute,
        remainingMs: Long = 20 * minute,
        accumulatedMs: Long = 5 * minute,
        segmentStartElapsedMs: Long? = 1_000_000L,
        savedAtWallMs: Long = 1_700_000_000_000L
    ) = FocusSnapshot(
        sessionId = "focus-session-abc",
        preset = FocusPreset.CLASSIC_25,
        phase = phase,
        selectedCourseId = "MATH-101",
        totalPhaseMs = totalPhaseMs,
        remainingMs = remainingMs,
        accumulatedMs = accumulatedMs,
        segmentStartElapsedMs = segmentStartElapsedMs,
        elapsedStudyMs = 5 * minute,
        completedPomodoros = 2,
        savedAtWallMs = savedAtWallMs
    )

    @Test
    fun encodeDecodeKeepsEveryField() {
        val original = snapshot()
        val restored = FocusPersistence.decode(FocusPersistence.encode(original))
        assertEquals(original, restored)
    }

    @Test
    fun decodeRejectsUnknownOrTruncatedRecords() {
        assertNull(FocusPersistence.decode(""))
        assertNull(FocusPersistence.decode("not-a-focus-record"))
        val missing =
            FocusPersistence
                .encode(snapshot())
                .lines()
                .dropLast(1)
                .joinToString("\n")
        assertNull(FocusPersistence.decode(missing))
        val unknownPhase = FocusPersistence.encode(snapshot()).replace("phase=FOCUS_RUNNING", "phase=TELEPORTING")
        assertNull(FocusPersistence.decode(unknownPhase))
    }

    @Test
    fun runningBlockKeepsConsumingElapsedRealtime() {
        val restored = snapshot(accumulatedMs = 5 * minute, segmentStartElapsedMs = 1_000_000L)
        val remaining = FocusPersistence.remainingAfterRestore(restored, nowElapsedMs = 1_060_000L, nowWallMs = 9_999_999_999L)
        assertEquals(19 * minute, remaining)
    }

    @Test
    fun pausedBlockDoesNotConsumeTime() {
        val paused = snapshot(phase = FocusPhase.FOCUS_PAUSED, accumulatedMs = 5 * minute, segmentStartElapsedMs = null)
        val remaining = FocusPersistence.remainingAfterRestore(paused, nowElapsedMs = 9_000_000L, nowWallMs = 9_999_999_999L)
        assertEquals(20 * minute, remaining)
    }

    @Test
    fun rebootFallsBackToWallClock() {
        val restored = snapshot(accumulatedMs = 5 * minute, segmentStartElapsedMs = 1_000_000L, savedAtWallMs = 1_700_000_000_000L)
        val remaining =
            FocusPersistence.remainingAfterRestore(
                restored,
                nowElapsedMs = 30_000L,
                nowWallMs = 1_700_000_120_000L
            )
        assertEquals(18 * minute, remaining)
    }

    @Test
    fun backwardsClockCannotShrinkTheBlock() {
        val restored = snapshot(accumulatedMs = 5 * minute, segmentStartElapsedMs = 1_000_000L, savedAtWallMs = 1_700_000_000_000L)
        val remaining =
            FocusPersistence.remainingAfterRestore(
                restored,
                nowElapsedMs = 10_000L,
                nowWallMs = 1_600_000_000_000L
            )
        assertEquals(20 * minute, remaining)
    }

    @Test
    fun expiredBlockClampsToZero() {
        val restored = snapshot(accumulatedMs = 5 * minute, segmentStartElapsedMs = 1_000_000L)
        val remaining = FocusPersistence.remainingAfterRestore(restored, nowElapsedMs = 99_000_000L, nowWallMs = 1_700_000_000_000L)
        assertEquals(0L, remaining)
    }

    @Test
    fun snapshotIsStaleAfterADay() {
        val restored = snapshot(savedAtWallMs = 1_700_000_000_000L)
        assertFalse(FocusPersistence.isStale(restored, 1_700_000_000_000L + FocusPersistence.STALE_AFTER_MS))
        assertTrue(FocusPersistence.isStale(restored, 1_700_000_000_000L + FocusPersistence.STALE_AFTER_MS + 1))
    }
}
