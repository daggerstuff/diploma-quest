package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test

class WorldMappingTest {
    @Test fun wordsmithWhitelistMapsToWorldZero() {
        for (id in listOf("EL001", "EL002", "EL003", "EL004")) {
            assertEquals(id, 0, Worlds.indexOf(id))
        }
    }

    @Test fun prefixCoursesMapToTheirWorlds() {
        assertEquals(1, Worlds.indexOf("MT001"))
        assertEquals(2, Worlds.indexOf("SN006"))
        assertEquals(3, Worlds.indexOf("SS005"))
    }

    @Test fun historyAndFieldTrainingMapToSkillTrials() {
        for (id in listOf("HS002", "CT001", "FTXXX-19", "FTXXX-20", "FT999")) {
            assertEquals(id, 4, Worlds.indexOf(id))
        }
    }

    @Test fun horizonIslesWhitelistMapsToWorldFive() {
        for (id in listOf("EL008", "HU001", "AH001", "PS001", "SP001", "CO001")) {
            assertEquals(id, 5, Worlds.indexOf(id))
        }
    }

    @Test fun unmatchedIdsFallBackToWildcard() {
        assertEquals(6, Worlds.indexOf("ELEC"))
        assertEquals(Worlds.WILDCARD, Worlds.indexOf("ZZ000"))
    }

    @Test fun worldNamesMatchTheWildcardIndex() {
        assertEquals(7, Worlds.names.size)
        assertEquals(Worlds.names.lastIndex, Worlds.WILDCARD)
    }
}
