package com.diplomaquest.nativeapp

import android.app.Application
import android.os.Handler
import android.os.Looper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/**
 * Coursework consent on the native client (DIP-176/225/226/227), driven through the real
 * [QuestViewModel] against the TLS MockWebServer pattern from [QuestApiTransportTest]:
 *
 * 1. fresh account: the bootstrap consent row is ungranted, the first save is refused with
 *    the gate's 403, one tap grants, and the retry saves the same draft;
 * 2. withdrawal: a new save is refused again with the gate's 403 while the editor still
 *    holds the text, and the one-tap grant re-saves it without re-typing.
 *
 * Every request is consumed with an explicit takeRequest, so the exchange is fully ordered
 * and cannot pass by timing luck.
 */
@RunWith(AndroidJUnit4::class)
class CourseworkConsentTest {
    @Test fun freshAccountSave403ThenGrantSavesAndWithdrawBlocksAgainKeepsText() =
        runBlocking {
            val context = InstrumentationRegistry.getInstrumentation().targetContext
            val prefs = context.getSharedPreferences("dq_config", 0)
            val prior = prefs.getString("server", null)
            val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()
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
            try {
                HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
                // Point the app at the mock before the ViewModel exists, so the constructor's
                // refresh consumes the bootstrap enqueued below instead of leaving for production.
                prefs.edit().putString("server", server.url("/").toString()).commit()
                server.enqueue(bootstrap(courseworkGranted = false))
                val vm = QuestViewModel(context.applicationContext as Application)
                vm.api.configure(server.url("/").toString())

                // ── fresh account: the bootstrap consent row is ungranted ────────────────
                awaitVm("fresh bootstrap lands") { vm.state.optJSONArray("consent") != null && !vm.working }
                assertFalse(vm.courseworkConsentGranted)
                take(server, "/api/bootstrap")

                // ── first save: the drafts route refuses with the gate's 403 ─────────────
                server.enqueue(gate403())
                vm.startDraft("CS-101", "First draft")
                awaitVm("the consent gate refuses the first save") { vm.toast == GATE_MESSAGE }
                assertNull(vm.draftEdit)
                // The recorded body is the request the client sent, so it carries the draft
                // the server refused - the gate message itself arrives in the 403 response and
                // is already asserted through the notice above.
                val refusedFirst = take(server, "/api/drafts").body.readUtf8().let(::JSONObject)
                assertEquals("First draft", refusedFirst.getString("title"))

                // ── one tap grants; the bootstrap re-fetch carries the grant ─────────────
                server.enqueue(consentReply(granted = true))
                server.enqueue(bootstrap(courseworkGranted = true))
                server.enqueue(draftsEmpty())
                vm.setCourseworkConsent(true)
                awaitVm("the grant lands on the bootstrap") { vm.courseworkConsentGranted && !vm.consentBusy }
                val grant = take(server, "/api/consent").body.readUtf8().let(::JSONObject)
                assertEquals("coursework", grant.getString("category"))
                assertTrue(grant.getBoolean("granted"))
                take(server, "/api/bootstrap")
                take(server, "/api/drafts")

                // ── retry: the same draft saves now ───────────────────────────────────────
                server.enqueue(startDraft200())
                server.enqueue(draftsEmpty())
                vm.startDraft("CS-101", "First draft")
                awaitVm("the retry save succeeds") { vm.draftEdit?.dirty == false }
                take(server, "/api/drafts")
                take(server, "/api/drafts")
                assertEquals("First draft", vm.draftEdit!!.title)

                // ── the player writes; withdrawal blocks new saves, never the text ──────
                vm.updateDraftBody(SURVIVING_TEXT)
                assertTrue(vm.draftEdit!!.dirty)
                server.enqueue(consentReply(granted = false))
                server.enqueue(bootstrap(courseworkGranted = false))
                server.enqueue(draftsEmpty())
                vm.setCourseworkConsent(false)
                awaitVm("the withdrawal lands on the bootstrap") { !vm.courseworkConsentGranted && !vm.consentBusy }
                val withdraw = take(server, "/api/consent").body.readUtf8().let(::JSONObject)
                assertEquals("coursework", withdraw.getString("category"))
                assertFalse(withdraw.getBoolean("granted"))
                take(server, "/api/bootstrap")
                take(server, "/api/drafts")

                server.enqueue(gate403())
                vm.saveDraft(force = true)
                awaitVm("the gate refuses the post-withdrawal save") { vm.draftConsentBlocked }
                assertEquals(GATE_MESSAGE, vm.draftConsentMessage)
                assertEquals("Not saved", vm.draftStatus)
                assertEquals(SURVIVING_TEXT, vm.draftEdit!!.body)
                val refusedAfterWithdraw = take(server, "/api/drafts").body.readUtf8()
                assertTrue("the refused save must still carry the editor's text", refusedAfterWithdraw.contains(SURVIVING_TEXT))

                // ── one tap grants; the retry saves the same text without re-typing ──────
                server.enqueue(consentReply(granted = true))
                server.enqueue(bootstrap(courseworkGranted = true))
                server.enqueue(saveDraft200Rev2())
                server.enqueue(draftsEmpty())
                server.enqueue(draftsEmpty())
                vm.setCourseworkConsent(true)
                awaitVm("the retry save lands at revision 2") {
                    !vm.draftConsentBlocked &&
                        vm.draftEdit?.revision == 2 &&
                        vm.draftStatus == "Saved · revision 2"
                }
                take(server, "/api/consent")
                take(server, "/api/bootstrap")
                val retried = take(server, "/api/drafts").body.readUtf8()
                assertTrue("the retry must save the text the editor held", retried.contains(SURVIVING_TEXT))
                take(server, "/api/drafts")
                take(server, "/api/drafts")
                assertEquals(SURVIVING_TEXT, vm.draftEdit!!.body)
            } finally {
                runCatching { server.shutdown() }
                HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
                if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
                SecureSessionStore(context).clear()
            }
        }

    /**
     * Waits for a ViewModel state change by draining the main looper against a bounded
     * deadline: the barrier message only runs after every coroutine resumption posted
     * before it, so a true condition is observed on the next pump and a stuck one always
     * fails instead of hanging.
     */
    private fun awaitVm(
        message: String,
        // A shared emulator runner can be slow to drain the main looper; the bound is
        // about detecting a stuck state, not about racing the machine.
        timeoutMs: Long = 30_000,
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

    private fun bootstrap(courseworkGranted: Boolean): MockResponse {
        val consent =
            JSONArray()
                .put(
                    JSONObject()
                        .put("key", "coursework")
                        .put("label", "Coursework drafts")
                        .put("detail", "Store the drafts you write here on this server, so they follow you between devices.")
                        .put("enforced", true)
                        .put("granted", courseworkGranted)
                )
        val body =
            JSONObject()
                .put("authenticated", true)
                .put("user", JSONObject().put("id", "u1").put("role", "player").put("username", "tay"))
                .put("consent", consent)
                .toString()
        return MockResponse().setHeader("Content-Type", "application/json").setBody(body)
    }

    companion object {
        // The server's own gate copy (server.mjs, POST /api/drafts), so the client's
        // handling is pinned to the message a player actually sees.
        const val GATE_MESSAGE = "Grant coursework consent in Profile & Settings before saving a draft"

        const val SURVIVING_TEXT = "The draft body that must survive withdrawal."
    }

    private fun gate403(): MockResponse =
        MockResponse()
            .setResponseCode(403)
            .setHeader("Content-Type", "application/json")
            .setBody("""{"error":"$GATE_MESSAGE"}""")

    private fun consentReply(granted: Boolean): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody(
                JSONObject()
                    .put("version", 1)
                    .put("categories", JSONArray().put(JSONObject().put("key", "coursework").put("granted", granted)))
                    .toString()
            )

    private fun draftsEmpty(): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody("""{"drafts":[]}""")

    private fun startDraft200(): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody("""{"draft":{"id":"d1","assignment_ref":"CS-101","title":"First draft","body":"","revision":1}}""")

    private fun saveDraft200Rev2(): MockResponse =
        MockResponse()
            .setHeader("Content-Type", "application/json")
            .setBody("""{"draft":{"id":"d1","revision":2}}""")
}
