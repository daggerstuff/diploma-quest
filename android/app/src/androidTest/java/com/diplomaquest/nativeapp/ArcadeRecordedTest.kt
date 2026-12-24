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
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

/**
 * Recorded arcade bets (DIP-178): once the server answers 2xx for a spin, a raid bank-or-risk
 * or a shop purchase, the money is spent on the server. If the bootstrap that must re-sync the
 * wallet then fails, the client has to read that as "saved, sync to refresh", not as "failed":
 * the notice names what was saved, the retry/re-purchase paths stay closed, and a successful
 * refresh (bootstrap) is what re-opens them.
 *
 * Driven through the real [QuestViewModel] against the TLS MockWebServer pattern from
 * [QuestApiTransportTest]; every request is consumed with an explicit takeRequest, so the
 * exchange is fully ordered and cannot pass by timing luck.
 */
@RunWith(AndroidJUnit4::class)
class ArcadeRecordedTest {
    @Test fun recordedCoinSpinWithFailedBootstrapShowsSavedAndBlocksRetryUntilRefresh() =
        runBlocking {
            val arcade = ArcadeServer()
            try {
                arcade.settleInitialRefresh()

                // The bet answers 2xx; the bootstrap that must re-sync it fails.
                arcade.server.enqueue(MockResponse().setBody(SPIN_COINS_RECEIPT))
                arcade.server.enqueue(failedBootstrap())
                arcade.vm.spinArcade("coins", betPerLine = 2, lines = 5)
                awaitVm("the recorded spin settles with a saved notice") { !arcade.vm.working && arcade.vm.error.isNotEmpty() }

                // The bet is on the server: the receipt is kept even though the refresh failed.
                assertNotNull(arcade.vm.lastSpin)
                assertNotNull(arcade.vm.casino.optJSONObject("wallet"))
                // The notice says what was saved and how to re-sync, not that the bet failed.
                assertTrue(arcade.vm.error, arcade.vm.error.contains("saved"))
                assertTrue(arcade.vm.error, arcade.vm.error.contains("Sync arcade"))
                assertFalse(arcade.vm.error, arcade.vm.error.contains("failed"))
                // The retry gate the arcade retry paths read is closed while it is set.
                assertFalse("the spin must stay off until a successful refresh", retryGate(arcade.vm))

                val spin = arcade.take("/api/casino/spin")
                val wager = JSONObject(spin.body.readUtf8())
                assertEquals("coins", wager.getString("mode"))
                assertEquals(2, wager.getInt("betPerLine"))
                assertEquals(5, wager.getInt("lines"))
                arcade.take("/api/bootstrap")

                // A successful refresh (bootstrap) clears the saved state and re-opens the spin.
                arcade.server.enqueue(MockResponse().setBody(BOOTSTRAP_AFTER_SYNC))
                arcade.vm.refresh()
                awaitVm("the refresh lands") {
                    !arcade.vm.working &&
                        arcade.vm.state
                            .optJSONObject("player")
                            ?.optInt("arcadeCoins") == 20
                }
                assertTrue("the saved notice must clear on a successful refresh", arcade.vm.error.isEmpty())
                assertTrue("the spin must re-open once the server snapshot is in", retryGate(arcade.vm))
                arcade.take("/api/bootstrap")
                assertEquals(
                    20,
                    arcade.vm.state
                        .optJSONObject("player")!!
                        .getInt("arcadeCoins")
                )
            } finally {
                arcade.close()
            }
        }

    @Test fun recordedTicketSpinWithFailedBootstrapShowsSavedAndBlocksRetryUntilRefresh(): Unit =
        runBlocking {
            val arcade = ArcadeServer()
            try {
                arcade.settleInitialRefresh()

                arcade.server.enqueue(MockResponse().setBody(SPIN_TICKET_RECEIPT))
                arcade.server.enqueue(failedBootstrap())
                arcade.vm.spinArcade("ticket")
                awaitVm("the recorded ticket spin settles with a saved notice") { !arcade.vm.working && arcade.vm.error.isNotEmpty() }

                assertNotNull(arcade.vm.lastSpin)
                assertTrue(arcade.vm.error, arcade.vm.error.contains("saved"))
                assertTrue(arcade.vm.error, arcade.vm.error.contains("Sync arcade"))
                assertFalse(arcade.vm.error, arcade.vm.error.contains("failed"))
                assertFalse("the ticket spin must stay closed until a successful refresh", retryGate(arcade.vm))

                val spin = arcade.take("/api/casino/spin")
                assertEquals("ticket", JSONObject(spin.body.readUtf8()).getString("mode"))
                arcade.take("/api/bootstrap")

                arcade.server.enqueue(MockResponse().setBody(BOOTSTRAP_AFTER_SYNC))
                arcade.vm.refresh()
                awaitVm("the refresh lands") {
                    !arcade.vm.working &&
                        arcade.vm.state
                            .optJSONObject("player")
                            ?.optInt("arcadeCoins") == 20
                }
                assertTrue(arcade.vm.error.isEmpty())
                assertTrue(retryGate(arcade.vm))
                arcade.take("/api/bootstrap")
            } finally {
                arcade.close()
            }
        }

    @Test fun recordedShopPurchaseWithFailedBootstrapShowsSavedAndBlocksRepurchaseUntilRefresh() =
        runBlocking {
            val arcade = ArcadeServer()
            try {
                arcade.settleInitialRefresh()

                arcade.server.enqueue(MockResponse().setBody(BUY_RECEIPT))
                arcade.server.enqueue(failedBootstrap())
                arcade.vm.buyArcade("spins")
                awaitVm("the recorded purchase settles with a saved notice") { !arcade.vm.working && arcade.vm.error.isNotEmpty() }

                // The charge is on the server: the notice says the purchase was saved, and the
                // success toast must not fire for a purchase the wallet never re-synced.
                assertTrue(arcade.vm.error, arcade.vm.error.contains("Purchase saved"))
                assertTrue(arcade.vm.error, arcade.vm.error.contains("Sync arcade"))
                assertFalse(arcade.vm.error, arcade.vm.error.contains("failed"))
                assertTrue(arcade.vm.toast.isEmpty())
                assertFalse("re-purchase must stay closed until a successful refresh", retryGate(arcade.vm))

                val buy = arcade.take("/api/casino/buy")
                assertEquals("spins", JSONObject(buy.body.readUtf8()).getString("item"))
                arcade.take("/api/bootstrap")

                arcade.server.enqueue(MockResponse().setBody(BOOTSTRAP_AFTER_SYNC))
                arcade.vm.refresh()
                // The buy receipt already carries the wallet (arcadeCoins 20), so waiting on the
                // balance raced ahead of the refresh; the refresh is what clears the notice.
                awaitVm("the refresh lands") { !arcade.vm.working && arcade.vm.error.isEmpty() }
                assertTrue(arcade.vm.error.isEmpty())
                assertTrue(retryGate(arcade.vm))
                arcade.take("/api/bootstrap")
                // The refresh, not the receipt, owns the wallet the shop reads.
                assertEquals(
                    20,
                    arcade.vm.state
                        .optJSONObject("player")!!
                        .getInt("arcadeCoins")
                )
            } finally {
                arcade.close()
            }
        }
}

/** The part of every arcade retry gate (spins and shop buys) that closes while a recorded action awaits a successful bootstrap refresh. */
private fun retryGate(vm: QuestViewModel): Boolean = !vm.working && vm.error.isEmpty()

private fun failedBootstrap(): MockResponse = MockResponse().setResponseCode(500).setBody(FAILED_BOOTSTRAP)

private const val SPIN_COINS_RECEIPT = """{"reels":[["seven","seven","seven"],["seven","seven","seven"],["seven","seven","seven"],["seven","bell","bell"],["seven","seven","seven"]],"wins":[],"payout":0,"scatters":0,"mode":"coins","betPerLine":2,"lines":5,"totalBet":10,"ticketsWon":0,"tickets":3,"casino":{"spins":3,"wallet":{"studyCoins":10,"arcadeCoins":30,"coins":50}}}"""
private const val SPIN_TICKET_RECEIPT = """{"reels":[["bell","bell","bell"],["cherry","cherry","lemon"],["orange","orange","a"],["k","q","j"],["ten","diamond","star"]],"wins":[],"payout":0,"scatters":0,"mode":"ticket","betPerLine":1,"lines":20,"totalBet":0,"ticketsWon":0,"tickets":2,"casino":{"spins":2,"wallet":{"studyCoins":10,"arcadeCoins":8,"coins":50}}}"""
private const val BUY_RECEIPT = """{"item":"spins","cost":20,"spins":5,"casino":{"spins":10,"wallet":{"studyCoins":10,"arcadeCoins":20,"coins":50}}}"""
private const val FAILED_BOOTSTRAP = """{"error":"sync lost"}"""
private const val BOOTSTRAP_INITIAL =
    """{"authenticated":true,"player":{"studyCoins":10,"arcadeCoins":40,"coins":50},"casino":{"spins":5,"weekCoins":0,"week":"2026-12-22","room":60,"roomCap":60,"betPerLine":1,"lines":20,"maxLines":20,"betOptions":[1,2,5,10],"wallet":{"studyCoins":10,"arcadeCoins":40,"coins":50}}}"""
private const val BOOTSTRAP_AFTER_SYNC =
    """{"authenticated":true,"player":{"studyCoins":10,"arcadeCoins":20,"coins":50},"casino":{"spins":5,"weekCoins":0,"week":"2026-12-22","room":60,"roomCap":60,"betPerLine":1,"lines":20,"maxLines":20,"betOptions":[1,2,5,10],"wallet":{"studyCoins":10,"arcadeCoins":20,"coins":50}}}"""

/** TLS MockWebServer plus a real [QuestViewModel] pointed at it. */
private class ArcadeServer {
    val context = InstrumentationRegistry.getInstrumentation().targetContext
    val server = MockWebServer()
    val vm: QuestViewModel
    private val prefs = context.getSharedPreferences("dq_config", 0)
    private val prior = prefs.getString("server", null)
    private val originalTls = HttpsURLConnection.getDefaultSSLSocketFactory()

    init {
        val certificate =
            HeldCertificate
                .Builder()
                .commonName("localhost")
                .addSubjectAlternativeName("localhost")
                .build()
        val serverTls = HandshakeCertificates.Builder().heldCertificate(certificate).build()
        val clientTls = HandshakeCertificates.Builder().addTrustedCertificate(certificate.certificate).build()
        server.useHttps(serverTls.sslSocketFactory(), false)
        server.start()
        HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
        // Point the app at the mock before the ViewModel exists. The constructor refreshes when a
        // server is configured, so the enqueued bootstrap below is the one that refresh consumes -
        // and it never leaves for production.
        prefs.edit().putString("server", server.url("/").toString()).commit()
        server.enqueue(MockResponse().setBody(BOOTSTRAP_INITIAL))
        vm = QuestViewModel(context.applicationContext as Application)
        vm.api.configure(server.url("/").toString())
    }

    /**
     * The constructor's refresh consumes the bootstrap enqueued in `init`; this only waits for it
     * to land. It deliberately issues no refresh of its own: runOperation drops a call while
     * `working`, which is what used to leave a scenario with no bootstrap at all.
     */
    fun settleInitialRefresh() {
        awaitVm("the initial bootstrap is applied") { !vm.working && vm.state.optBoolean("authenticated", false) }
        take("/api/bootstrap")
    }

    fun take(expectedPath: String): RecordedRequest {
        val request = checkNotNull(server.takeRequest(5, TimeUnit.SECONDS)) { "no request reached $expectedPath" }
        assertEquals(expectedPath, request.path)
        return request
    }

    fun close() {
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
