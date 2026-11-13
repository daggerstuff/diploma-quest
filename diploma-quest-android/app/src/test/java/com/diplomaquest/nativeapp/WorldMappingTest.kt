package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test

class WorldMappingTest {
    @Test fun englishWhitelist() {
        listOf("EL001", "EL002", "EL003", "EL004").forEach { assertEquals(it, 0, Worlds.indexOf(it)) }
    }

    @Test fun subjectPrefixes() {
        listOf("MT001" to 1, "MT999" to 1, "SN001" to 2, "SN999" to 2, "SS001" to 3, "SS999" to 3)
            .forEach { (id, world) -> assertEquals(id, world, Worlds.indexOf(id)) }
    }

    @Test fun skillsWhitelistAndPrefix() {
        listOf("HS002", "CT001", "FTXXX-19", "FTXXX-20", "FT999").forEach { assertEquals(it, 4, Worlds.indexOf(it)) }
    }

    @Test fun horizonWhitelist() {
        listOf("EL008", "HU001", "AH001", "PS001", "SP001", "CO001").forEach { assertEquals(it, 5, Worlds.indexOf(it)) }
    }

    @Test fun unassignedCoursesStayVisible() {
        listOf("ELEC", "UNKNOWN", "EL005", "HS003", "CT002", "HU002", "", "mt001")
            .forEach { assertEquals(it, Worlds.WILDCARD, Worlds.indexOf(it)) }
        assertEquals(7, Worlds.names.size)
        assertEquals("Wildcard Realm", Worlds.names[Worlds.WILDCARD])
    }
}
