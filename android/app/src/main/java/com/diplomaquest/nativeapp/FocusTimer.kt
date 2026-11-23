package com.diplomaquest.nativeapp

enum class FocusPreset(
    val label: String,
    val minutes: Int,
    val serverPreset: String,
    val xpReward: Long,
    val coinReward: Long,
    val spinReward: Long
) {
    SPRINT_15("15m Sprint", 15, "sprint", 20L, 6L, 6L),
    CLASSIC_25("25m Classic", 25, "classic", 30L, 10L, 10L),
    DEEP_45("45m Deep", 45, "deep", 55L, 14L, 15L);

    val durationMs: Long
        get() = minutes * 60_000L
}

enum class FocusPhase {
    IDLE,
    FOCUS_RUNNING,
    FOCUS_PAUSED,
    SAVING,
    BREAK_RUNNING,
    BREAK_PAUSED
}

data class FocusTimerState(
    val preset: FocusPreset = FocusPreset.CLASSIC_25,
    val phase: FocusPhase = FocusPhase.IDLE,
    val selectedCourseId: String = "",
    val remainingMs: Long = FocusPreset.CLASSIC_25.durationMs,
    val totalPhaseMs: Long = FocusPreset.CLASSIC_25.durationMs,
    val elapsedStudyMs: Long = 0L,
    val completedPomodoros: Int = 0
) {
    val isFocusActive: Boolean
        get() = phase == FocusPhase.FOCUS_RUNNING || phase == FocusPhase.FOCUS_PAUSED

    val isBreakActive: Boolean
        get() = phase == FocusPhase.BREAK_RUNNING || phase == FocusPhase.BREAK_PAUSED

    val isRunning: Boolean
        get() = phase == FocusPhase.FOCUS_RUNNING || phase == FocusPhase.BREAK_RUNNING

    val isPaused: Boolean
        get() = phase == FocusPhase.FOCUS_PAUSED || phase == FocusPhase.BREAK_PAUSED

    val progressFraction: Float
        get() {
            val total = totalPhaseMs.coerceAtLeast(1L).toFloat()
            return (1f - remainingMs.coerceIn(0L, totalPhaseMs).toFloat() / total).coerceIn(0f, 1f)
        }

    val formattedRemaining: String
        get() = FocusTimerCalculator.formatDuration(remainingMs)

    val formattedElapsedStudy: String
        get() = FocusTimerCalculator.formatDuration(elapsedStudyMs)
}

object FocusTimerCalculator {
    const val BREAK_DURATION_MS: Long = 5 * 60_000L

    fun formatDuration(ms: Long): String {
        val totalSeconds = (ms.coerceAtLeast(0L) + 999L) / 1000L
        val minutes = totalSeconds / 60L
        val seconds = totalSeconds % 60L
        return "%02d:%02d".format(minutes, seconds)
    }

    fun computeElapsedMs(
        accumulatedMs: Long,
        segmentStartMs: Long?,
        nowMs: Long
    ): Long {
        val runningDelta = if (segmentStartMs != null) (nowMs - segmentStartMs).coerceAtLeast(0L) else 0L
        return accumulatedMs.coerceAtLeast(0L) + runningDelta
    }

    fun computeRemainingMs(
        totalDurationMs: Long,
        accumulatedMs: Long,
        segmentStartMs: Long?,
        nowMs: Long
    ): Long {
        val elapsed = computeElapsedMs(accumulatedMs, segmentStartMs, nowMs)
        return (totalDurationMs.coerceAtLeast(0L) - elapsed).coerceAtLeast(0L)
    }
}
