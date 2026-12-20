package com.diplomaquest.nativeapp

import org.json.JSONObject

internal enum class CampCondition(
    val caption: String,
    val cell: Int
) {
    INTACT("Intact camp", 0),
    DAMAGED("Damaged camp", 1),
    CRITICAL("Critical camp", 2),
    RUBBLE("Camp in ruins", 3)
}

internal data class ArcadeCamp(
    val index: Int,
    val name: String,
    val world: String,
    val hp: Int,
    val maxHp: Int,
    val bonus: Int
) {
    val condition: CampCondition get() =
        when {
            hp <= 0 -> CampCondition.RUBBLE
            hp * 3 <= maxHp -> CampCondition.CRITICAL
            hp < maxHp -> CampCondition.DAMAGED
            else -> CampCondition.INTACT
        }

    companion object {
        fun from(server: JSONObject) =
            ArcadeCamp(
                server.optInt("rivalIndex"),
                server.optString("rivalName", "Procrastination Station"),
                server.optString("rivalWorld", "Your next world"),
                server.optInt("rivalHp"),
                server.optInt("rivalMaxHp", 1).coerceAtLeast(1),
                server.optInt("rivalBonus")
            )
    }
}

internal data class ArcadeDig(
    val dug: Boolean,
    val awarded: Int? = null
)

internal data class ArcadeRaid(
    val spots: List<ArcadeDig>,
    val digs: Int,
    val complete: Boolean = false,
    val bank: Int = 0,
    val settled: Boolean = false,
    val trapped: Boolean = false,
    val scoutedHole: Int? = null
) {
    fun reveal(receipt: JSONObject): ArcadeRaid {
        val hole = receipt.optInt("hole", -1)
        if (hole !in spots.indices) return this
        val trap = receipt.optBoolean("trap")
        val done = receipt.optBoolean("done") || trap
        return copy(
            spots = spots.mapIndexed { index, spot -> if (index == hole) ArcadeDig(true, if (trap) null else receipt.optInt("loot")) else spot },
            digs = if (done) 3 else receipt.optJSONObject("casino")?.optJSONObject("raid")?.optInt("digs") ?: digs,
            complete = done,
            bank = if (trap) 0 else receipt.optInt("bank", bank),
            settled = trap,
            trapped = trap
        )
    }

    companion object {
        fun from(server: JSONObject?): ArcadeRaid? {
            val board = server ?: return null
            val holes = board.optJSONArray("holes") ?: return null
            val digs = board.optInt("digs")
            // The server only sends a raid board while its loot is unsettled.
            return ArcadeRaid(
                (0 until holes.length()).map { ArcadeDig(holes.optJSONObject(it)?.optBoolean("dug") == true) },
                digs,
                complete = board.optBoolean("gambleAvailable"),
                bank = board.optInt("bank"),
                trapped = board.optBoolean("trap"),
                scoutedHole = board.optInt("scoutedHole", -1).takeIf { it in 0 until holes.length() }
            )
        }
    }
}

internal data class ArcadeAttack(
    val damage: Int,
    val destroyed: Boolean
)

internal data class ArcadeCounter(
    val blocked: Boolean,
    val label: String
)

internal data class ArcadeAwards(
    val coins: Int,
    val spins: Int,
    val shields: Int
)

internal data class ArcadeTurn(
    val reels: List<String>,
    val jackpot: Boolean,
    val label: String,
    val kind: String,
    val awards: ArcadeAwards,
    val attack: ArcadeAttack?,
    val counter: ArcadeCounter?,
    val camp: ArcadeCamp,
    val raid: ArcadeRaid?
) {
    companion object {
        fun from(receipt: JSONObject?): ArcadeTurn? {
            if (receipt == null) return null
            val reels = receipt.optJSONArray("reels") ?: return null
            val symbols = (0 until reels.length()).map { reels.optString(it) }
            if (symbols.size != 3 || symbols.any { it !in arcadeSymbols }) return null
            val result = receipt.optJSONObject("result") ?: return null
            val casino = receipt.optJSONObject("casino") ?: return null
            return ArcadeTurn(
                symbols,
                receipt.optBoolean("jackpot"),
                result.optString("label"),
                result.optString("kind"),
                ArcadeAwards(result.optInt("coins"), result.optInt("spinsDelta"), result.optInt("shieldDelta")),
                result.optJSONObject("attack")?.let { ArcadeAttack(it.optInt("damage"), it.optBoolean("destroyed")) },
                result.optJSONObject("counter")?.let { ArcadeCounter(it.optBoolean("blocked"), it.optString("label")) },
                ArcadeCamp.from(casino),
                ArcadeRaid.from(casino.optJSONObject("raid"))
            )
        }
    }
}

internal enum class ArcadePhase { READY, ROLLING, IMPACT, COLLAPSE, NEXT_CAMP, COUNTER, DIGGING, REVEAL }

internal val arcadeSymbols = listOf("bag", "stack", "attack", "raid", "shield", "energy")
internal val arcadeSymbolNames = listOf("coin pouch", "coin stack", "hammer", "raid flag", "shield", "energy capsule")
