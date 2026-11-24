package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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
}
