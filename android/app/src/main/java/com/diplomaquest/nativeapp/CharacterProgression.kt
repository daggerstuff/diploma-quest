package com.diplomaquest.nativeapp

data class CharacterLevelState(
    val level: Long = 1L,
    val totalXp: Long = 0L,
    val xpIntoLevel: Long = 0L,
    val xpRequiredForNextLevel: Long = CharacterProgression.XP_PER_LEVEL,
    val xpRemainingToNextLevel: Long = CharacterProgression.XP_PER_LEVEL,
    val progressFraction: Float = 0f,
    val rankTitle: String = CharacterProgression.rankForLevel(1L)
)

data class StudySessionOutcome(
    val sessionKind: String,
    val xpGained: Long,
    val coinsGained: Long,
    val previousState: CharacterLevelState,
    val updatedState: CharacterLevelState
) {
    val levelsGained: Long
        get() = (updatedState.level - previousState.level).coerceAtLeast(0L)

    val didLevelUp: Boolean
        get() = levelsGained > 0L

    val didRankUp: Boolean
        get() = updatedState.rankTitle != previousState.rankTitle
}

// The session-complete celebration beat, mirroring the web popup: the server's payout
// numbers as /api/focus/complete returns them, formatted once for every client.
data class FocusCelebration(
    val xp: Int,
    val coins: Int,
    val tickets: Int
) {
    val parts: List<String>
        get() = listOf("+$xp XP", "+$coins study coins", "+$tickets tickets")
}

object CharacterProgression {
    const val XP_PER_LEVEL: Long = 300L
    const val MAX_XP: Long = 1_000_000L
    const val MAX_LEVEL: Long = 1_000L

    fun computeState(
        totalXp: Long,
        rank: String? = null
    ): CharacterLevelState {
        val clampedXp = totalXp.coerceIn(0L, MAX_XP)
        val rawLevel = clampedXp / XP_PER_LEVEL + 1L
        val level = rawLevel.coerceIn(1L, MAX_LEVEL)
        val xpIntoLevel = if (level >= MAX_LEVEL) XP_PER_LEVEL else clampedXp % XP_PER_LEVEL
        val xpRemaining = if (level >= MAX_LEVEL) 0L else XP_PER_LEVEL - xpIntoLevel
        val progressFraction = (xpIntoLevel.toFloat() / XP_PER_LEVEL.toFloat()).coerceIn(0f, 1f)
        return CharacterLevelState(
            level = level,
            totalXp = clampedXp,
            xpIntoLevel = xpIntoLevel,
            xpRequiredForNextLevel = XP_PER_LEVEL,
            xpRemainingToNextLevel = xpRemaining,
            progressFraction = progressFraction,
            rankTitle = rank?.takeIf { it.isNotBlank() } ?: rankForLevel(level)
        )
    }

    fun applyStudySessionXp(
        currentXp: Long,
        xpDelta: Long,
        sessionKind: String = "focus",
        coinsDelta: Long = 0L,
        rank: String? = null
    ): StudySessionOutcome {
        val safeDelta = xpDelta.coerceIn(0L, 1_000L)
        val previousState = computeState(currentXp, rank)
        val nextXp = (previousState.totalXp + safeDelta).coerceIn(0L, MAX_XP)
        val updatedState = computeState(nextXp, rank)
        return StudySessionOutcome(
            sessionKind = sessionKind,
            xpGained = safeDelta,
            coinsGained = coinsDelta.coerceIn(0L, 1_000L),
            previousState = previousState,
            updatedState = updatedState
        )
    }

    fun rankForLevel(level: Long): String =
        when {
            level >= 15L -> "Diploma Grandmaster"
            level >= 10L -> "Scholar Knight"
            level >= 6L -> "Lorekeeper"
            level >= 3L -> "Trailblazer"
            else -> "Apprentice Scholar"
        }

    fun computeBarSegments(
        state: CharacterLevelState,
        latestSessionXp: Long
    ): XpBarSegments {
        val totalFraction = state.progressFraction.coerceIn(0f, 1f)
        val required = state.xpRequiredForNextLevel.coerceAtLeast(1L).toFloat()
        val rawSessionFraction = latestSessionXp.coerceAtLeast(0L).toFloat() / required
        val sessionFraction = rawSessionFraction.coerceIn(0f, 1f).coerceAtMost(totalFraction)
        val baseFraction = (totalFraction - sessionFraction).coerceAtLeast(0f)
        return XpBarSegments(
            baseFraction = baseFraction,
            sessionGainFraction = sessionFraction,
            totalFraction = totalFraction
        )
    }
}

data class XpBarSegments(
    val baseFraction: Float,
    val sessionGainFraction: Float,
    val totalFraction: Float
)
