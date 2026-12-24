package com.diplomaquest.nativeapp

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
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

// "wm size 720x980" is 411 dp on the rotated short edge at the release density of 280 dpi;
// the profile only proves anything when the window really is that short.
private const val SHORT_WINDOW_MAX_DP = 420

@RunWith(AndroidJUnit4::class)
class CasinoJourneyTest {
    @get:Rule val ui = createEmptyComposeRule()

    @Test fun animatedJackpotAndTicketEconomy() = play(false)

    @Test fun calmArcadeRemainsPlayableAtMaximumText() = play(true)

    @Test fun narrowPhoneReelsAndMaximumTextRemainPlayable() =
        withArcadeDisplay(narrow = true) {
            play(false, expectedWidth = 320)
            play(true, expectedWidth = 320)
        }

    @Test fun landscapeArcadeRemainsPlayableAtMaximumText() =
        withArcadeDisplay(landscape = true) {
            play(true, landscape = true)
        }

    @Test fun calmRevealArrivesInAShortStackedWindow() =
        withArcadeDisplay(short = true, landscape = true) {
            play(true, landscape = true, compactDeck = true)
        }

    private fun play(
        calm: Boolean,
        expectedWidth: Int? = null,
        landscape: Boolean = false,
        compactDeck: Boolean = false
    ) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val previousServer = prefs.getString("server", null)
        val previousTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val previousFont =
            android.provider.Settings.System
                .getFloat(context.contentResolver, android.provider.Settings.System.FONT_SCALE, 1f)
        val previousAnimatorScale =
            android.provider.Settings.Global
                .getFloat(context.contentResolver, android.provider.Settings.Global.ANIMATOR_DURATION_SCALE, 1f)
        val arcadePrefs = context.getSharedPreferences("dq_arcade", 0)
        val previousCalm = arcadePrefs.getBoolean("calm", false)

        fun font(value: Float) {
            android.os.ParcelFileDescriptor
                .AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("settings put system font_scale $value"))
                .use { it.readBytes() }
            // A settings write reaches this process asynchronously; launching first lets the
            // activity start at the previous scale and the profile wait can never be satisfied.
            ui.waitUntil(15_000) { kotlin.math.abs(context.resources.configuration.fontScale - value) < 0.05f }
        }

        fun animator(value: Float) {
            android.os.ParcelFileDescriptor
                .AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand("settings put global animator_duration_scale $value"))
                .use { it.readBytes() }
        }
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
        var spins = 10
        var arcadeCoins = 240
        var spinCount = 0
        val failBirthday =
            java.util.concurrent.atomic
                .AtomicBoolean(false)
        val failedBirthdayRequests =
            java.util.concurrent.atomic
                .AtomicInteger(0)

        fun casino() =
            JSONObject()
                .put("spins", spins)
                .put("weekCoins", if (spinCount > 0) 500 else 0)
                .put("week", "2026-12-24")
                .put("room", if (spinCount > 0) 60 else 560)
                .put("roomCap", 560)
                .put("betPerLine", 1)
                .put("lines", 20)
                .put("maxLines", 20)
                .put("betOptions", JSONArray(listOf(1, 2, 5, 10)))
                .put(
                    "paytable",
                    JSONObject()
                        .put("diamond", JSONObject().put("3", 50).put("4", 200).put("5", 1000))
                        .put("seven", JSONObject().put("3", 25).put("4", 100).put("5", 500))
                        .put("bell", JSONObject().put("3", 15).put("4", 50).put("5", 250))
                ).put(
                    "wallet",
                    JSONObject()
                        .put("studyCoins", 10)
                        .put("arcadeCoins", arcadeCoins)
                        .put("coins", 50)
                )

        // Assertions inside dispatch run on a MockWebServer thread inside the app process: a
        // failure there is an uncaught exception that crashes the process and aborts the whole
        // suite, so violations are recorded and asserted on the test thread instead.
        val dispatchErrors = java.util.concurrent.CopyOnWriteArrayList<String>()
        val clue = "A clue from Ellie, right where your adventure begins."
        server.dispatcher =
            object : Dispatcher() {
                @Synchronized override fun dispatch(request: RecordedRequest): MockResponse {
                    val response = MockResponse().setHeader("Content-Type", "application/json")
                    if (request.path == "/api/birthday" && failBirthday.get()) {
                        failedBirthdayRequests.incrementAndGet()
                        return response.setResponseCode(503).setBody("{\"error\":\"Temporary outage\"}")
                    }
                    val birthday = JSONObject().put("eligible", false).put("hints", JSONArray().put(clue).put("Another clue"))
                    val body =
                        when (request.path) {
                            "/api/birthday" -> {
                                birthday
                            }

                            "/api/app-release" -> {
                                JSONObject().put("available", false)
                            }

                            "/api/casino/spin" -> {
                                spinCount += 1
                                val payload =
                                    try {
                                        JSONObject(request.body.readUtf8())
                                    } catch (e: Exception) {
                                        dispatchErrors.add("casino/spin body was not JSON: ${e.message}")
                                        JSONObject()
                                    }
                                val mode = payload.optString("mode", "ticket")
                                val expectedMode = if (spinCount == 1) "ticket" else "coins"
                                if (mode != expectedMode) {
                                    dispatchErrors.add("spin $spinCount sent mode=$mode, expected $expectedMode")
                                }
                                if (mode == "coins" && payload.optInt("betPerLine", 0) != 1) {
                                    dispatchErrors.add("the coin spin sent betPerLine=${payload.optInt("betPerLine", 0)}, expected 1")
                                }
                                if (mode == "coins" && payload.optInt("lines", 0) != 20) {
                                    dispatchErrors.add("the coin spin sent lines=${payload.optInt("lines", 0)}, expected 20")
                                }
                                if (mode == "ticket") spins -= 1
                                if (spinCount == 1) {
                                    arcadeCoins += 500
                                } else if (mode == "coins") {
                                    arcadeCoins -= 20
                                }
                                val seven = JSONArray(listOf("seven", "seven", "seven"))
                                val reels = JSONArray().apply { repeat(5) { put(seven) } }
                                val wins =
                                    if (spinCount == 1) {
                                        JSONArray().put(
                                            JSONObject()
                                                .put("line", 0)
                                                .put("symbol", "seven")
                                                .put("count", 5)
                                                .put("multiplier", 25)
                                                .put("payout", 500)
                                                .put(
                                                    "cells",
                                                    JSONArray(
                                                        List(5) { reel -> JSONArray(listOf(reel, 1)) }
                                                    )
                                                )
                                        )
                                    } else {
                                        JSONArray()
                                    }
                                JSONObject()
                                    .put("reels", reels)
                                    .put("wins", wins)
                                    .put("payout", if (spinCount == 1) 500 else 0)
                                    .put("scatters", 0)
                                    .put("mode", mode)
                                    .put("betPerLine", 1)
                                    .put("lines", 20)
                                    .put("totalBet", if (mode == "coins") 20 else 0)
                                    .put("ticketsWon", 0)
                                    .put("tickets", spins)
                                    .put("casino", casino())
                            }

                            else -> {
                                JSONObject()
                                    .put("initialized", true)
                                    .put("authenticated", true)
                                    .put("onboardingComplete", true)
                                    .put("user", JSONObject().put("role", "player"))
                                    .put("birthday", birthday)
                                    .put("casino", casino())
                                    .put(
                                        "player",
                                        JSONObject()
                                            .put("name", "Test Player")
                                            .put("coins", 50)
                                            .put("arcadeCoins", arcadeCoins)
                                            .put("xp", 0)
                                            .put("credits", 0)
                                    ).put("curriculum", JSONArray())
                                    .put("claims", JSONArray())
                                    .put("activities", JSONArray())
                                    .put("rewards", JSONArray())
                            }
                        }
                    return response.setBody(body.toString())
                }
            }
        server.start()
        var activity: ActivityScenario<MainActivity>? = null

        fun waitText(text: String) {
            try {
                ui.waitUntil(20_000) { ui.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
            } catch (failure: Throwable) {
                val detail = "WAIT_TIMEOUT text=\"$text\""
                throw AssertionError("$detail\nTREE\n${ui.treeTail()}", failure)
            }
        }

        fun pageScroller() = ui.onNode(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))

        // Entering the tab starts a bootstrap refresh, and the machine drops a spin while one is
        // in flight; the button stays disabled until it lands. The page also scrolls, so on a
        // short display the deck can sit below the window and a click would miss it.
        fun scrollToTicketButton() {
            pageScroller().performScrollToNode(hasText("FREE SPIN", substring = true))
            ui.waitForIdle()
        }

        fun waitTicketReady() {
            ui.waitUntil(20_000) {
                ui.onAllNodesWithText("FREE SPIN", substring = true).fetchSemanticsNodes().any { node ->
                    !node.config.contains(SemanticsProperties.Disabled)
                }
            }
        }

        fun tapFreeSpin() {
            if (calm) {
                ui.onNodeWithText("FREE SPIN", substring = true).performClick()
            } else {
                ui.mainClock.autoAdvance = false
                ui.onNodeWithText("FREE SPIN", substring = true).performClick()
                ui.mainClock.advanceTimeBy(32)
                repeat(40) { frame ->
                    ui.mainClock.advanceTimeBy(100)
                    Thread.sleep(100)
                    if (frame == 5 || frame == 12 || frame == 32) {
                        val bitmap = captureArcadeScreen()
                        java.io
                            .File(context.filesDir, "arcade-$spinCount-$frame.png")
                            .outputStream()
                            .use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                        bitmap.recycle()
                    }
                }
                ui.mainClock.autoAdvance = true
            }
        }

        val compactLog = StringBuilder()

        fun dumpCompact(tag: String) {
            ui.onAllNodes(hasContentDescription("Reel 1", substring = true)).fetchSemanticsNodes().forEach {
                compactLog.append("COMPACT $tag reel desc=${it.config.getOrElse(SemanticsProperties.ContentDescription) { emptyList() }} root=${it.boundsInRoot} win=${it.boundsInWindow}\n")
            }
            ui.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)).fetchSemanticsNodes().forEachIndexed { i, n ->
                val range = n.config[SemanticsProperties.VerticalScrollAxisRange]
                compactLog.append("COMPACT $tag scroller$i root=${n.boundsInRoot} win=${n.boundsInWindow} value=${range.value()} max=${range.maxValue()}\n")
            }
            ui.onAllNodesWithText("FREE SPIN", substring = true).fetchSemanticsNodes().forEach {
                compactLog.append("COMPACT $tag ticket button root=${it.boundsInRoot} win=${it.boundsInWindow}\n")
            }
            ui.onAllNodesWithText("WIN 500", substring = true).fetchSemanticsNodes().forEach {
                compactLog.append("COMPACT $tag banner root=${it.boundsInRoot} win=${it.boundsInWindow}\n")
            }
            ui.onAllNodesWithText("ELLIE'S SLOTS").fetchSemanticsNodes().forEach {
                compactLog.append("COMPACT $tag heading root=${it.boundsInRoot} win=${it.boundsInWindow}\n")
            }
        }
        var primaryFailure: Throwable? = null
        try {
            animator(1f)
            font(if (calm) 2f else 1f)
            arcadePrefs.edit().putBoolean("calm", calm).commit()
            context
                .getSharedPreferences("dq_updates", 0)
                .edit()
                .putBoolean("notification_prompted", true)
                .commit()
            HttpsURLConnection.setDefaultSSLSocketFactory(
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(cert.certificate)
                    .build()
                    .sslSocketFactory()
            )
            QuestApi(context).configure(server.url("/").toString())
            activity = ActivityScenario.launch(MainActivity::class.java)
            if (landscape) {
                activity.onActivity {
                    it.requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
                }
            }
            ui.waitUntil(15_000) {
                var configured = 0f
                var profileMatches = false
                activity.onActivity {
                    val configuration = it.resources.configuration
                    configured = configuration.fontScale
                    profileMatches = (expectedWidth == null || kotlin.math.abs(configuration.screenWidthDp - expectedWidth) <= 1) &&
                        (!landscape || configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE) &&
                        (!compactDeck || configuration.screenHeightDp <= SHORT_WINDOW_MAX_DP)
                }
                configured == (if (calm) 2f else 1f) && profileMatches
            }
            waitText("COMMAND CENTER")
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText(clue))
            waitText(clue)
            ui.onNodeWithText(clue).assertIsDisplayed()
            ui.onNodeWithText("Quests", useUnmergedTree = true).performClick()
            waitText("QUEST BOARD")
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText(clue))
            ui.onNodeWithText(clue).assertIsDisplayed()
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText("Enter the arcade"))
            ui.onNodeWithText("Enter the arcade").performClick()
            waitText("Let's play")
            ui.onNodeWithText("Let's play").performClick()
            if (compactDeck) {
                waitText("ELLIE'S SLOTS")
                activity.onActivity {
                    compactLog.append("COMPACT config w=${it.resources.configuration.screenWidthDp} h=${it.resources.configuration.screenHeightDp} font=${it.resources.configuration.fontScale}\n")
                }
                dumpCompact("initial")
                val scroller = SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange)
                val candidates = ui.onAllNodes(scroller)
                val index =
                    candidates
                        .fetchSemanticsNodes()
                        .indexOfFirst {
                            it.config[SemanticsProperties.VerticalScrollAxisRange].maxValue() > 0f
                        }
                compactLog.append("COMPACT scroller-index=$index of ${candidates.fetchSemanticsNodes().size}\n")
                // The page is several viewports tall at 2x text, so scrolling to the end leaves
                // the board above the window; scroll to the board itself.
                candidates[index].performScrollToNode(hasContentDescription("Reel 1", substring = true))
                ui.waitForIdle()
                dumpCompact("scrolled-to-board")
                val reelVisible =
                    ui
                        .onAllNodes(hasContentDescription("Reel 1", substring = true))
                        .fetchSemanticsNodes()
                        .any { it.boundsInWindow.width > 0f && it.boundsInWindow.height > 0f }
                if (!reelVisible) {
                    throw AssertionError("COMPACT reel has no visible bounds after scrolling to the board\n$compactLog")
                }
                val pageMoved =
                    ui
                        .onAllNodes(scroller)
                        .fetchSemanticsNodes()
                        .filter { it.config.contains(SemanticsProperties.VerticalScrollAxisRange) }
                        .any { it.config[SemanticsProperties.VerticalScrollAxisRange].value() > 0f }
                if (!pageMoved) {
                    throw AssertionError("COMPACT page scroll did not move\n$compactLog")
                }
                scrollToTicketButton()
                waitTicketReady()
                tapFreeSpin()
                waitText("WIN 500 ARCADE")
                val bannerVisible =
                    ui
                        .onAllNodesWithText("WIN 500 ARCADE", substring = true)
                        .fetchSemanticsNodes()
                        .any { it.boundsInWindow.width > 0f && it.boundsInWindow.height > 0f }
                if (!bannerVisible) {
                    dumpCompact("after-spin")
                    throw AssertionError("COMPACT outcome banner is not visible after the calm reveal\n$compactLog")
                }
                return
            }
            waitText("ELLIE'S SLOTS")
            waitText("FREE SPIN x10")
            waitText("VAULT/WK")
            scrollToTicketButton()
            waitTicketReady()
            tapFreeSpin()
            waitText("WIN 500 ARCADE")
            waitText("FREE SPIN x9")
            ui.onNodeWithText("SPIN · 20").assertIsDisplayed().performClick()
            waitText("NO WIN THIS TIME")
            // The reveal scrolled the banner into view, so the header's back button is above it.
            ui.onNodeWithText("Back to quests").performScrollTo().performClick()
            waitText("QUEST BOARD")
            assertEquals(2, spinCount)
            failBirthday.set(true)
            activity.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
            activity.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            ui.waitUntil(10_000) { failedBirthdayRequests.get() > 0 }
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText(clue))
            ui.onNodeWithText(clue).assertIsDisplayed()
        } catch (failure: Throwable) {
            primaryFailure = failure
            val detail = "JOURNEY_FAILURE spins=$spinCount"
            throw ui.withTree(detail, failure)
        } finally {
            ui.mainClock.autoAdvance = true
            activity?.close()
            server.shutdown()
            HttpsURLConnection.setDefaultSSLSocketFactory(previousTls)
            prefs.edit().apply { if (previousServer == null) remove("server") else putString("server", previousServer) }.commit()
            arcadePrefs.edit().putBoolean("calm", previousCalm).commit()
            // Dispatch violations are checked in finally so an earlier UI failure cannot hide
            // them; like the restores, they are reported without masking the journey's own result.
            val dispatchFailure =
                if (dispatchErrors.isEmpty()) {
                    null
                } else {
                    AssertionError("Mock server dispatch violations:\n" + dispatchErrors.joinToString("\n"))
                }
            // Both restores are attempted, both failures are reported, and neither can hide the
            // other or the journey's own result.
            val animatorFailure = runCatching { animator(previousAnimatorScale) }.exceptionOrNull()
            val fontFailure = runCatching { font(previousFont) }.exceptionOrNull()
            // Every cleanup failure is thrown on its own, or rides the journey's error as a
            // suppressed exception, because a println from here never reaches the run log.
            val cleanupFailures = listOfNotNull(dispatchFailure, animatorFailure, fontFailure)
            val journeyFailure = primaryFailure
            if (journeyFailure == null) {
                cleanupFailures.firstOrNull()?.let { first ->
                    cleanupFailures.drop(1).forEach { first.addSuppressed(it) }
                    throw first
                }
            } else {
                cleanupFailures.forEach { journeyFailure.addSuppressed(it) }
            }
        }
    }
}
