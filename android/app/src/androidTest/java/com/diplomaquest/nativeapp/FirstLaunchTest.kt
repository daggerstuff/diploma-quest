package com.diplomaquest.nativeapp

import android.os.Build
import android.view.WindowInsets
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertTrue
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
        val server = composeRule.onNodeWithText("Server")
        val safeTop =
            composeRule.runOnIdle {
                val insets = requireNotNull(composeRule.activity.window.decorView.rootWindowInsets)
                if (Build.VERSION.SDK_INT >= 30) {
                    insets.getInsets(WindowInsets.Type.statusBars() or WindowInsets.Type.displayCutout()).top
                } else {
                    @Suppress("DEPRECATION")
                    insets.systemWindowInsetTop
                }
            }
        assertTrue("Server control overlaps the system status bar", server.fetchSemanticsNode().boundsInWindow.top >= safeTop)
        server.performTouchInput { click() }
        composeRule.onNodeWithText("HTTPS origin").assertExists()
        composeRule.onNodeWithText("https://quest.pixelthis.app").assertExists()
    }
}
