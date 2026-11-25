package com.diplomaquest.nativeapp

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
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
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection

// "wm size 720x980" is 411 dp on the rotated short edge at the release density of 280 dpi;
// the profile only proves anything when the window really is that short.
private const val SHORT_WINDOW_MAX_DP = 420

@RunWith(AndroidJUnit4::class)
class CasinoJourneyTest {
    @get:Rule val ui = createEmptyComposeRule()

    @Test fun animatedJackpotCampRaidAndLiveBalances() = play(false)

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

    @Test fun calmRevealKeepsTheOutcomeVisibleInAShortStackedWindow() =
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
        var coins = 20
        // Rolls and digs are written under the dispatcher monitor and read from the test thread,
        // which never takes that monitor, so they are counted atomically: a stale read would
        // report a wheel that turned as one that was never touched.
        val rolls = AtomicInteger()
        // Counted at the request, not at the reply: a drag that never sends one cannot have spun,
        // whatever the response thread is doing.
        val spinRequests = AtomicInteger()
        val digs = AtomicInteger()
        var hp = 4
        var raid = false
        val failBirthday =
            java.util.concurrent.atomic
                .AtomicBoolean(false)
        val failedBirthdayRequests =
            java.util.concurrent.atomic
                .AtomicInteger(0)
        val dug = mutableSetOf<Int>()

        // Assertions inside dispatch run on a MockWebServer thread inside the app process: a
        // failure there is an uncaught exception that crashes the process and aborts the whole
        // suite, so violations are recorded and asserted on the test thread instead.
        val dispatchErrors = java.util.concurrent.CopyOnWriteArrayList<String>()
        val clue = "A clue from Ellie, right where your adventure begins."

        fun casino() =
            JSONObject()
                .put("spins", spins)
                .put("spinsCap", 50)
                .put("nextSpinInSec", 120)
                .put("shields", 1)
                .put("room", 60)
                .put("roomCap", 60)
                .put("rivalName", "Test Camp")
                .put("rivalWorld", "Wordsmith Citadel")
                .put("rivalHp", hp)
                .put("rivalMaxHp", 4)
                .put("rivalBonus", 10)
                .apply {
                    if (raid) {
                        put(
                            "raid",
                            JSONObject().put("digs", digs.get()).put(
                                "holes",
                                JSONArray().apply {
                                    repeat(4) { put(JSONObject().put("dug", it in dug).put("loot", if (it in dug) 9 else 0)) }
                                }
                            )
                        )
                    }
                }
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
                                spinRequests.incrementAndGet()
                                val roll = rolls.incrementAndGet()
                                spins--
                                val symbol =
                                    when (roll) {
                                        1 -> "bag"
                                        2 -> "attack"
                                        else -> "raid"
                                    }
                                if (roll == 1) coins += 6
                                if (roll == 2) hp = 2
                                if (roll == 3) raid = true
                                JSONObject()
                                    .put("reels", JSONArray(List(3) { symbol }))
                                    .put("jackpot", roll == 1)
                                    .put(
                                        "result",
                                        JSONObject()
                                            .put("label", "Authoritative turn $roll")
                                            .put("coins", if (roll == 1) 6 else 0)
                                            .apply {
                                                if (roll == 2) {
                                                    put("attack", JSONObject().put("damage", 2).put("destroyed", false))
                                                        .put("counter", JSONObject().put("blocked", true).put("label", "Shield blocked the rival"))
                                                }
                                            }
                                    ).put("casino", casino())
                            }

                            "/api/casino/dig" -> {
                                val hole = JSONObject(request.body.readUtf8()).getInt("hole")
                                println("FIXTURE dig hole=" + hole)
                                if (!dug.add(hole)) dispatchErrors.add("Cannot dig the same hole twice: $hole")
                                val dig = digs.incrementAndGet()
                                println("FIXTURE dig ok hole=" + hole + " digs=" + dig)
                                coins += 2
                                if (dig == 3) raid = false
                                JSONObject()
                                    .put("hole", hole)
                                    .put("loot", 2)
                                    .put("done", dig == 3)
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
                                            .put("coins", coins)
                                            .put("arcadeCoins", coins)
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
                val tree = runCatching { ui.onRoot(useUnmergedTree = true).printToString() }.getOrNull()
                tree?.chunked(3000)?.forEach { chunk -> println(chunk) }
                throw failure
            }
        }

        fun spin(turn: Int) {
            val began = android.os.SystemClock.elapsedRealtime()
            if (calm) {
                ui.onNodeWithText("SPIN!").performClick()
            } else {
                ui.mainClock.autoAdvance = false
                ui.onNodeWithText("SPIN!").performClick()
                ui.mainClock.advanceTimeBy(32)
                ui.onNodeWithText("SPINNING…").assertIsNotEnabled()
                try {
                    ui.onNodeWithContentDescription("Reel 1 rolling").assertIsDisplayed()
                } catch (failure: AssertionError) {
                    captureArcadeScreen().let { bitmap ->
                        java.io.File(context.filesDir, "arcade-spin-start-failed.png").outputStream().use {
                            assertTrue(bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it))
                        }
                        bitmap.recycle()
                    }
                    java.io.File(context.filesDir, "arcade-spin-start-failed.txt").writeText(ui.onAllNodes(isRoot(), useUnmergedTree = true).printToString())
                    throw failure
                }
                repeat(40) { frame ->
                    ui.mainClock.advanceTimeBy(100)
                    Thread.sleep(100)
                    if (frame == 5 || frame == 12 || frame == 32) {
                        val bitmap = captureArcadeScreen()
                        java.io
                            .File(context.filesDir, "arcade-$turn-$frame.png")
                            .outputStream()
                            .use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                        bitmap.recycle()
                    }
                }
                ui.mainClock.autoAdvance = true
            }
            try {
                waitText("Authoritative turn $turn")
            } catch (failure: Throwable) {
                // waitText printed the whole tree before rethrowing, so a second capture here would
                // duplicate it at best and show a later frame at worst. The counters are the part
                // the tree cannot tell: whether the fixture ever handled the spin at all.
                throw AssertionError(
                    "SPIN_DEBUG turn=$turn rolls=${rolls.get()} digs=${digs.get()} " +
                        "spins=${spinRequests.get()} requests=" +
                        runCatching { server.requestCount }.getOrDefault(-1),
                    failure
                )
            }
            if (compactDeck) {
                // A short stacked window ends the page at the deck, so the finished spin's banner
                // is off the visible band until something brings it in.
                ui.onNodeWithText("Authoritative turn $turn").assertIsDisplayed()
            }
            if (calm && turn == 1) {
                val bitmap = captureArcadeScreen()
                java.io
                    .File(context.filesDir, "arcade-large-game.png")
                    .outputStream()
                    .use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                bitmap.recycle()
            }
            assertEquals(turn, rolls.get())
            if (!calm) assertTrue("Rolling has a visible minimum duration", android.os.SystemClock.elapsedRealtime() - began >= 1600)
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
            captureArcadeScreen().let { bitmap ->
                java.io
                    .File(context.filesDir, "arcade-clue-$calm.png")
                    .outputStream()
                    .use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                bitmap.recycle()
            }
            ui.onNodeWithText("Quests", useUnmergedTree = true).performClick()
            waitText("QUEST BOARD")
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText(clue))
            ui.onNodeWithText(clue).assertIsDisplayed()
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText("Enter the arcade"))
            ui.onNodeWithText("Enter the arcade").performClick()
            waitText("Let's play")
            ui.onNodeWithText("Let's play").performClick()
            if (compactDeck) {
                // The short stacked layout drops the heading and folds the deck into a strip, so
                // the assertions below only prove anything when that strip is what is on screen.
                waitText("SPIN!")
                ui.onNodeWithText("THE FORTUNE MACHINE").assertDoesNotExist()
                // The deck is the last row of the page, so drive the page itself to its end
                // rather than performScrollTo on a reel that may start fully clipped.
                val scrollers = ui.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.VerticalScrollAxisRange))
                val pageIndex =
                    scrollers
                        .fetchSemanticsNodes()
                        .indexOfFirst { it.config[SemanticsProperties.VerticalScrollAxisRange].maxValue() > 0f }
                val page = scrollers[pageIndex]
                page.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 100_000f) }
                ui.waitForIdle()
                val offset = { page.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].value() }
                val reels = ui.onNode(hasContentDescription("Reel 1", substring = true))
                val requestsBefore = spinRequests.get()
                val before = offset()
                reels.performTouchInput { swipeDown() }
                ui.waitForIdle()
                Thread.sleep(400)
                val down = offset()
                // The page starts at its end, so a drag that reaches it can only pull the content
                // back down; the reel's own clipped bounds would not track that.
                assertTrue(
                    "A drag that starts on the reels has to scroll the page (reel=" +
                        reels.fetchSemanticsNode().boundsInRoot.height +
                        "px, page=" + before + "->" + down + ", max=" +
                        page.fetchSemanticsNode().config[SemanticsProperties.VerticalScrollAxisRange].maxValue() + ")",
                    down < before
                )
                assertEquals(
                    "A drag that starts on the reels must not spin",
                    requestsBefore,
                    spinRequests.get()
                )
                assertEquals("A drag that starts on the reels must not roll", 0, rolls.get())
                // FortuneDeck treats an upward drag as a lever pull, so that direction has to stay
                // inert on the deck as well. The page is put back at its end first, so an upward
                // swipe has nowhere to scroll and a scroll would show up as a changed offset.
                page.performSemanticsAction(SemanticsActions.ScrollBy) { it(0f, 100_000f) }
                ui.waitForIdle()
                val atEnd = offset()
                reels.performTouchInput { swipeUp() }
                ui.waitForIdle()
                Thread.sleep(400)
                assertEquals(
                    "An upward drag on the reels must not spin",
                    requestsBefore,
                    spinRequests.get()
                )
                assertEquals("An upward drag must leave the page at its end", atEnd, offset())
                assertEquals("An upward drag on the reels must not roll", 0, rolls.get())
            } else {
                waitText("THE FORTUNE MACHINE")
            }
            spin(1)
            ui.onNodeWithContentDescription("Reel 1: coin pouch").assertExists()
            waitText("26 COINS  ·  1/3 SHIELDS")
            ui.onNodeWithText("9/50 SPINS · +1 in", substring = true).assertExists()
            spin(2)
            ui.onNodeWithText("Shield blocked the rival").assertExists()
            ui.onNodeWithText("2 / 4 strength · 10 coin bonus · Wordsmith Citadel").assertExists()
            spin(3)
            ui.onNodeWithText("FINISH YOUR RAID").assertIsNotEnabled()
            repeat(3) { hole ->
                val spot = "Dig spot ${hole + 1}"
                ui.onNodeWithContentDescription(spot).performScrollTo()
                try {
                    ui.waitUntil(10_000) {
                        ui
                            .onAllNodesWithContentDescription(spot)
                            .fetchSemanticsNodes()
                            .singleOrNull()
                            ?.config
                            ?.contains(androidx.compose.ui.semantics.SemanticsProperties.Disabled) == false
                    }
                } catch (failure: Throwable) {
                    val tree = runCatching { ui.onRoot(useUnmergedTree = true).printToString() }.getOrDefault("no tree")
                    throw AssertionError("DIG_STATE hole=$hole waitingFor=$spot digs=${digs.get()} tree=$tree", failure)
                }
                ui.onNodeWithContentDescription(spot).assertIsEnabled().performClick()
                try {
                    ui.waitUntil(10_000) { digs.get() == hole + 1 }
                } catch (failure: Throwable) {
                    println("DIG_TIMEOUT hole=" + hole + " digs=" + digs.get())
                    runCatching { println(ui.onRoot(useUnmergedTree = true).printToString()) }
                    throw failure
                }
                ui.waitUntil(10_000) { ui.onAllNodesWithContentDescription("Dug spot ${hole + 1}").fetchSemanticsNodes().isNotEmpty() }
                if (hole < 2) {
                    ui.onNodeWithContentDescription("Dug spot ${hole + 1}").assertExists()
                    ui.onNodeWithText("TREASURE FOUND · +2 coins").assertExists()
                }
            }
            waitText("RAID COMPLETE · +2 coins on the final dig")
            try {
                ui.waitUntil(20_000) {
                    ui
                        .onAllNodesWithText("SPIN!")
                        .fetchSemanticsNodes()
                        .singleOrNull()
                        ?.config
                        ?.contains(androidx.compose.ui.semantics.SemanticsProperties.Disabled) == false
                }
            } catch (failure: Throwable) {
                runCatching { println(ui.onRoot(useUnmergedTree = true).printToString()) }
                throw failure
            }
            ui.onNodeWithText("SPIN!").assertIsEnabled()
            ui.onNodeWithText("32 COINS  ·  1/3 SHIELDS").assertExists()
            if (calm) {
                val bitmap = captureArcadeScreen()
                java.io
                    .File(context.filesDir, "arcade-large-raid.png")
                    .outputStream()
                    .use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
                bitmap.recycle()
            }
            ui.onNodeWithText("Back to quests").performClick()
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText("QUEST BOARD"))
            waitText("QUEST BOARD")
            assertEquals(3, rolls.get())
            assertEquals(3, digs.get())
            failBirthday.set(true)
            activity.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
            activity.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            ui.waitUntil(10_000) { failedBirthdayRequests.get() > 0 }
            ui.onNode(SemanticsMatcher.keyIsDefined(androidx.compose.ui.semantics.SemanticsActions.ScrollToIndex)).performScrollToNode(hasText(clue))
            ui.onNodeWithText(clue).assertIsDisplayed()
        } catch (failure: Throwable) {
            primaryFailure = failure
            throw failure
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
            dispatchFailure?.let { println("DISPATCH_VIOLATIONS ${it.message}") }
            animatorFailure?.let { println("ANIMATOR_RESTORE_FAILED ${it.message}") }
            fontFailure?.let { println("FONT_SCALE_RESTORE_FAILED ${it.message}") }
            if (primaryFailure == null) (dispatchFailure ?: animatorFailure ?: fontFailure)?.let { throw it }
        }
    }
}
