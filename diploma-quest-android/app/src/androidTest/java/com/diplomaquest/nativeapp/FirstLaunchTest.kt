package com.diplomaquest.nativeapp

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class FirstLaunchTest {
    @get:Rule val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun newInstallShowsBirthdayWelcomeAndOfflineCourseMap() {
        composeRule.onNodeWithText("Happy Birthday, PLAYER_NAME_PLACEHOLDER").assertIsDisplayed()
        composeRule.onNodeWithText("Explore your worlds  →").performClick()
        composeRule.onNodeWithText("THE WORLD MAP").assertIsDisplayed()
        composeRule.onNodeWithText("Strategies for Academic Success").assertIsDisplayed()
    }

    @Test
    fun serverConfigurationIsOptionalAndHiddenUntilRequested() {
        composeRule.onNodeWithText("Happy Birthday, PLAYER_NAME_PLACEHOLDER").assertIsDisplayed()
        composeRule.onNodeWithText("Connect progress and rewards").performClick()
        composeRule.onNodeWithText("CONNECT TO QUEST SERVER").assertIsDisplayed()
        composeRule.onNodeWithText("HTTPS origin").assertExists()
        composeRule.onNodeWithText("← Back").performClick()
        composeRule.onNodeWithText("Happy Birthday, PLAYER_NAME_PLACEHOLDER").assertIsDisplayed()
    }
}
