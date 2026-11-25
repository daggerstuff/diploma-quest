package com.diplomaquest.nativeapp

import android.graphics.Bitmap
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.Settings
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.lifecycle.Lifecycle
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
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class ArcadeSceneJourneyTest {
    @get:Rule val ui = createEmptyComposeRule()

    @Test fun oldCampCollapsesBeforeReplacementAndFinalDigSurvivesFailedWalletSync() {
        Fixture("camp-raid", animated = true).use { fixture ->
            enterArcade()
            scene("Intact camp: OldCamp").assertIsDisplayed()
            capture("old-intact")
            for (turn in 1..4) {
                ui.mainClock.autoAdvance = false
                try {
                    click(ui.onNodeWithText("SPIN!"))
                    ui.mainClock.advanceTimeByFrame()
                    ui.onNodeWithText("SPINNING…").assertIsNotEnabled()
                    var struck = false
                    var collapsed = false
                    var arrived = false
                    advanceUntil {
                        val strikes = ui.onAllNodes(state("Hammer strike")).fetchSemanticsNodes()
                        if (strikes.isNotEmpty()) {
                            val camp = if (turn <= 3) "OldCamp" else "NextCamp"
                            assertTrue(
                                "Turn $turn must strike $camp",
                                strikes
                                    .single()
                                    .config[SemanticsProperties.ContentDescription]
                                    .single()
                                    .endsWith(": $camp")
                            )
                            ui.onNodeWithText("HAMMER TIME").assertIsDisplayed()
                            if (!struck) capture("turn-$turn-impact")
                            struck = true
                        }
                        if (ui.onAllNodes(state("Camp collapsing")).fetchSemanticsNodes().isNotEmpty()) {
                            assertEquals(3, turn)
                            scene("Camp in ruins: OldCamp").assertIsDisplayed()
                            scene("Intact camp: NextCamp").assertDoesNotExist()
                            if (!collapsed) capture("old-ruins")
                            collapsed = true
                        }
                        if (ui.onAllNodes(state("Next camp arriving")).fetchSemanticsNodes().isNotEmpty()) {
                            assertTrue("Old ruins must precede the replacement", collapsed)
                            scene("Intact camp: NextCamp").assertIsDisplayed()
                            if (!arrived) capture("next-arriving")
                            arrived = true
                        }
                        ui.onAllNodesWithText("Authoritative turn $turn").fetchSemanticsNodes().isNotEmpty()
                    }
                    assertTrue("Attack impact must play even for kind=raid", struck)
                    if (turn == 3) {
                        assertTrue(collapsed)
                        assertTrue(arrived)
                    }
                } finally {
                    ui.mainClock.autoAdvance = true
                }
                assertEquals(turn, fixture.spins.get())
                when (turn) {
                    1 -> {
                        scene("Damaged camp: OldCamp").assertExists()
                        capture("old-damaged")
                    }

                    2 -> {
                        scene("Critical camp: OldCamp").assertExists()
                        capture("old-critical")
                    }

                    3 -> {
                        scene("Intact camp: NextCamp").assertExists()
                        capture("next-intact")
                    }

                    4 -> {
                        ui.onNodeWithContentDescription("Moonlit treasure dig site").assertExists()
                        ui.onNodeWithText("FINISH YOUR RAID").assertIsNotEnabled()
                        repeat(4) { scene("Dig spot ${it + 1}").assertExists() }
                    }
                }
            }
            repeat(3) { hole ->
                val tile = scene("Dig spot ${hole + 1}")
                tile.performScrollTo()
                ui.mainClock.autoAdvance = false
                try {
                    click(tile)
                    advanceUntil {
                        ui
                            .onAllNodes(hasContentDescription("Dug spot ${hole + 1}") and hasText("+2"))
                            .fetchSemanticsNodes()
                            .isNotEmpty()
                    }
                    scene("Dug spot ${hole + 1}").assertTextContains("+2")
                    ui.onAllNodesWithText("+9").assertCountEquals(0)
                    capture("dig-${hole + 1}-reveal")
                    advanceUntil {
                        ui.onAllNodesWithText(if (hole == 2) "SYNC TO CONTINUE" else "FINISH YOUR RAID").fetchSemanticsNodes().isNotEmpty() &&
                            ui.onAllNodesWithText("Ellie's unearthing your treasure…").fetchSemanticsNodes().isEmpty()
                    }
                } finally {
                    ui.mainClock.autoAdvance = true
                }
                assertEquals(hole + 1, fixture.digs.get())
            }
            waitText("Dig saved. Sync arcade to refresh your wallet.")
            ui.onNodeWithText("RAID COMPLETE · +2 coins on the final dig").assertExists()
            ui.waitUntil(10_000) {
                ui.onAllNodesWithContentDescription("Dug spot 3").fetchSemanticsNodes().isNotEmpty()
            }
            scene("Dug spot 3")
                .performScrollTo()
                .assertIsDisplayed()
                .assertTextContains("+2")
                .assertIsNotEnabled()
            scene("Dig spot 4").assertIsNotEnabled()
            ui.onNodeWithText("24 COINS  ·  1/3 SHIELDS").assertExists()
            ui.onNodeWithText("SYNC TO CONTINUE").assertIsNotEnabled()
            ui.onNodeWithText("Bank 2").assertIsNotEnabled()
            ui.onNodeWithText("Risk it for double").assertIsNotEnabled()
            capture("final-dig-sync-required")
            assertEquals(1, fixture.failedBootstraps.get())
            val readsBeforeSync = fixture.bootstrapReads.get()
            click(ui.onNodeWithText("Sync arcade").performScrollTo())
            ui.onNodeWithText("Dig saved. Sync arcade to refresh your wallet.").assertDoesNotExist()
            waitText("FINISH YOUR RAID")
            ui.onNodeWithText("24 COINS  ·  1/3 SHIELDS").assertExists()
            scene("Dug spot 3").performScrollTo().assertIsDisplayed().assertTextContains("+2")
            assertTrue(fixture.bootstrapReads.get() > readsBeforeSync)
            click(ui.onNodeWithText("Bank 2").performScrollTo())
            waitText("26 COINS  ·  1/3 SHIELDS")
            ui.onNodeWithText("SPIN!").assertIsEnabled()
            scene("Dig spot 1").assertDoesNotExist()
            assertEquals(4, fixture.spins.get())
            assertEquals(3, fixture.digs.get())
            assertEquals(listOf(0, 1, 2), fixture.holes.toList())
            capture("wallet-synced-raid-banked")
        }
    }

    @Test fun settingsPersistAndSystemReducedMotionSettlesBackgroundSpinWithoutReplay() {
        Fixture("settings-background", animated = false).use { fixture ->
            enterArcade()
            click(scene("Arcade settings"))
            switch("Sound effects", "On").performClick()
            switch("Haptic feedback", "On").performClick()
            switch("Calm motion", "Off").performClick()
            click(ui.onNodeWithText("Back to the adventure"))
            click(ui.onNodeWithText("Back to quests"))
            openPortal()
            click(scene("Arcade settings"))
            switch("Sound effects", "Off").assertIsDisplayed()
            switch("Haptic feedback", "Off").assertIsDisplayed()
            switch("Calm motion", "On").assertIsDisplayed()
            capture("settings-persist-after-reopen")
            switch("Calm motion", "On").performClick()
            click(ui.onNodeWithText("Back to the adventure"))
            fixture.activity.recreate()
            waitText("Back to quests")
            click(scene("Arcade settings"))
            switch("Sound effects", "Off").assertExists()
            switch("Haptic feedback", "Off").assertExists()
            switch("Calm motion", "Off").assertExists()
            click(ui.onNodeWithText("Back to the adventure"))
            fixture.holdSpin = true
            ui.mainClock.autoAdvance = false
            try {
                click(ui.onNodeWithText("SPIN!"))
                advanceUntil { fixture.spins.get() == 1 }
                ui.onNodeWithText("SPINNING…").assertIsNotEnabled()
                ui.onAllNodesWithContentDescription("Reel 1 rolling").assertCountEquals(0)
                // The pending window freezes the clock, and a scroll on a node that is already
                // on screen still asks the scrollable for a frame, which never arrives: the call
                // hung for the whole held-response budget. Scroll only when the reel is off screen.
                val reelNode = scene("Reel 1: coin pouch")
                val reel = if (reelNode.isDisplayed()) reelNode else reelNode.performScrollTo()
                val before = reel.captureToImage().asAndroidBitmap()
                repeat(5) {
                    ui.mainClock.advanceTimeBy(100)
                    Thread.sleep(100)
                }
                val after = reel.captureToImage().asAndroidBitmap()
                assertTrue("System animator scale zero must keep pending reels visually static with Calm motion Off", before.sameAs(after))
                val directory = File(InstrumentationRegistry.getInstrumentation().targetContext.filesDir, "arcade-scene-evidence").apply { mkdirs() }
                File(directory, "system-static-pending-reel.png").outputStream().use {
                    assertTrue(before.compress(Bitmap.CompressFormat.PNG, 100, it))
                }
                fixture.activity.moveToState(Lifecycle.State.CREATED)
                fixture.releaseSpin.countDown()
                fixture.activity.moveToState(Lifecycle.State.RESUMED)
                advanceUntil {
                    ui.onAllNodesWithText("Authoritative turn 1").fetchSemanticsNodes().isNotEmpty() &&
                        ui
                            .onAllNodesWithText("SPIN!")
                            .fetchSemanticsNodes()
                            .any { !it.config.contains(SemanticsProperties.Disabled) }
                }
                repeat(3) { scene("Reel ${it + 1}: hammer").assertExists() }
                scene("Damaged camp: OldCamp").assertExists()
                ui.onNodeWithText("SPIN!").assertIsEnabled()
                ui.onAllNodes(state("Hammer strike")).assertCountEquals(0)
                capture("background-spin-settled")
            } finally {
                ui.mainClock.autoAdvance = true
            }
            click(ui.onNodeWithText("Back to quests"))
            openPortal()
            waitText("Authoritative turn 1")
            ui.onAllNodesWithText("SPINNING…").assertCountEquals(0)
            ui.onAllNodes(state("Hammer strike")).assertCountEquals(0)
            repeat(3) { scene("Reel ${it + 1}: hammer").assertExists() }
            assertEquals(1, fixture.spins.get())
            assertEquals(0, fixture.digs.get())
            capture("reopen-without-replay")
        }
    }

    private fun scene(description: String) = ui.onNodeWithContentDescription(description)

    private fun state(description: String) = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, description)

    private fun switch(
        label: String,
        value: String
    ) = scene(label)
        .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Switch))
        .assert(state(value))

    private fun waitText(text: String) = ui.waitUntil(15_000) { ui.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

    private fun enterArcade() {
        waitText("COMMAND CENTER")
        click(ui.onNodeWithText("Quests", useUnmergedTree = true))
        openPortal()
        waitText("Let's play")
        click(ui.onNodeWithText("Let's play"))
        waitText("SPIN!")
    }

    private fun openPortal() {
        ui.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.ScrollToIndex)).performScrollToNode(hasText("Enter the arcade"))
        click(ui.onNodeWithText("Enter the arcade"))
        waitText("Back to quests")
    }

    private fun click(node: SemanticsNodeInteraction) {
        var bounds: Rect? = null
        var stableSince = SystemClock.elapsedRealtime()
        ui.waitUntil(15_000) {
            val current = node.fetchSemanticsNode().boundsInWindow
            if (bounds != current) {
                bounds = current
                stableSince = SystemClock.elapsedRealtime()
            }
            node.isDisplayed() && !node.fetchSemanticsNode().config.contains(SemanticsProperties.Disabled) &&
                SystemClock.elapsedRealtime() - stableSince >= 250
        }
        node.assertIsEnabled().assertIsDisplayed().performClick()
    }

    private fun advanceUntil(done: () -> Boolean) {
        val animationDeadline = ui.mainClock.currentTime + 30_000
        val wallDeadline = SystemClock.elapsedRealtime() + 90_000
        do {
            ui.mainClock.advanceTimeBy(100)
            Thread.sleep(100)
            if (done()) return
        } while (ui.mainClock.currentTime < animationDeadline && SystemClock.elapsedRealtime() < wallDeadline)
        val animationExpired = ui.mainClock.currentTime >= animationDeadline
        val wallExpired = SystemClock.elapsedRealtime() >= wallDeadline
        val tree = runCatching { ui.onRoot(useUnmergedTree = true).printToString() }.getOrDefault("no tree")
        throw AssertionError(
            "Arcade did not reach the expected visible phase (animationExpired=$animationExpired, wallExpired=$wallExpired) tree=$tree"
        )
    }

    private fun capture(name: String) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val directory = File(instrumentation.targetContext.filesDir, "arcade-scene-evidence").apply { mkdirs() }
        captureArcadeScreen().let { bitmap ->
            File(directory, "$name.png").outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
            bitmap.recycle()
        }
        File(directory, "$name.txt").writeText(ui.onAllNodes(isRoot(), useUnmergedTree = true).printToString())
    }

    private fun shell(command: String) {
        ParcelFileDescriptor.AutoCloseInputStream(InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command)).use { it.readBytes() }
    }

    private inner class Fixture(
        private val name: String,
        animated: Boolean
    ) : AutoCloseable {
        val spins = AtomicInteger()
        val digs = AtomicInteger()
        val failedBootstraps = AtomicInteger()
        val bootstrapReads = AtomicInteger()
        val holes = java.util.concurrent.CopyOnWriteArrayList<Int>()
        val releaseSpin = CountDownLatch(1)

        // Assertions inside dispatch run on a MockWebServer thread inside the app process: a
        // failure there is an uncaught exception that crashes the process and aborts the whole
        // suite, so violations are recorded and asserted on the test thread in close() instead.
        val dispatchErrors = java.util.concurrent.CopyOnWriteArrayList<String>()

        @Volatile var holdSpin = false
        private val context = InstrumentationRegistry.getInstrumentation().targetContext
        private val config = context.getSharedPreferences("dq_config", 0)
        private val previousServer = config.getString("server", null)
        private val arcade = context.getSharedPreferences("dq_arcade", 0)
        private val previousSettings = listOf("sound", "haptics", "calm").associateWith { key -> if (arcade.contains(key)) arcade.getBoolean(key, false) else null }
        private val updates = context.getSharedPreferences("dq_updates", 0)
        private val previousPrompt = if (updates.contains("notification_prompted")) updates.getBoolean("notification_prompted", false) else null
        private val previousScale = Settings.Global.getString(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE)
        private val previousFont = Settings.System.getFloat(context.contentResolver, Settings.System.FONT_SCALE, 1f)
        private val previousTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        private val server = MockWebServer()
        private val requests = java.util.concurrent.CopyOnWriteArrayList<String>()
        private var hp = 3
        private var campIndex = 0
        private var coins = 20
        private var raid = false
        private var failBootstrap = false
        val activity: ActivityScenario<MainActivity>

        init {
            val cert =
                HeldCertificate
                    .Builder()
                    .commonName("localhost")
                    .addSubjectAlternativeName("localhost")
                    .build()
            server.useHttps(
                HandshakeCertificates
                    .Builder()
                    .heldCertificate(cert)
                    .build()
                    .sslSocketFactory(),
                false
            )
            server.dispatcher =
                object : Dispatcher() {
                    @Synchronized override fun dispatch(request: RecordedRequest): MockResponse {
                        requests.add("${request.method} ${request.path}")
                        val response = MockResponse().setHeader("Content-Type", "application/json")
                        val body =
                            when (request.path) {
                                "/api/casino/spin" -> {
                                    if (request.method != "POST") dispatchErrors.add("casino/spin used ${request.method}")
                                    val turn = spins.incrementAndGet()
                                    if (holdSpin && !releaseSpin.await(20, TimeUnit.SECONDS)) dispatchErrors.add("Pending spin was not released within 20s")
                                    hp--
                                    if (turn == 3) {
                                        campIndex = 1
                                        hp = 6
                                    }
                                    if (turn == 4) raid = true
                                    JSONObject()
                                        .put("reels", JSONArray(List(3) { if (turn == 4) "raid" else "attack" }))
                                        .put("jackpot", false)
                                        .put(
                                            "result",
                                            JSONObject()
                                                .put("kind", if (turn == 4) "raid" else "attack")
                                                .put("label", "Authoritative turn $turn")
                                                .put("coins", 0)
                                                .put("attack", JSONObject().put("damage", 1).put("destroyed", turn == 3))
                                        ).put("casino", casino())
                                }

                                "/api/casino/dig" -> {
                                    if (request.method != "POST") {
                                        dispatchErrors.add("casino/dig used ${request.method}")
                                        return response.setResponseCode(405).setBody("{\"error\":\"Method not allowed\"}")
                                    }
                                    val hole = JSONObject(request.body.readUtf8()).getInt("hole")
                                    println("FIXTURE dig hole=" + hole)
                                    if (holes.contains(hole)) dispatchErrors.add("A saved hole was posted again: $hole")
                                    holes.add(hole)
                                    val count = digs.incrementAndGet()
                                    println("FIXTURE dig ok hole=" + hole + " digs=" + count)
                                    if (count < 3) coins += 2
                                    if (count == 3) {
                                        // Keep the completed raid so the post-sync board still shows the dug holes.
                                        failBootstrap = true
                                    }
                                    JSONObject()
                                        .put("hole", hole)
                                        .put("loot", 2)
                                        .put("done", count == 3)
                                        .apply { if (count == 3) put("bank", 2) }
                                        .put("casino", casino())
                                }

                                "/api/casino/gamble" -> {
                                    if (request.method != "POST") {
                                        dispatchErrors.add("casino/gamble used ${request.method}")
                                        return response.setResponseCode(405).setBody("{\"error\":\"Method not allowed\"}")
                                    }
                                    val payload = JSONObject(request.body.readUtf8())
                                    if (payload.optBoolean("risk")) dispatchErrors.add("The journey must bank the raid")
                                    if (!(raid && digs.get() >= 3)) dispatchErrors.add("Gamble arrived before the raid was ready")
                                    raid = false
                                    coins += 2
                                    JSONObject()
                                        .put("risk", false)
                                        .put("bank", 2)
                                        .put("payout", 2)
                                        .put("casino", casino())
                                }

                                "/api/bootstrap" -> {
                                    if (request.method != "GET") dispatchErrors.add("bootstrap used ${request.method}")
                                    bootstrapReads.incrementAndGet()
                                    if (failBootstrap) {
                                        failBootstrap = false
                                        failedBootstraps.incrementAndGet()
                                        return response.setResponseCode(503).setBody("{\"error\":\"Temporary wallet outage\"}")
                                    }
                                    JSONObject()
                                        .put("initialized", true)
                                        .put("authenticated", true)
                                        .put("onboardingComplete", true)
                                        .put("user", JSONObject().put("role", "player"))
                                        .put("birthday", JSONObject().put("eligible", false))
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

                                "/api/birthday" -> {
                                    JSONObject().put("eligible", false)
                                }

                                "/api/app-release" -> {
                                    JSONObject().put("available", false)
                                }

                                else -> {
                                    return response.setResponseCode(404).setBody("{\"error\":\"Unexpected request\"}")
                                }
                            }
                        return response.setBody(body.toString())
                    }
                }
            server.start()
            shell("settings put global animator_duration_scale ${if (animated) 1 else 0}")
            shell("settings put system font_scale 1.0")
            arcade
                .edit()
                .putBoolean("sound", true)
                .putBoolean("haptics", true)
                .putBoolean("calm", false)
                .commit()
            updates.edit().putBoolean("notification_prompted", true).commit()
            HttpsURLConnection.setDefaultSSLSocketFactory(
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(cert.certificate)
                    .build()
                    .sslSocketFactory()
            )
            QuestApi(context).configure(server.url("/").toString())
            activity = ActivityScenario.launch(MainActivity::class.java)
        }

        private fun casino() =
            JSONObject()
                .put("spins", 10 - spins.get())
                .put("spinsCap", 50)
                .put("nextSpinInSec", 3600)
                .put("shields", 1)
                .put("room", 60)
                .put("roomCap", 60)
                .put("trophies", campIndex)
                .put("rivalIndex", campIndex)
                .put("rivalName", if (campIndex == 0) "OldCamp" else "NextCamp")
                .put("rivalWorld", "Wordsmith Citadel")
                .put("rivalHp", hp)
                .put("rivalMaxHp", if (campIndex == 0) 3 else 6)
                .put("rivalBonus", 10)
                .put(
                    "raid",
                    if (raid) {
                        JSONObject().put("digs", digs.get()).put("gambleAvailable", digs.get() >= 3).put("bank", if (digs.get() >= 3) 2 else 0).put(
                            "holes",
                            JSONArray().apply {
                                repeat(4) { put(JSONObject().put("dug", holes.contains(it)).put("loot", if (holes.contains(it)) 9 else 0)) }
                            }
                        )
                    } else {
                        JSONObject.NULL
                    }
                )

        override fun close() {
            ui.mainClock.autoAdvance = true
            releaseSpin.countDown()
            activity.close()
            server.shutdown()
            HttpsURLConnection.setDefaultSSLSocketFactory(previousTls)
            config.edit().apply { if (previousServer == null) remove("server") else putString("server", previousServer) }.commit()
            arcade.edit().apply { previousSettings.forEach { (key, value) -> if (value == null) remove(key) else putBoolean(key, value) } }.commit()
            updates.edit().apply { if (previousPrompt == null) remove("notification_prompted") else putBoolean("notification_prompted", previousPrompt) }.commit()
            shell(if (previousScale == null) "settings delete global animator_duration_scale" else "settings put global animator_duration_scale $previousScale")
            shell("settings put system font_scale $previousFont")
            val directory = File(context.filesDir, "arcade-scene-evidence").apply { mkdirs() }
            File(directory, "$name-requests.txt").writeText(requests.joinToString("\n") + "\nspins=${spins.get()} digs=${digs.get()} holes=$holes failedBootstraps=${failedBootstraps.get()}\n")
            assertTrue("Mock server dispatch violations:\n" + dispatchErrors.joinToString("\n"), dispatchErrors.isEmpty())
        }
    }
}
