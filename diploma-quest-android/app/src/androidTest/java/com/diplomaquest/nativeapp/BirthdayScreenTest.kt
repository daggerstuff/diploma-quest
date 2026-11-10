package com.diplomaquest.nativeapp

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class BirthdayScreenTest {
    @get:Rule val compose = createComposeRule()

    @Test fun birthdayRendersCanonicalArtAndDismisses() {
        var dismissals = 0
        compose.setContent { MaterialTheme { BirthdayScreen(true, false, false, "") { dismissals++ } } }
        compose.onNodeWithText("Happy Birthday, PLAYER_NAME_PLACEHOLDER").assertIsDisplayed()
        compose.onNodeWithContentDescription("Ellie celebrates with you").assertIsDisplayed()
        compose.onNodeWithText("Continue my adventure").performScrollTo().performClick()
        assertEquals(1, dismissals)
    }

    @Test fun previewIsExplicitAndSavingPreventsDuplicateDismissal() {
        compose.setContent { MaterialTheme { BirthdayScreen(false, true, true, "") {} } }
        compose.onNodeWithText("GAME MASTER PREVIEW").assertIsDisplayed()
        compose.onNodeWithText("Close preview").performScrollTo().assertIsNotEnabled()
        compose.onNodeWithText("Another year, another chapter. Ellie is here to celebrate you and every step you take.").assertExists()
    }
}
