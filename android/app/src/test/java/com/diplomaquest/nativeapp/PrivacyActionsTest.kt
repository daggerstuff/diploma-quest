package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PrivacyActionsTest {
    @Test
    fun deleteNeedsBothThePasswordAndTheTypedWord() {
        assertFalse(PrivacyActions.confirmationReady("", "DELETE"))
        assertFalse(PrivacyActions.confirmationReady("twelve-chars-1", ""))
        assertTrue(PrivacyActions.confirmationReady("twelve-chars-1", "DELETE"))
    }

    @Test
    fun theTypedWordMustMatchExactly() {
        assertFalse(PrivacyActions.confirmationReady("twelve-chars-1", "delete"))
        assertFalse(PrivacyActions.confirmationReady("twelve-chars-1", "DELETE NOW"))
        assertTrue(PrivacyActions.confirmationReady("twelve-chars-1", "  DELETE  "))
    }

    @Test
    fun exportFileNameMatchesTheServerAttachment() {
        assertEquals("diploma-quest-export.zip", PrivacyActions.EXPORT_FILE)
    }

    @Test
    fun passwordChangeNeedsCurrentMatchingNewPasswords() {
        assertFalse(PrivacyActions.passwordReady("", "twelve-chars-1", "twelve-chars-1"))
        assertFalse(PrivacyActions.passwordReady("old-password", "short", "short"))
        assertFalse(PrivacyActions.passwordReady("old-password", "twelve-chars-1", "twelve-chars-2"))
        assertTrue(PrivacyActions.passwordReady("old-password", "twelve-chars-1", "twelve-chars-1"))
    }
}
