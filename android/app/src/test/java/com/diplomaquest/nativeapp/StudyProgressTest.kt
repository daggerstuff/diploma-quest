package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StudyProgressTest {
    @Test fun progressionRanksAndLevelBoundaries() {
        val level1 = CharacterProgression.computeState(0L)
        assertEquals(1L, level1.level)
        assertEquals("Apprentice Scholar", level1.rankTitle)
        assertEquals(0f, level1.progressFraction, 0.001f)

        val level3 = CharacterProgression.computeState(600L)
        assertEquals(3L, level3.level)
        assertEquals("Trailblazer", level3.rankTitle)
        assertEquals(0L, level3.xpIntoLevel)

        val level15 = CharacterProgression.computeState(CharacterProgression.MAX_XP)
        assertEquals(CharacterProgression.MAX_LEVEL, level15.level)
        assertEquals("Diploma Grandmaster", level15.rankTitle)
    }

    @Test fun sessionXpCanCrossLevel() {
        val outcome = CharacterProgression.applyStudySessionXp(290L, 20L, "focus", 7L)
        assertTrue(outcome.didLevelUp)
        assertTrue(outcome.didRankUp.not())
        assertEquals(2L, outcome.updatedState.level)
        assertEquals(10L, outcome.updatedState.xpIntoLevel)
        assertEquals(7L, outcome.coinsGained)
    }

    @Test fun timerFormattingRoundsUpToWholeSeconds() {
        assertEquals("25:00", FocusTimerCalculator.formatDuration(25L * 60_000L))
        assertEquals("00:00", FocusTimerCalculator.formatDuration(0L))
        assertEquals("00:01", FocusTimerCalculator.formatDuration(1L))
    }

    @Test fun pauseResumeAccountingKeepsRemainingTimeStable() {
        val total = FocusPreset.CLASSIC_25.durationMs
        val elapsedBeforePause = FocusTimerCalculator.computeElapsedMs(0L, 1_000L, 61_000L)
        assertEquals(60_000L, elapsedBeforePause)
        val remainingAfterPause = FocusTimerCalculator.computeRemainingMs(total, elapsedBeforePause, null, 61_000L)
        assertEquals(total - 60_000L, remainingAfterPause)
        val elapsedAfterResume = FocusTimerCalculator.computeElapsedMs(elapsedBeforePause, 120_000L, 150_000L)
        assertEquals(90_000L, elapsedAfterResume)
        val remainingAfterResume = FocusTimerCalculator.computeRemainingMs(total, elapsedBeforePause, 120_000L, 150_000L)
        assertEquals(total - 90_000L, remainingAfterResume)
    }

    @Test fun focusStateClassifiesPhases() {
        val idle = FocusTimerState()
        assertTrue(idle.isFocusActive.not())
        assertTrue(idle.isRunning.not())
        assertEquals("25:00", idle.formattedRemaining)

        val running = idle.copy(phase = FocusPhase.FOCUS_RUNNING, remainingMs = 1_000L)
        assertTrue(running.isFocusActive)
        assertTrue(running.isRunning)
        assertEquals("00:01", running.formattedRemaining)

        val paused = running.copy(phase = FocusPhase.FOCUS_PAUSED)
        assertTrue(paused.isPaused)
        assertFalse(paused.isRunning)

        val breakState = running.copy(phase = FocusPhase.BREAK_RUNNING, totalPhaseMs = FocusTimerCalculator.BREAK_DURATION_MS)
        assertTrue(breakState.isBreakActive)
        assertTrue(breakState.isRunning)
    }

    @Test fun victoryBeatsFormatServerNumbers() {
        val focus = CelebrationBeats.focusComplete(xp = 30, coins = 20, tickets = 2)
        assertEquals("Timed session complete!", focus.title)
        assertEquals(listOf("+30 XP", "+20 study coins", "+2 tickets"), focus.parts)

        val jackpot = CelebrationBeats.spin(540, listOf(SpinWin(3, "j", 40), SpinWin(5, "j", 500)))
        assertEquals("JACKPOT!", jackpot?.title)
        assertEquals(listOf("+540 arcade coins", "5× jack"), jackpot?.parts)
        val four = CelebrationBeats.spin(200, listOf(SpinWin(4, "j", 100)))
        assertEquals("Four of a kind!", four?.title)
        assertEquals(listOf("+200 arcade coins", "4× jack"), four?.parts)
        assertNull(CelebrationBeats.spin(40, listOf(SpinWin(3, "j", 40))))

        assertNull(CelebrationBeats.worldUnseal(0.0, 2.0))
        val unseal = CelebrationBeats.worldUnseal(2.0, 3.0)
        assertEquals("A new region unsealed!", unseal?.title)
        assertEquals(listOf("Number Forge", "3 verified credits"), unseal?.parts)

        val crest = CelebrationBeats.crest("Wordsmith Citadel", 20)
        assertEquals("World crest earned!", crest.title)
        assertEquals(listOf("Wordsmith Citadel crest", "+20 tickets"), crest.parts)
    }

    @Test fun celebrationTiersFollowTheReceipt() {
        // docs/CELEBRATION.md: T3 jackpot/5-kind, T2 4-kind or >=25x bet, T1 any win.
        assertEquals(
            ArcadeWinTier.T3,
            CelebrationBeats.spinTier(jackpotPaid = 590, wins = emptyList(), payout = 40, ticketsWon = 0, totalBet = 20)
        )
        assertEquals(
            ArcadeWinTier.T3,
            CelebrationBeats.spinTier(0, listOf(SpinWin(5, "j", 500)), 500, 0, 20)
        )
        assertEquals(
            ArcadeWinTier.T2,
            CelebrationBeats.spinTier(0, listOf(SpinWin(4, "j", 200)), 200, 0, 20)
        )
        assertEquals(
            ArcadeWinTier.T2,
            CelebrationBeats.spinTier(0, listOf(SpinWin(3, "j", 500)), 500, 0, 20)
        )
        assertEquals(
            ArcadeWinTier.T1,
            CelebrationBeats.spinTier(0, listOf(SpinWin(3, "j", 40)), 40, 0, 20)
        )
        assertEquals(
            ArcadeWinTier.T1,
            CelebrationBeats.spinTier(0, emptyList(), 0, 10, 20)
        )
        assertEquals(
            ArcadeWinTier.T0,
            CelebrationBeats.spinTier(0, emptyList(), 0, 0, 20)
        )
    }

    @Test fun anticipationFollowsPaylineAgreementOnReelsZeroToThree() {
        // docs/CELEBRATION.md: reels 0-3 of an active payline agreeing means reel 4
        // decides the line; wilds count as either symbol.
        val paylines = listOf(listOf(0, 0, 0, 0, 0), listOf(1, 1, 1, 1, 1))
        val agreed =
            listOf(
                listOf("j", "q", "k"),
                listOf("j", "q", "k"),
                listOf("j", "q", "k"),
                listOf("j", "q", "k"),
                listOf("x", "y", "z")
            )
        assertTrue(CelebrationBeats.lastReelMattered(0, 0, agreed, paylines, 20, "wild", "star"))
        val wildAgreed =
            listOf(
                listOf("wild", "q", "k"),
                listOf("j", "q", "k"),
                listOf("wild", "q", "k"),
                listOf("j", "q", "k"),
                listOf("x", "y", "z")
            )
        assertTrue(CelebrationBeats.lastReelMattered(0, 0, wildAgreed, paylines, 20, "wild", "star"))
        val split =
            listOf(
                listOf("j", "q", "k"),
                listOf("b", "x", "k"),
                listOf("j", "q", "k"),
                listOf("j", "q", "k"),
                listOf("x", "y", "z")
            )
        assertFalse(CelebrationBeats.lastReelMattered(0, 0, split, paylines, 20, "wild", "star"))
        val scatter =
            listOf(
                listOf("star", "q", "k"),
                listOf("star", "x", "k"),
                listOf("star", "q", "k"),
                listOf("star", "x", "k"),
                listOf("x", "y", "z")
            )
        assertFalse(CelebrationBeats.lastReelMattered(0, 0, scatter, paylines, 20, "wild", "star"))
        val blank =
            listOf(
                listOf("j", "q", "k"),
                listOf(null, "x", "k"),
                listOf("j", "q", "k"),
                listOf("j", "q", "k"),
                listOf("x", "y", "z")
            )
        assertFalse(CelebrationBeats.lastReelMattered(0, 0, blank, paylines, 20, "wild", "star"))
        // Scatter and jackpot receipts always qualify.
        assertTrue(CelebrationBeats.lastReelMattered(0, 3, split, paylines, 20, "wild", "star"))
        assertTrue(CelebrationBeats.lastReelMattered(50, 0, split, paylines, 20, "wild", "star"))
    }

    @Test fun t3TakeoverKeepsLevelUpAndFiveOfAKind() {
        val jackpot = CelebrationBeats.t3Takeover(590, 40, emptyList(), levelUpLevel = 3, levelUpGift = 25)
        assertEquals("VAULT JACKPOT!", jackpot?.title)
        assertEquals(listOf("+630 arcade coins", "Arcade level 3 · +25 coins"), jackpot?.parts)
        val five = CelebrationBeats.t3Takeover(0, 500, listOf(SpinWin(5, "j", 500)), mapOf("j" to "jack"))
        assertEquals("JACKPOT!", five?.title)
        assertEquals(listOf("+500 arcade coins", "5× jack"), five?.parts)
        assertNull(CelebrationBeats.t3Takeover(0, 40, listOf(SpinWin(4, "j", 40))))
    }
}
