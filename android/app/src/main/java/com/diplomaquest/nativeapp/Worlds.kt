package com.diplomaquest.nativeapp

object Worlds {
    const val WILDCARD = 6

    val names =
        listOf(
            "Wordsmith Citadel",
            "Number Forge",
            "Discovery Wilds",
            "History Archives",
            "Skill Trials",
            "Horizon Isles",
            "Wildcard Realm"
        )

    private val wordsmith = setOf("EL001", "EL002", "EL003", "EL004")
    private val history = setOf("HS002", "CT001")
    private val skillTrials = setOf("EL008", "HU001", "AH001", "PS001", "SP001", "CO001")

    /**
     * Returns the world index for [courseId]. IDs that match no branch fall
     * back to the Wildcard Realm so every course stays reachable on the map.
     */
    fun indexOf(courseId: String): Int =
        when {
            courseId in wordsmith -> 0
            courseId.startsWith("MT") -> 1
            courseId.startsWith("SN") -> 2
            courseId.startsWith("SS") -> 3
            courseId in history || courseId.startsWith("FT") -> 4
            courseId in skillTrials -> 5
            else -> WILDCARD
        }
}
