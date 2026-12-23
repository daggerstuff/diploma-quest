package com.diplomaquest.nativeapp

import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.mockwebserver.*
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class PlayerJourneyTest {
    @get:Rule val ui = createEmptyComposeRule()

    @Test fun registrationGuidePracticeTimerRewardAndRelaunchOverHttps() = runJourney(1f)

    @Test fun largeTextMapAccessibilityAndNavigationRestoration() = runJourney(1.5f)

    @Test fun maximumTextPlayerJourneyAndNavigationRestoration() = runJourney(2f)

    private fun runJourney(fontScale: Float) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val priorFontScale =
            android.provider.Settings.System
                .getFloat(context.contentResolver, android.provider.Settings.System.FONT_SCALE, 1f)

        fun setFontScale(value: Float) {
            android.os.ParcelFileDescriptor
                .AutoCloseInputStream(
                    InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("settings put system font_scale $value")
                ).use { it.readBytes() }
            // The framework applies a settings write asynchronously. Launching before this process
            // sees the new scale lets the activity start with the previous configuration and the
            // run then fails on a wait that can never be satisfied.
            ui.waitUntil(15_000) { kotlin.math.abs(context.resources.configuration.fontScale - value) < 0.05f }
        }
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val cert =
            HeldCertificate
                .Builder()
                .commonName("localhost")
                .addSubjectAlternativeName("localhost")
                .build()
        val server = MockWebServer()
        server.useHttps(
            HandshakeCertificates
                .Builder()
                .heldCertificate(cert)
                .build()
                .sslSocketFactory(),
            false
        )
        var authenticated = false
        var onboarded = false
        var coins = 20
        var practiced = false
        var focusClaims = 0
        var focusCancels = 0
        var birthdayClaims = 0
        var birthdayWish = ""
        server.dispatcher =
            object : Dispatcher() {
                @Synchronized override fun dispatch(request: RecordedRequest): MockResponse {
                    val path = request.path
                    when (path) {
                        "/api/register", "/api/login" -> {
                            authenticated = true
                        }

                        "/api/logout" -> {
                            authenticated = false
                        }

                        "/api/onboarding/complete" -> {
                            onboarded = true
                        }

                        "/api/practice" -> {
                            practiced = true
                            coins += 8
                        }

                        "/api/redeem" -> {
                            coins -= 10
                        }

                        "/api/focus" -> {
                            focusClaims++
                        }

                        "/api/focus/cancel" -> {
                            val token = JSONObject(request.body.readUtf8()).optString("sessionId")
                            if (token != "ui-focus-session") {
                                return MockResponse()
                                    .setResponseCode(409)
                                    .setHeader("Content-Type", "application/json")
                                    .setBody(JSONObject().put("error", "That focus session is not active - start a new one").toString())
                            }
                            focusCancels++
                        }

                        "/api/birthday/present" -> {
                            birthdayClaims++
                        }

                        "/api/birthday/wish" -> {
                            birthdayWish = JSONObject(request.body.readUtf8()).getString("wish")
                        }
                    }
                    val response = MockResponse().setHeader("Content-Type", "application/json")
                    if (path == "/api/register" || path == "/api/login") response.setHeader("Set-Cookie", "dq_session=ui_journey_cookie; Secure; HttpOnly")
                    if (path == "/api/logout") response.setHeader("Set-Cookie", "dq_session=; Max-Age=0")
                    val birthday = JSONObject().put("eligible", false)
                    if (onboarded) birthday.put("hints", JSONArray().put("First clue from Ellie").put("Second clue from Ellie"))
                    if (path == "/api/birthday") return response.setBody(birthday.toString())
                    if (path == "/api/focus/start") {
                        return response.setBody(JSONObject().put("sessionId", "ui-focus-session").toString())
                    }
                    if (path == "/api/app-release") {
                        return response.setBody(
                            JSONObject()
                                .put("available", fontScale == 1f)
                                .put("versionCode", BuildConfig.VERSION_CODE + 1)
                                .put("versionName", "next-test")
                                .put("downloadPath", "/apk/diploma-quest-signed-aaaaaaaaaaaa.apk")
                                .toString()
                        )
                    }
                    if (path != "/api/bootstrap") return response.setBody("{\"ok\":true}")
                    val state = JSONObject().put("initialized", true).put("authenticated", authenticated)
                    if (authenticated) {
                        val module = JSONObject().put("name", "A first lesson").put("learn", "Practice the basics").put("mastery", "Explain what you learned")
                        val course =
                            JSONObject()
                                .put("id", "EL001")
                                .put("name", "Test English")
                                .put("credits", 1)
                                .put("modules", JSONArray().put(module))
                        state
                            .put("user", JSONObject().put("role", "player").put("username", "testplayer"))
                            .put("onboardingComplete", onboarded)
                            .put("birthday", birthday)
                            .put(
                                "player",
                                JSONObject()
                                    .put("name", "Test Player")
                                    .put("avatar", "🐘")
                                    .put("xp", if (practiced) 40 else 0)
                                    .put("coins", coins + 5)
                                    .put("studyCoins", coins)
                                    .put("arcadeCoins", 5)
                                    .put("credits", 0)
                                    .put("verified", JSONArray())
                            ).put("curriculum", JSONArray().put(course))
                            .put("activities", if (practiced) JSONArray().put(JSONObject().put("kind", "module").put("ref", "EL001::0")) else JSONArray())
                            .put(
                                "claims",
                                if (birthdayClaims > 0) {
                                    JSONArray().put(
                                        JSONObject()
                                            .put("id", "birthday-test")
                                            .put("reward_id", "birthday-wish-2026")
                                            .put("birthday_wish", birthdayWish)
                                            .put("fulfilled", 0)
                                    )
                                } else {
                                    JSONArray()
                                }
                            ).put("evidence", JSONArray())
                            .put("rewards", JSONArray().put(JSONObject().put("id", "treat").put("name", "Test Treat").put("coins", 10)))
                    }
                    return response.setBody(state.toString())
                }
            }
        server.start()
        var activity: ActivityScenario<MainActivity>? = null

        fun waitText(text: String) {
            try {
                ui.waitUntil(15_000) { ui.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
            } catch (failure: Throwable) {
                val detail = "WAIT_TIMEOUT fontScale=$fontScale waitingFor=$text"
                throw AssertionError("$detail\nTREE\n${ui.treeTail()}", failure)
            }
        }

        fun scrollToText(text: String) {
            ui.waitUntil(15_000) {
                runCatching {
                    val lazyList =
                        SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex) and
                            SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
                    if (ui.onAllNodes(lazyList).fetchSemanticsNodes().isNotEmpty()) {
                        ui.onNode(lazyList).performScrollToNode(hasText(text))
                    } else {
                        ui.onNodeWithText(text).performScrollTo()
                    }
                    ui.onNodeWithText(text).isDisplayed()
                }.getOrDefault(false)
            }
        }

        fun dismissKeyboard() {
            val scenario = requireNotNull(activity)
            scenario.onActivity { host ->
                val input = host.getSystemService(android.content.Context.INPUT_METHOD_SERVICE) as android.view.inputmethod.InputMethodManager
                input.hideSoftInputFromWindow(host.window.decorView.windowToken, 0)
                host.currentFocus?.clearFocus()
            }
            ui.waitUntil(15_000) {
                var keyboardVisible = true
                scenario.onActivity { host ->
                    keyboardVisible = androidx.core.view.ViewCompat
                        .getRootWindowInsets(host.window.decorView)
                        ?.isVisible(
                            androidx.core.view.WindowInsetsCompat.Type
                                .ime()
                        ) == true
                }
                !keyboardVisible
            }
        }

        fun clickEnabled(
            text: String,
            scroll: Boolean = false
        ) {
            if (scroll) scrollToText(text)
            var bounds: androidx.compose.ui.geometry.Rect? = null
            var stableSince = android.os.SystemClock.elapsedRealtime()
            ui.waitUntil(15_000) {
                val nodes = ui.onAllNodesWithText(text).fetchSemanticsNodes()
                if (nodes.size != 1 || nodes[0].config.contains(SemanticsProperties.Disabled) || !ui.onNodeWithText(text).isDisplayed()) {
                    stableSince = android.os.SystemClock.elapsedRealtime()
                    false
                } else {
                    val current = nodes[0].boundsInWindow
                    if (bounds != current) {
                        bounds = current
                        stableSince = android.os.SystemClock.elapsedRealtime()
                    }
                    android.os.SystemClock.elapsedRealtime() - stableSince >= 250
                }
            }
            ui.waitUntil(15_000) { ui.onNodeWithText(text).isDisplayed() }
            ui.onNodeWithText(text).assertIsDisplayed().performClick()
        }

        fun dismissNotice() {
            ui.waitForIdle()
            if (ui.onAllNodesWithText("Continue").fetchSemanticsNodes().isNotEmpty()) ui.onNodeWithText("Continue", useUnmergedTree = true).performClick()
        }
        var primaryFailure: Throwable? = null
        try {
            setFontScale(fontScale)
            HttpsURLConnection.setDefaultSSLSocketFactory(
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(cert.certificate)
                    .build()
                    .sslSocketFactory()
            )
            QuestApi(context).configure(server.url("/").toString())
            activity = ActivityScenario.launch(MainActivity::class.java)

            fun appliedScale(): Float {
                var configuredScale = 0f
                requireNotNull(activity).onActivity { configuredScale = it.resources.configuration.fontScale }
                return configuredScale
            }
            val scaleTimeout =
                try {
                    ui.waitUntil(15_000) { kotlin.math.abs(appliedScale() - fontScale) < 0.05f }
                    null
                } catch (timeout: androidx.compose.ui.test.ComposeTimeoutException) {
                    timeout
                }
            if (scaleTimeout != null) {
                // A platform can take the settings write without pushing the configuration to
                // an activity that is already starting; recreating re-reads it instead of
                // failing the journey on that race. Only a timeout is retried, and a failed
                // retry keeps the original timeout attached instead of replacing it.
                try {
                    requireNotNull(activity).recreate()
                    ui.waitUntil(15_000) { kotlin.math.abs(appliedScale() - fontScale) < 0.05f }
                } catch (retry: Throwable) {
                    retry.addSuppressed(scaleTimeout)
                    throw retry
                }
            }
            activity.onActivity { org.junit.Assert.assertEquals(fontScale, it.resources.configuration.fontScale, 0.05f) }
            waitText("Have an invitation? Register")
            scrollToText("Have an invitation? Register")
            ui.onNodeWithText("Have an invitation? Register").assertIsDisplayed().performClick()
            ui.onNodeWithText("Username").performTextInput("testplayer")
            ui.onNodeWithText("Password (12+ characters)").performTextInput("local-test-password")
            ui.onNodeWithText("Player nickname").performTextInput("Test Player")
            scrollToText("Invitation code")
            ui.onNodeWithText("Invitation code").performTextInput("local-test-invite")
            // Registration is refused without the policy acceptance the server requires
            // (server.mjs POST /api/register); the submit button stays disabled until it is
            // ticked. The checkbox is the only toggleable control on this screen and is the
            // control itself: a label tap that lands while the row re-lays out can be
            // swallowed, so click the box and prove the state before submitting.
            scrollToText("I have read and agree to the privacy notice and the terms.")
            ui.onNode(isToggleable()).performClick()
            ui.waitUntil(15_000) {
                ui
                    .onNode(isToggleable())
                    .fetchSemanticsNode()
                    .config
                    .getOrElse(SemanticsProperties.ToggleableState) { ToggleableState.Indeterminate } == ToggleableState.On
            }
            dismissKeyboard()
            clickEnabled("Join game", scroll = true)
            waitText("CHOOSE YOUR HERO")
            ui.onNodeWithText("First clue from Ellie").assertDoesNotExist()
            for (title in listOf("A LITTLE PROGRESS", "EVERY WIN COUNTS", "YOUR NEXT CHAPTER")) {
                clickEnabled("Continue")
                waitText(title)
            }
            clickEnabled("Begin my quest")
            waitText("COMMAND CENTER")
            ui.waitUntil(15_000) { onboarded }
            dismissNotice()
            if (fontScale == 1f) {
                waitText("Update next-test is ready")
                ui.onNodeWithText("Download update").assertExists()
            }
            scrollToText("First clue from Ellie")
            clickEnabled("Another thought from Ellie", scroll = true)
            ui.onNodeWithText("Second clue from Ellie").assertExists()
            ui.onNodeWithText("Worlds", useUnmergedTree = true).performClick()
            waitText("WORLD MAP")
            ui.onNodeWithText("0 of 1 modules practiced").assertExists()
            scrollToText("Test English")
            waitText("Test English")
            ui
                .onNodeWithText("Test English")
                .assertIsDisplayed()
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Button))
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Lessons collapsed"))
                .performClick()
            ui
                .onNodeWithText("Test English")
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Lessons expanded"))
            activity.recreate()
            scrollToText("Test English")
            waitText("Test English")
            ui
                .onNodeWithText("Test English")
                .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "Lessons expanded"))
            scrollToText("Mark practice (+40 XP)")
            ui.onNodeWithText("Mark practice (+40 XP)").assertIsDisplayed().performClick()
            ui.waitUntil(15_000) { practiced }
            waitText("Practice recorded")
            dismissNotice()
            ui.onNodeWithText("Quests", useUnmergedTree = true).performClick()
            scrollToText("Start 25m focus")
            ui.onNodeWithText("Start 25m focus").assertIsDisplayed().performClick()
            ui.waitUntil(15_000) {
                ui
                    .onAllNodesWithTag("focus_preset_25")
                    .fetchSemanticsNodes()
                    .singleOrNull()
                    ?.config
                    ?.contains(androidx.compose.ui.semantics.SemanticsProperties.Disabled) == true
            }
            ui.onNodeWithTag("focus_preset_25").assertIsNotEnabled()
            scrollToText("Pause")
            ui.onNodeWithText("Pause").assertIsDisplayed().performClick()
            ui.onNodeWithText("PAUSED").assertExists()
            scrollToText("Resume")
            ui.onNodeWithText("Resume").assertIsDisplayed().performClick()
            ui.onNodeWithText("FOCUSING").assertExists()
            scrollToText("Reset")
            ui.onNodeWithText("Reset").assertIsDisplayed().performClick()
            scrollToText("Start 25m focus")
            // Reset releases the server session asynchronously; wait for working to clear.
            ui.waitUntil(15_000) {
                ui
                    .onAllNodesWithTag("start_focus_button")
                    .fetchSemanticsNodes()
                    .singleOrNull()
                    ?.config
                    ?.contains(androidx.compose.ui.semantics.SemanticsProperties.Disabled) == false
            }
            ui.onNodeWithText("Start 25m focus").assertIsDisplayed().assertIsEnabled()
            assertTrue("Reset must release the server focus session", focusCancels > 0)
            ui.onNodeWithText("More", useUnmergedTree = true).performClick()
            ui.onNodeWithText("Rewards", useUnmergedTree = true).performClick()
            scrollToText("28 study coins")
            waitText("28 study coins")
            scrollToText("Redeem")
            ui.onNodeWithText("Redeem").assertIsDisplayed().performClick()
            waitText("Reward requested")
            dismissNotice()
            scrollToText("18 study coins")
            waitText("18 study coins")
            activity.recreate()
            scrollToText("18 study coins")
            waitText("18 study coins")
            ui.onNodeWithText("More", useUnmergedTree = true).performClick()
            ui.onNodeWithText("Records", useUnmergedTree = true).performClick()
            waitText("USCI SYNC LAB")
            if (fontScale == 1f) {
                ui.onNodeWithText("Worlds", useUnmergedTree = true).performClick()
                // The header action row is a horizontal scroll too, so the world list is the
                // horizontal scrollable that also offers scroll-to-index.
                ui
                    .onNode(
                        SemanticsMatcher.keyIsDefined(SemanticsProperties.HorizontalScrollAxisRange) and
                            SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)
                    ).performScrollToNode(hasText("Wildcard Realm"))
                ui.onNodeWithText("Wildcard Realm").performClick()
                val secret = ui.onNode(hasText("Wildcard Realm") and SemanticsMatcher.keyIsDefined(SemanticsProperties.Heading))
                secret.performTouchInput { longClick() }
                waitText("A treasure just for you")
                clickEnabled("Claim my birthday present")
                waitText("Continue")
                dismissNotice()
                secret.performTouchInput { longClick() }
                waitText("Saved in your Reward Vault. This present is already yours.")
                assertEquals(1, birthdayClaims)
                ui.onAllNodesWithText("Keep exploring")[0].performClick()
                ui.onNodeWithText("More", useUnmergedTree = true).performClick()
                ui.onNodeWithText("Rewards", useUnmergedTree = true).performClick()
                scrollToText("What is your birthday wish?")
                ui.onNodeWithText("What is your birthday wish?").performTextInput("A birthday beach day")
                dismissKeyboard()
                clickEnabled("Save my wish", scroll = true)
                waitText("Continue")
                dismissNotice()
                assertEquals("A birthday beach day", birthdayWish)
                activity.recreate()
                scrollToText("What is your birthday wish?")
                ui.onNodeWithText("What is your birthday wish?").assertTextContains("A birthday beach day")
                scrollToText("Birthday wish voucher • Pending")
            }
            ui.onNodeWithText("Home", useUnmergedTree = true).performClick()
            // Sign-out moved into Profile & Settings, which the header opens (DIP-238).
            ui.onNodeWithText("Settings").performClick()
            scrollToText("Sign out")
            ui.onNodeWithText("Sign out").performClick()
            waitText("Have an invitation? Register")
            dismissNotice()
            ui.onNodeWithText("Username").performTextInput("testplayer")
            ui.onNodeWithText("Password (12+ characters)").performTextInput("local-test-password")
            dismissKeyboard()
            clickEnabled("Sign in", scroll = true)
            waitText("COMMAND CENTER")
            assertEquals(0, focusClaims)
        } catch (failure: Throwable) {
            primaryFailure = failure
            val detail = "JOURNEY_FAILURE fontScale=$fontScale onboarded=$onboarded"
            throw ui.withTree(detail, failure)
        } finally {
            activity?.close()
            server.shutdown()
            HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
            // Restore last so it cannot hide the test's own result, but never swallow a failure:
            // a passed test fails when the device is left on the test scale, and a failed one keeps
            // its own error.
            runCatching { setFontScale(priorFontScale) }.exceptionOrNull()?.let { error ->
                val journeyFailure = primaryFailure
                if (journeyFailure == null) throw error else journeyFailure.addSuppressed(error)
            }
        }
    }
}
