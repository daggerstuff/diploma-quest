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
    fun newInstallConnectsToDefaultServerAndShowsLogin() {
        // The production origin is pre-configured, so a fresh install lands on
        // the login screen without any server setup step. (Header text varies
        // with server state, so assert on the form itself.)
        composeRule.onNodeWithText("Username").assertIsDisplayed()
    }

    @Test
    fun serverOriginRemainsChangeableViaTopBar() {
        // The Server button in the top bar still exposes the origin field for
        // anyone who wants to point the app elsewhere.
        composeRule.onNodeWithText("Server").performClick()
        composeRule.onNodeWithText("HTTPS origin").assertExists()
        composeRule.onNodeWithText("https://quest.pixelthis.app/").assertExists()
    }
}
