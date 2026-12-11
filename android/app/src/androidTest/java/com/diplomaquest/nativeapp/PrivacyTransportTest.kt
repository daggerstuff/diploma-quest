package com.diplomaquest.nativeapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import okio.Buffer
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class PrivacyTransportTest {
    @Test
    fun exportDeleteAndConsentTravelOverTheSession() =
        runBlocking {
            val context = InstrumentationRegistry.getInstrumentation().targetContext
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
                        .setHeader("Set-Cookie", "dq_session=privacy_cookie; Secure; HttpOnly; Path=/")
                        .setBody("{\"ok\":true}")
                )
                api.action("login", payload("username" to "test", "password" to "twelve-chars-1"))
                server.takeRequest(5, TimeUnit.SECONDS)

                val zip = byteArrayOf(0x50, 0x4b, 0x03, 0x04, 0x00, 0xff.toByte())
                server.enqueue(MockResponse().setHeader("Content-Type", "application/zip").setBody(Buffer().write(zip)))
                assertArrayEquals(zip, api.exportArchive())
                val export = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("/api/export", export.path)
                assertEquals("dq_session=privacy_cookie", export.getHeader("Cookie"))

                server.enqueue(MockResponse().setResponseCode(403).setBody("{\"error\":\"Password does not match\"}"))
                try {
                    api.deleteAccount("wrong-password-1")
                    fail("A refused delete must throw")
                } catch (expected: IOException) {
                    assertEquals("Password does not match", expected.message)
                }
                val refused = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("DELETE", refused.method)
                assertEquals("/api/account", refused.path)
                val refusedBody = JSONObject(refused.body.readUtf8())
                assertEquals("DELETE", refusedBody.getString("confirm"))
                assertEquals("wrong-password-1", refusedBody.getString("password"))

                server.enqueue(MockResponse().setBody("{\"version\":1,\"categories\":[]}"))
                api.consent("coursework", false)
                val toggle = server.takeRequest(5, TimeUnit.SECONDS)!!
                assertEquals("/api/consent", toggle.path)
                val toggleBody = JSONObject(toggle.body.readUtf8())
                assertEquals("coursework", toggleBody.getString("category"))
                assertFalse(toggleBody.getBoolean("granted"))
            } finally {
                server.shutdown()
                HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
            }
        }
}
