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

// A victory beat, mirroring the web celebration popup: a title and the server's numbers.
// Session complete, a jackpot or four-of-a-kind spin, a world unseal and the world crest
// claim all share it.
data class CelebrationBeat(
    val title: String,
    val parts: List<String>
)

data class SpinWin(
    val count: Int,
    val symbol: String,
    val payout: Int
)

object CelebrationBeats {
    private val SYMBOL_LABELS =
        mapOf(
            "diamond" to "diamond",
            "seven" to "seven",
            "bell" to "bell",
            "cherry" to "cherry",
            "lemon" to "lemon",
            "orange" to "orange",
            "a" to "ace",
            "k" to "king",
            "q" to "queen",
            "j" to "jack",
            "ten" to "ten"
        )

    fun focusComplete(
        xp: Int,
        coins: Int,
        tickets: Int
    ) = CelebrationBeat("Timed session complete!", listOf("+$xp XP", "+$coins study coins", "+$tickets tickets"))

    fun spin(
        payout: Int,
        wins: List<SpinWin>,
        glyphs: Map<String, String>? = null
    ): CelebrationBeat? {
        val best = wins.filter { it.count >= 4 }.maxWithOrNull(compareBy<SpinWin>({ it.count }, { it.payout })) ?: return null
        val label = glyphs?.get(best.symbol) ?: SYMBOL_LABELS[best.symbol] ?: best.symbol
        return CelebrationBeat(
            if (best.count >= 5) "JACKPOT!" else "Four of a kind!",
            listOf("+$payout arcade coins", "${best.count}× $label")
        )
    }

    fun worldUnseal(
        previousCredits: Double,
        credits: Double
    ): CelebrationBeat? {
        val opened = (1..5).filter { previousCredits < it * 3 && credits >= it * 3 }.map { Worlds.names[it] }
        if (opened.isEmpty()) return null
        if (opened.size == 1) {
            val shown = if (credits % 1.0 == 0.0) credits.toInt().toString() else credits.toString()
            return CelebrationBeat("A new region unsealed!", listOf(opened[0], "$shown verified credits"))
        }
        return CelebrationBeat("${opened.size} new regions unsealed!", opened)
    }

    fun crest(
        worldName: String,
        tickets: Int
    ) = CelebrationBeat("World crest earned!", listOf("$worldName crest", "+$tickets tickets"))

    fun vaultJackpot(totalCoins: Int) = CelebrationBeat("VAULT JACKPOT!", listOf("+$totalCoins arcade coins", "The pot refills from unspent allowance"))

    fun arcadeLevel(
        level: Int,
        giftCoins: Int
    ) = CelebrationBeat("ARCADE LEVEL $level", listOf("+$giftCoins arcade coins", "The machine levels with you"))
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
