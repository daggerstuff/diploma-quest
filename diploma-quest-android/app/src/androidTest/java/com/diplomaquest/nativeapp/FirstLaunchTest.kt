package com.diplomaquest.nativeapp

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class FirstLaunchTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun freshInstallShowsServerSetupWithoutCrashing() {
        composeRule.onNodeWithText("CONNECT TO QUEST SERVER").assertIsDisplayed()
        composeRule.onNodeWithText("HTTPS origin").assertExists()
        composeRule.onNodeWithText("Connect securely").assertIsDisplayed()
    }
}
