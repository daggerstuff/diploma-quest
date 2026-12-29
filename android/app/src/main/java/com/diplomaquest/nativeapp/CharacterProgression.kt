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

// Celebration tiers mirror the web client (docs/CELEBRATION.md): the server receipt
// stays authoritative; the tier only chooses how loudly the machine celebrates.
enum class ArcadeWinTier { T0, T1, T2, T3 }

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

    // T3: the Vault Jackpot or any 5-of-a-kind. T2: a 4-kind or ≥25× the total bet.
    // T1: any payout or scatter tickets. T0: nothing to celebrate.
    fun spinTier(
        jackpotPaid: Int,
        wins: List<SpinWin>,
        payout: Int,
        ticketsWon: Int,
        totalBet: Int
    ): ArcadeWinTier =
        when {
            jackpotPaid > 0 || wins.any { it.count >= 5 } -> ArcadeWinTier.T3
            wins.any { it.count >= 4 } || payout >= 25 * totalBet.coerceAtLeast(1) -> ArcadeWinTier.T2
            payout > 0 || ticketsWon > 0 -> ArcadeWinTier.T1
            else -> ArcadeWinTier.T0
        }

    // The last reel mattered when reels 0-3 of an active payline already agree on
    // one paying symbol — wilds count as either — so reel 4 decides whether the
    // line completes (docs/CELEBRATION.md). The outcome is fixed server-side;
    // this only slows the reveal, never engineers a near miss. Scatter and
    // jackpot receipts always qualify.
    fun lastReelMattered(
        jackpotPaid: Int,
        scatters: Int,
        reels: List<List<String?>>,
        paylines: List<List<Int>>,
        lines: Int,
        wild: String,
        scatter: String
    ): Boolean {
        if (jackpotPaid > 0 || scatters >= 3) return true
        if (reels.size < 4 || paylines.isEmpty()) return false
        val active = minOf(lines, paylines.size)
        for (i in 0 until active) {
            val pattern = paylines[i]
            if (pattern.size != 5) continue
            var base: String? = null
            var agree = true
            var seenWild = false
            for (reel in 0..3) {
                val sym = reels[reel].getOrNull(pattern[reel])
                if (sym == wild) {
                    seenWild = true
                    continue
                }
                if (sym == scatter) {
                    agree = false
                    break
                }
                if (sym == null) {
                    agree = false
                    break
                }
                if (base == null) {
                    base = sym
                } else if (sym != base) {
                    agree = false
                    break
                }
            }
            if (agree && (base != null || seenWild)) return true
        }
        return false
    }

    // T3 takeover (docs/CELEBRATION.md): the Vault Jackpot or a 5-of-a-kind gets
    // its own dismissible modal with the server's count-up total; a level-up rides
    // along instead of being dropped.
    fun t3Takeover(
        jackpotPaid: Int,
        payout: Int,
        wins: List<SpinWin>,
        glyphs: Map<String, String>? = null,
        levelUpLevel: Int? = null,
        levelUpGift: Int? = null
    ): CelebrationBeat? {
        val best = wins.filter { it.count >= 5 }.maxWithOrNull(compareBy<SpinWin>({ it.count }, { it.payout }))
        if (jackpotPaid <= 0 && best == null) return null
        val total = jackpotPaid + payout
        val title = if (jackpotPaid > 0) "VAULT JACKPOT!" else "JACKPOT!"
        val label = best?.let { glyphs?.get(it.symbol) ?: SYMBOL_LABELS[it.symbol] ?: it.symbol }
        val parts = mutableListOf("+$total arcade coins")
        when {
            levelUpLevel != null && levelUpGift != null -> parts.add("Arcade level $levelUpLevel · +$levelUpGift coins")
            best != null -> parts.add("${best.count}× $label")
            else -> parts.add("The pot refills from unspent allowance")
        }
        return CelebrationBeat(title, parts)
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
