package com.diplomaquest.nativeapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class QuestApiTransportTest {
    @Test fun httpsLoginPersistsCookieAndExpiredSessionClearsIt() =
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
                val api = QuestApi(context)
                api.configure(server.url("/").toString())
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setHeader("Set-Cookie", "dq_session=transport_test_cookie; Secure; HttpOnly; Path=/")
                        .setBody("{\"ok\":true}")
                )
                assertTrue(api.action("login", payload("username" to "test", "password" to "test-password")).getBoolean("ok"))
                val login = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("/api/login", login.path)
                assertEquals("android-native", login.getHeader("X-Diploma-Quest-Client"))
                assertEquals("test", JSONObject(login.body.readUtf8()).getString("username"))
                // A new client instance restores the encrypted session without reconfiguring.
                val restored = QuestApi(context)
                server.enqueue(MockResponse().setBody("{\"authenticated\":true}").setBodyDelay(100, TimeUnit.MILLISECONDS))
                assertTrue(restored.call("bootstrap").getBoolean("authenticated"))
                assertEquals("dq_session=transport_test_cookie", server.takeRequest(5, TimeUnit.SECONDS)!!.getHeader("Cookie"))
                server.enqueue(MockResponse().setResponseCode(401).setBody("{\"error\":\"Session expired\"}"))
                try {
                    restored.call("state")
                    fail("Expired session must fail")
                } catch (expected: IOException) {
                    assertEquals("Session expired", expected.message)
                }
                server.takeRequest(5, TimeUnit.SECONDS)
                server.enqueue(MockResponse().setBody("{\"authenticated\":false}"))
                assertFalse(restored.call("bootstrap").getBoolean("authenticated"))
                assertNull(server.takeRequest(5, TimeUnit.SECONDS)!!.getHeader("Cookie"))
                server.enqueue(MockResponse().setResponseCode(503).setBody("{\"error\":\"Temporarily unavailable\"}"))
                try {
                    restored.action("focus")
                    fail("Server failure must not become success")
                } catch (expected: IOException) {
                    assertEquals("Temporarily unavailable", expected.message)
                }
                server.shutdown()
                try {
                    restored.call("bootstrap")
                    fail("Offline server must fail")
                } catch (expected: IOException) {
                }
            } finally {
                runCatching { server.shutdown() }
                HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
                if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
                SecureSessionStore(context).clear()
            }
        }

    @Test fun savedDefaultOriginIsNormalizedBeforeRequests() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val prefs = context.getSharedPreferences("dq_config", 0)
        val prior = prefs.getString("server", null)
        try {
            prefs.edit().putString("server", QuestApi.DEFAULT_SERVER).commit()
            assertEquals("https://quest.pixelthis.app", QuestApi(context).baseUrl)
        } finally {
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
        }
    }
}
