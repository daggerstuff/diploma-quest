package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Test

class ArcadeCampTest {
    @Test fun visibleDamageFollowsAuthoritativeHealthAcrossCampTiers() {
        val camp = ArcadeCamp(0, "Camp", "World", 6, 6, 10)
        assertEquals(CampCondition.INTACT, camp.condition)
        assertEquals(CampCondition.DAMAGED, camp.copy(hp = 5).condition)
        assertEquals(CampCondition.CRITICAL, camp.copy(hp = 2).condition)
        assertEquals(CampCondition.RUBBLE, camp.copy(hp = 0).condition)
        assertEquals(CampCondition.DAMAGED, camp.copy(hp = 7, maxHp = 12).condition)
        assertEquals(CampCondition.CRITICAL, camp.copy(hp = 4, maxHp = 12).condition)
    }
}
