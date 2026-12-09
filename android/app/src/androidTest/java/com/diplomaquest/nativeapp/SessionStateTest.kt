package com.diplomaquest.nativeapp

import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/**
 * Session-state clearance (DIP-177/228/229), driven through the real [QuestViewModel] against
 * the TLS MockWebServer pattern from [QuestApiTransportTest] and [CourseworkConsentTest]:
 *
 * 1. an expired session - a 401 bootstrap - must drop the auth flag and clear the shell to
 *    the empty pre-login state instead of keeping the previous player's data on screen;
 * 2. a sign-out clears the same surfaces;
 * 3. pointing the app at another server clears the same surfaces.
 *
 * Each test first drives the ViewModel into a fully dirty authenticated state (arcade
 * receipts, level-up, drafts, workspace, companion conversation, a running focus block),
 * then triggers the path under test and asserts the rendered state. Every request is
 * consumed with an explicit takeRequest, so the exchange is fully ordered and cannot pass
 * by timing luck. The `server` pref is pointed at the mock before the ViewModel is
 * constructed, so the ViewModel's own startup bootstrap hits the mock instead of the
 * pre-configured production origin.
 */
@RunWith(AndroidJUnit4::class)
class SessionStateTest {
    @Test fun bootstrap401ReturnsToLoginWithEmptyShell() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val (server, clientTls, _) = startTlsServer()
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(authenticatedBootstrap(290))
            val vm = QuestViewModel(context.applicationContext as Application)
            awaitVm("the first bootstrap lands") { vm.authenticated && !vm.working }
            take(server, "/api/bootstrap")

            driveIntoDirtySession(vm, server)

            // The server has dropped the session; the next bootstrap is a 401.
            server.enqueue(
                MockResponse()
                    .setResponseCode(401)
                    .setHeader("Content-Type", "application/json")
                    .setBody("""{"error":"Session expired"}""")
            )
            vm.refresh()
            awaitVm("the 401 bootstrap drops the session") { !vm.authenticated && !vm.working }
            val expired = take(server, "/api/bootstrap")
            assertEquals("dq_session=session_state_test_cookie", expired.getHeader("Cookie"))

            // The 401 drops the player snapshot; initialization metadata stays.
            // The player snapshot is dropped, but the server's initialization metadata stays:
            // the auth screen needs it to offer login instead of setup on a live server.
            assertTrue("initialized survives a 401", vm.state.optBoolean("initialized"))
            assertNull(vm.state.optJSONObject("player"))
            assertEquals("Session expired", vm.error)
            assertEquals("", vm.toast)
            assertPlayerSurfacesCleared(vm)
        } finally {
            tearDownTls(server, originalTls)
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
        }
    }

    @Test fun logoutClearsPlayerSurfaces() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val (server, clientTls, _) = startTlsServer()
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(authenticatedBootstrap(290))
            val vm = QuestViewModel(context.applicationContext as Application)
            awaitVm("the first bootstrap lands") { vm.authenticated && !vm.working }
            take(server, "/api/bootstrap")

            driveIntoDirtySession(vm, server)

            server.enqueue(jsonResponse("""{"ok":true}"""))
            server.enqueue(
                MockResponse()
                    .setHeader("Content-Type", "application/json")
                    .setHeader("Set-Cookie", "dq_session=; Max-Age=0")
                    .setBody("""{"ok":true}""")
            )
            server.enqueue(anonymousBootstrap())
            vm.execute("logout", message = "Signed out")
            awaitVm("the sign-out lands") { !vm.authenticated && !vm.working }
            val focus = take(server, "/api/focus/cancel")
            assertEquals("fs-test", JSONObject(focus.body.readUtf8()).getString("sessionId"))
            val logout = take(server, "/api/logout")
            assertEquals("dq_session=session_state_test_cookie", logout.getHeader("Cookie"))
            val afterLogout = take(server, "/api/bootstrap")
            assertNull(afterLogout.getHeader("Cookie"))

            assertEquals("Signed out", vm.toast)
            assertEquals("", vm.error)
            assertPlayerSurfacesCleared(vm)
        } finally {
            tearDownTls(server, originalTls)
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
        }
    }

    @Test fun serverSwitchClearsPlayerSurfaces() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val (server, _, certA) = startTlsServer()
        val (serverB, _, certB) = startTlsServer()
        try {
            val bothTls =
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(certA.certificate)
                    .addTrustedCertificate(certB.certificate)
                    .build()
            HttpsURLConnection.setDefaultSSLSocketFactory(bothTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(authenticatedBootstrap(290))
            val vm = QuestViewModel(context.applicationContext as Application)
            awaitVm("the first bootstrap lands") { vm.authenticated && !vm.working }
            take(server, "/api/bootstrap")

            driveIntoDirtySession(vm, server)

            server.enqueue(jsonResponse("""{"ok":true}"""))
            serverB.enqueue(anonymousBootstrap(initialized = false))
            vm.changeServer(serverB.url("/").toString())
            awaitVm("the switch lands on the new server") { !vm.authenticated && !vm.working }
            val focus = take(server, "/api/focus/cancel")
            assertEquals("fs-test", JSONObject(focus.body.readUtf8()).getString("sessionId"))
            take(serverB, "/api/bootstrap")
            assertEquals(serverB.url("/").toString().trimEnd('/'), vm.api.baseUrl)

            assertEquals("Server connected", vm.toast)
            assertPlayerSurfacesCleared(vm, expectInitialized = false)
        } finally {
            tearDownTls(server, originalTls)
            runCatching { serverB.shutdown() }
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
        }
    }

    @Test fun invalidServerOriginKeepsFocusSession() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val (server, _, certA) = startTlsServer()
        val (serverB, _, certB) = startTlsServer()
        try {
            val bothTls =
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(certA.certificate)
                    .addTrustedCertificate(certB.certificate)
                    .build()
            HttpsURLConnection.setDefaultSSLSocketFactory(bothTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(authenticatedBootstrap(290))
            val vm = QuestViewModel(context.applicationContext as Application)
            awaitVm("the first bootstrap lands") { vm.authenticated && !vm.working }
            take(server, "/api/bootstrap")

            driveIntoDirtySession(vm, server)

            vm.changeServer("http://insecure.example.com")
            awaitVm("the rejected switch settles") { vm.error.isNotBlank() && !vm.working }
            assertTrue("the error explains the origin rule", vm.error.isNotBlank())
            assertEquals("the focus block keeps running", FocusPhase.FOCUS_RUNNING, vm.focusState.phase)

            server.enqueue(jsonResponse("""{"ok":true}"""))
            serverB.enqueue(anonymousBootstrap(initialized = false))
            vm.changeServer(serverB.url("/").toString())
            awaitVm("the valid switch lands") { !vm.authenticated && !vm.working }
            val focus = take(server, "/api/focus/cancel")
            assertEquals("the rejected edit never released the session", "fs-test", JSONObject(focus.body.readUtf8()).getString("sessionId"))
        } finally {
            tearDownTls(server, originalTls)
            runCatching { serverB.shutdown() }
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
        }
    }

    /**
     * Drives the ViewModel into a fully dirty authenticated state: a running focus block,
     * arcade receipts, a level-up, a coursework draft, the USCI workspace and an open
     * companion conversation. Every step is awaited on the rendered state before the next
     * one starts, so the request order the server sees is fixed.
     */
    private fun driveIntoDirtySession(
        vm: QuestViewModel,
        server: MockWebServer
    ) {
        server.enqueue(jsonResponse("""{"sessionId":"fs-test"}"""))
        vm.startFocus()
        awaitVm("the focus block starts") { vm.focusState.phase == FocusPhase.FOCUS_RUNNING && !vm.working }
        take(server, "/api/focus/start")

        server.enqueue(jsonResponse("""{"casino":{"spins":4}}"""))
        server.enqueue(authenticatedBootstrap(290))
        vm.spinSlots()
        awaitVm("the spin lands") { vm.lastSpin != null && !vm.working }
        take(server, "/api/casino/spin")
        take(server, "/api/bootstrap")

        server.enqueue(jsonResponse("""{"casino":{"shield":true}}"""))
        server.enqueue(authenticatedBootstrap(290))
        vm.gambleRaid(risk = true)
        awaitVm("the raid settles") { vm.lastDig != null && !vm.working }
        take(server, "/api/casino/gamble")
        take(server, "/api/bootstrap")

        server.enqueue(jsonResponse("""{"highRoller":{"wallet":{"studyCoins":7,"arcadeCoins":3,"coins":0}}}"""))
        server.enqueue(authenticatedBootstrap(290))
        vm.spinHighRoller(betPerLine = 1, lines = 1)
        awaitVm("the high roller spin lands") { vm.lastHighRoller != null && !vm.working }
        take(server, "/api/high-roller/spin")
        take(server, "/api/bootstrap")

        // 290 XP is one point short of level 2; the daily claim pushes it over.
        server.enqueue(jsonResponse("""{"ok":true}"""))
        server.enqueue(authenticatedBootstrap(350))
        vm.claimDailyQuest()
        awaitVm("the level-up banner shows") { vm.lastLevelUp != null && !vm.working }
        take(server, "/api/daily/claim")
        take(server, "/api/bootstrap")

        server.enqueue(
            jsonResponse(
                """{"drafts":[{"id":"d1","assignment_ref":"CS-101","title":"Session draft","body":"b","revision":1}]}"""
            )
        )
        vm.loadDrafts()
        awaitVm("the draft list loads") { vm.draftsLoaded && vm.drafts.length() == 1 }
        take(server, "/api/drafts")

        server.enqueue(jsonResponse("""{"schedule":"Monday 9:00"}"""))
        vm.loadWorkspace()
        awaitVm("the workspace loads") { vm.workspace != null }
        take(server, "/api/workspace")

        server.enqueue(jsonResponse("""{"answer":"Hello, Tay!","mood":"guide"}"""))
        server.enqueue(authenticatedBootstrap(350))
        vm.openCompanionDialog()
        awaitVm("the companion answers") { vm.companionMessage.isNotBlank() && !vm.companionBusy }
        take(server, "/api/companion")
        take(server, "/api/bootstrap")

        // The dirty state this test now protects: the previous player's data is on screen.
        assertTrue(vm.authenticated)
        assertTrue(vm.state.length() > 0)
        assertNotNull(vm.lastSpin)
        assertNotNull(vm.lastDig)
        assertNotNull(vm.lastHighRoller)
        assertNotNull(vm.lastLevelUp)
        assertEquals(1, vm.drafts.length())
        assertNotNull(vm.workspace)
        assertTrue(vm.companionMessage.isNotBlank())
        assertTrue(vm.companionDialogOpen)
        assertEquals(FocusPhase.FOCUS_RUNNING, vm.focusState.phase)
    }

    /** Every player-scoped surface the shell renders must be empty or reset. */
    private fun assertPlayerSurfacesCleared(
        vm: QuestViewModel,
        expectInitialized: Boolean = true
    ) {
        // The shell gate: MainActivity renders Login while `authenticated` reads false.
        assertFalse("the auth flag must drop", vm.authenticated)
        assertEquals("server initialization metadata survives unless the origin changed", expectInitialized, vm.initialized)
        assertFalse(vm.master)
        assertNull(vm.state.optJSONObject("player"))
        // Arcade receipts and the level-up banner.
        assertNull(vm.lastSpin)
        assertNull(vm.lastDig)
        assertNull(vm.lastHighRoller)
        assertNull(vm.lastLevelUp)
        // Coursework drafts and the consent gate.
        assertEquals(0, vm.drafts.length())
        assertFalse(vm.draftsLoaded)
        assertNull(vm.draftEdit)
        assertNull(vm.draftConflict)
        assertEquals("", vm.draftStatus)
        assertFalse(vm.draftConsentBlocked)
        assertEquals("", vm.draftConsentMessage)
        assertFalse(vm.consentBusy)
        // The USCI workspace.
        assertNull(vm.workspace)
        // The companion conversation.
        assertEquals("", vm.companionMessage)
        assertEquals("welcome", vm.companionMood)
        assertTrue(vm.companionHistory.isEmpty())
        assertTrue(vm.companionQuickPrompts.isEmpty())
        assertNull(vm.companionRecommendation)
        assertFalse(vm.companionDialogOpen)
        assertFalse(vm.companionBusy)
        assertEquals("", vm.companionError)
        // The study suite.
        assertNull(vm.studyModule)
        assertFalse(vm.studyBusy)
        assertEquals("", vm.studyAnswer)
        assertEquals("", vm.studyError)
        assertNull(vm.studyQuiz)
        assertNull(vm.studyQuizResult)
        assertTrue(vm.studyHistory.isEmpty())
        // The focus timer stops instead of counting the previous player's session.
        assertEquals(FocusPhase.IDLE, vm.focusState.phase)
        // Birthday preview, the inbox and the notices.
        assertNull(vm.birthdayPreview)
        assertEquals("", vm.birthdayError)
        assertFalse(vm.notificationPanelOpen)
        assertEquals(0, vm.notifications.optInt("unread"))
        assertEquals(0, vm.casino.length())
        assertEquals(0, vm.highRoller.length())
        assertNull(vm.requestedTab)
    }

    @Test fun failedLoginKeepsTheServerInitializedFlag() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val (server, clientTls, _) = startTlsServer()
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(
                jsonResponse("""{"authenticated":false,"initialized":true,"release":{"web":{"versionName":"1.2.3","versionCode":42}}}""")
            )
            val vm = QuestViewModel(context.applicationContext as Application)
            awaitVm("the anonymous bootstrap lands") { !vm.working && vm.state.optBoolean("initialized") }
            take(server, "/api/bootstrap")

            server.enqueue(
                MockResponse()
                    .setResponseCode(401)
                    .setHeader("Content-Type", "application/json")
                    .setBody("""{"error":"Invalid credentials"}""")
            )
            vm.execute("login", message = "Welcome back")
            awaitVm("the failed login settles") { !vm.working }
            take(server, "/api/login")

            assertFalse(vm.authenticated)
            assertFalse(vm.master)
            assertTrue("an initialized server must not fall back to setup", vm.initialized)
            assertTrue(vm.state.optBoolean("initialized"))
            assertEquals(
                "1.2.3",
                vm.state
                    .optJSONObject("release")
                    ?.optJSONObject("web")
                    ?.optString("versionName"),
            )
        } finally {
            tearDownTls(server, originalTls)
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(context).clear()
        }
    }

    private fun startTlsServer(): Triple<MockWebServer, HandshakeCertificates, HeldCertificate> {
        val certificate =
            HeldCertificate
                .Builder()
                .commonName("localhost")
                .addSubjectAlternativeName("localhost")
                .build()
        val serverTls = HandshakeCertificates.Builder().heldCertificate(certificate).build()
        val clientTls = HandshakeCertificates.Builder().addTrustedCertificate(certificate.certificate).build()
        val server = MockWebServer()
        server.useHttps(serverTls.sslSocketFactory(), false)
        server.start()
        return Triple(server, clientTls, certificate)
    }

    private fun tearDownTls(
        server: MockWebServer,
        originalTls: javax.net.ssl.SSLSocketFactory
    ) {
        runCatching { server.shutdown() }
        HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
    }

    /**
     * Waits for a ViewModel state change by draining the main looper against a bounded
     * deadline: the barrier message only runs after every coroutine resumption posted
     * before it, so a true condition is observed on the next pump and a stuck one always
     * fails instead of hanging.
     */
    private fun awaitVm(
        message: String,
        timeoutMs: Long = 10_000,
        condition: () -> Boolean
    ) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (!condition()) {
            if (System.currentTimeMillis() > deadline) fail(message)
            if (!pumpMain(100)) Thread.sleep(25)
        }
    }

    private fun pumpMain(timeoutMs: Long): Boolean {
        val drained = CountDownLatch(1)
        Handler(Looper.getMainLooper()).post { drained.countDown() }
        return drained.await(timeoutMs, TimeUnit.MILLISECONDS)
    }

    private fun take(
        server: MockWebServer,
        expectedPath: String
    ): RecordedRequest {
        val request = checkNotNull(server.takeRequest(5, TimeUnit.SECONDS)) { "no request reached $expectedPath" }
        assertEquals(expectedPath, request.path)
        return request
    }

    private fun jsonResponse(body: String): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody(body)

    private fun authenticatedBootstrap(xp: Long): MockResponse {
        val body =
            JSONObject()
                .put("authenticated", true)
                .put("initialized", true)
                .put("user", JSONObject().put("id", "u1").put("role", "player").put("username", "tay"))
                .put("player", JSONObject().put("xp", xp).put("level", 1).put("coins", 10))
                .put("casino", JSONObject().put("spins", 5))
                .put("consent", JSONArray().put(JSONObject().put("key", "coursework").put("granted", true)))
                .put("notifications", JSONObject().put("items", JSONArray()).put("unread", 1))
                .toString()
        return MockResponse()
            .setHeader("Content-Type", "application/json")
            .setHeader("Set-Cookie", "dq_session=session_state_test_cookie; Secure; HttpOnly; Path=/")
            .setBody(body)
    }

    private fun anonymousBootstrap(initialized: Boolean = true): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody(JSONObject().put("authenticated", false).put("initialized", initialized).toString())
}
