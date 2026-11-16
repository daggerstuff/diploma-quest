package com.diplomaquest.nativeapp

import android.app.NotificationManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class AppUpdatesTest {
    @Test fun verifiedOriginVersionsAndNotificationDeduplication() = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val config = context.getSharedPreferences("dq_config", 0)
        val updates = context.getSharedPreferences("dq_updates", 0)
        val priorServer = config.getString("server", null)
        val hadEnabled = updates.contains("enabled")
        val priorEnabled = updates.getBoolean("enabled", true)
        val priorNotified = updates.getInt("last_notified_version", 0)
        val tls = HttpsURLConnection.getDefaultSSLSocketFactory()
        val cert = HeldCertificate.Builder().commonName("localhost").addSubjectAlternativeName("localhost").build()
        val server = MockWebServer()
        server.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
        val manager = context.getSystemService(NotificationManager::class.java)
        fun response(code: Int, path: String = "/apk/diploma-quest-signed-aaaaaaaaaaaa.apk") = MockResponse().setBody(
            JSONObject().put("available", true).put("versionCode", code).put("versionName", "test-update").put("downloadPath", path).toString())
        server.start()
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(HandshakeCertificates.Builder().addTrustedCertificate(cert.certificate).build().sslSocketFactory())
            config.edit().putString("server", server.url("/").toString()).commit()
            server.enqueue(response(BuildConfig.VERSION_CODE))
            assertNull(AppUpdates.latest(context))
            server.enqueue(response(BuildConfig.VERSION_CODE - 1))
            assertNull(AppUpdates.latest(context))
            server.enqueue(response(BuildConfig.VERSION_CODE + 1))
            assertEquals(server.url("/apk/diploma-quest-signed-aaaaaaaaaaaa.apk").toString(), AppUpdates.latest(context)?.downloadUrl)
            server.enqueue(response(BuildConfig.VERSION_CODE + 1, "https://other.example/file.apk"))
            try { AppUpdates.latest(context); fail("External download must be rejected") } catch (_: IllegalArgumentException) { }
            updates.edit().putBoolean("enabled", false).commit()
            assertEquals(ListenableWorker.Result.success(), TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork())
            assertEquals(4, server.requestCount)
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                android.os.ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS")).use { it.readBytes() }
            }
            updates.edit().remove("enabled").putInt("last_notified_version", 0).commit()
            server.enqueue(response(BuildConfig.VERSION_CODE + 1))
            assertEquals(ListenableWorker.Result.success(), TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork())
            assertTrue(manager.activeNotifications.any { it.id == 16011 })
            assertEquals(BuildConfig.VERSION_CODE + 1, updates.getInt("last_notified_version", 0))
            manager.cancel(16011)
            server.enqueue(response(BuildConfig.VERSION_CODE + 1))
            TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork()
            assertFalse(manager.activeNotifications.any { it.id == 16011 })
        } finally {
            manager.cancel(16011)
            updates.edit().putBoolean("enabled", priorEnabled).putInt("last_notified_version", priorNotified).commit()
            if (!hadEnabled) updates.edit().remove("enabled").commit()
            if (priorServer == null) config.edit().remove("server").commit() else config.edit().putString("server", priorServer).commit()
            HttpsURLConnection.setDefaultSSLSocketFactory(tls)
            server.shutdown()
        }
    }
}
