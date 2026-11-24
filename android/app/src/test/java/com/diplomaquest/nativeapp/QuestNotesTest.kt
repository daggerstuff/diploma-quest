package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class QuestNotesTest {
    @Test fun actionNamesRouteToExistingTabs() {
        assertEquals("Quests", notificationTab("quests"))
        assertEquals("Records", notificationTab("import"))
        assertEquals("Rewards", notificationTab("shop"))
        assertEquals("Master", notificationTab("claims"))
        assertEquals("Master", notificationTab("master"))
        assertEquals("Home", notificationTab("dashboard"))
        assertEquals("Home", notificationTab("profile"))
        assertEquals("Worlds", notificationTab("map"))
    }

    @Test fun unknownActionLeavesTheShellPut() {
        assertNull(notificationTab(""))
        assertNull(notificationTab("casino"))
    }

    @Test fun badgeCapsAtNinePlus() {
        assertEquals("1", notificationBadgeLabel(1))
        assertEquals("9", notificationBadgeLabel(9))
        assertEquals("9+", notificationBadgeLabel(10))
        assertEquals("9+", notificationBadgeLabel(64))
    }

    @Test fun bellLabelCountsUnreadNotes() {
        assertEquals("Quest notes", notificationBellLabel(0))
        assertEquals("Quest notes, 2 unread", notificationBellLabel(2))
    }

    @Test fun ageReadsLikeTheWebPanel() {
        val now = 1_700_000_000_000L
        assertEquals("just now", notificationAge("2023-11-14T22:13:20Z", now))
        assertEquals("5m ago", notificationAge("2023-11-14T22:08:20Z", now))
        assertEquals("3h ago", notificationAge("2023-11-14T19:13:20Z", now))
        assertEquals("yesterday", notificationAge("2023-11-13T22:13:20Z", now))
        assertEquals("3d ago", notificationAge("2023-11-11T22:13:20Z", now))
    }

    @Test fun unparseableTimestampRendersNothing() {
        assertEquals("", notificationAge("", 1_700_000_000_000L))
        assertEquals("", notificationAge("not a date", 1_700_000_000_000L))
    }

    @Test fun aSlowBootstrapCannotOverwriteANewerSnapshot() {
        assertTrue(bootstrapApplies(request = 4, current = 4, ticket = 7, applied = 3))
        assertFalse(bootstrapApplies(request = 4, current = 4, ticket = 3, applied = 3))
        assertFalse(bootstrapApplies(request = 4, current = 4, ticket = 2, applied = 5))
    }

    @Test fun aBootstrapFromAPreviousSessionNeverLands() {
        assertFalse(bootstrapApplies(request = 1, current = 2, ticket = 9, applied = 0))
        assertFalse(bootstrapApplies(request = 2, current = 3, ticket = 2, applied = 1))
    }
}
