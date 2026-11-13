package com.diplomaquest.nativeapp

/** Shared by the curriculum preview and the player's adventure map. */
object Worlds {
    const val WILDCARD = 6
    val names = listOf(
        "Wordsmith Citadel", "Number Forge", "Discovery Wilds",
        "History Archives", "Skill Trials", "Horizon Isles", "Wildcard Realm"
    )

    // Unknown courses remain visible in Wildcard until assigned a territory.
    fun indexOf(courseId: String): Int = when {
        courseId in setOf("EL001", "EL002", "EL003", "EL004") -> 0
        courseId.startsWith("MT") -> 1
        courseId.startsWith("SN") -> 2
        courseId.startsWith("SS") -> 3
        courseId in setOf("HS002", "CT001") || courseId.startsWith("FT") -> 4
        courseId in setOf("EL008", "HU001", "AH001", "PS001", "SP001", "CO001") -> 5
        else -> WILDCARD
    }
}
