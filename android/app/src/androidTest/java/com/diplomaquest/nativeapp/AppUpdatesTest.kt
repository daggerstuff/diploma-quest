package com.diplomaquest.nativeapp

import android.app.NotificationManager
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.ListenableWorker
import androidx.work.testing.TestListenableWorkerBuilder
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.FixMethodOrder
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class AppUpdatesTest {
    @get:Rule val ui = createEmptyComposeRule()

    @Test fun aAutomaticNotificationPromptOnAuthenticatedLaunch() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val config = context.getSharedPreferences("dq_config", 0)
        val priorServer = config.getString("server", null)
        val updates = context.getSharedPreferences("dq_updates", 0)
        val priorPrompted = updates.getBoolean("notification_prompted", false)
        val tls = HttpsURLConnection.getDefaultSSLSocketFactory()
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
        server.dispatcher =
            object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    val state =
                        if (request.path == "/api/bootstrap") {
                            JSONObject()
                                .put("initialized", true)
                                .put("authenticated", true)
                                .put("onboardingComplete", true)
                                .put("user", JSONObject().put("role", "player"))
                                .put("player", JSONObject().put("name", "Test Player").put("coins", 0).put("xp", 0))
                        } else {
                            JSONObject().put("available", false).put("eligible", false)
                        }
                    return MockResponse().setBody(state.toString()).setHeader("Content-Type", "application/json")
                }
            }
        server.start()
        var activity: ActivityScenario<MainActivity>? = null
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(
                HandshakeCertificates
                    .Builder()
                    .addTrustedCertificate(cert.certificate)
                    .build()
                    .sslSocketFactory()
            )
            QuestApi(context).configure(server.url("/").toString())
            updates.edit().remove("notification_prompted").commit()
            if (android.os.Build.VERSION.SDK_INT >= 33) assertEquals(android.content.pm.PackageManager.PERMISSION_DENIED, context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS))
            activity = ActivityScenario.launch(MainActivity::class.java)
            if (android.os.Build.VERSION.SDK_INT >= 33) {
                val automation = instrumentation.uiAutomation

                fun shellText(command: String): String {
                    val fd = automation.executeShellCommand(command)
                    return android.os.ParcelFileDescriptor
                        .AutoCloseInputStream(fd)
                        .use { it.readBytes().toString(Charsets.UTF_8) }
                }

                // The preference records intent, so it alone cannot prove the app asked.
                // The dialog must be the focused window and its task must name this package
                // as the caller, so an unrelated prompt cannot satisfy the check. This stays
                // independent of the accessibility tree: API 37 renders the dialog where
                // this process cannot enumerate its nodes.
                fun permissionDialogShown(): Boolean {
                    val windows = shellText("dumpsys window windows").lines()
                    val header = windows.indexOfFirst { it.contains("GrantPermissionsActivity") }
                    if (header < 0) return false
                    // Stop at the next window record: a visibility marker from a following
                    // window says nothing about the permission dialog.
                    val next = windows.drop(header + 1).indexOfFirst { it.trimStart().startsWith("Window #") }
                    val block = if (next < 0) windows.drop(header) else windows.drop(header).take(next + 1)
                    if (!block.any { it.contains("isVisible=true") || it.contains("isOnScreen=true") }) return false
                    val lines = shellText("dumpsys activity activities").lines()
                    val dialog = lines.indexOfFirst { it.contains("GrantPermissionsActivity") }
                    if (dialog < 0) return false
                    val task = lines.subList(0, dialog + 1).indexOfLast { it.trimStart().startsWith("* Task") }
                    if (task < 0) return false
                    // Android 35 launches the dialog inside the app's task, so the app's
                    // package can appear as the task affinity; on 37 it is the task's
                    // calling package. Either placement names this app in the block.
                    return lines.drop(task).take(dialog - task + 1).any { it.contains(context.packageName) }
                }

                // Only the permission controller's windows count, and a text match must be
                // exactly "Allow": findAccessibilityNodeInfosByText also returns "Don't allow".
                fun allowNode(): android.view.accessibility.AccessibilityNodeInfo? =
                    automation.windows
                        .mapNotNull { it.root }
                        .filter { it.packageName?.toString()?.endsWith("permissioncontroller") == true }
                        .flatMap { root ->
                            val byId =
                                listOf(
                                    "com.android.permissioncontroller:id/permission_allow_button",
                                    "com.google.android.permissioncontroller:id/permission_allow_button",
                                ).flatMap { root.findAccessibilityNodeInfosByViewId(it) ?: emptyList() }
                            val byText =
                                root
                                    .findAccessibilityNodeInfosByText("Allow")
                                    ?.filter {
                                        it.text
                                            ?.toString()
                                            ?.trim()
                                            ?.equals("Allow", ignoreCase = true) == true
                                    }
                                    ?: emptyList()
                            byId + byText
                        }.firstOrNull { it.isClickable }

                ui.waitUntil(30_000) { updates.getBoolean("notification_prompted", false) }
                ui.waitUntil(30_000) { permissionDialogShown() }
                val clicked = allowNode()?.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK) == true
                if (!clicked) {
                    // API 37 does not expose the dialog's controls to this process, so the
                    // request is proven above and only the grant goes through automation.
                    automation.grantRuntimePermission(context.packageName, android.Manifest.permission.POST_NOTIFICATIONS)
                }
                ui.waitUntil(15_000) { context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED }
                activity.recreate()
                ui.waitForIdle()
                assertTrue(updates.getBoolean("notification_prompted", false))
            }
        } finally {
            activity?.close()
            androidx.work.WorkManager
                .getInstance(context)
                .cancelUniqueWork("dq-app-updates")
                .result
                .get(10, java.util.concurrent.TimeUnit.SECONDS)
            updates.edit().putBoolean("notification_prompted", priorPrompted).commit()
            if (priorServer == null) config.edit().remove("server").commit() else config.edit().putString("server", priorServer).commit()
            HttpsURLConnection.setDefaultSSLSocketFactory(tls)
            server.shutdown()
        }
    }

    @Test fun bVerifiedOriginVersionsAndNotificationDeduplication() =
        runBlocking {
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val context = instrumentation.targetContext
            val config = context.getSharedPreferences("dq_config", 0)
            val updates = context.getSharedPreferences("dq_updates", 0)
            val priorServer = config.getString("server", null)
            val hadEnabled = updates.contains("enabled")
            val priorEnabled = updates.getBoolean("enabled", true)
            val priorNotified = updates.getInt("last_notified_version", 0)
            val tls = HttpsURLConnection.getDefaultSSLSocketFactory()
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
            val manager = context.getSystemService(NotificationManager::class.java)

            fun response(
                code: Int,
                path: String = "/apk/diploma-quest-signed-aaaaaaaaaaaa.apk"
            ) = MockResponse().setBody(
                JSONObject()
                    .put("available", true)
                    .put("versionCode", code)
                    .put("versionName", "test-update")
                    .put("downloadPath", path)
                    .toString()
            )
            server.start()
            try {
                HttpsURLConnection.setDefaultSSLSocketFactory(
                    HandshakeCertificates
                        .Builder()
                        .addTrustedCertificate(cert.certificate)
                        .build()
                        .sslSocketFactory()
                )
                config.edit().putString("server", server.url("/").toString()).commit()
                server.enqueue(response(BuildConfig.VERSION_CODE))
                assertNull(AppUpdates.latest(context))
                server.enqueue(response(BuildConfig.VERSION_CODE - 1))
                assertNull(AppUpdates.latest(context))
                server.enqueue(response(BuildConfig.VERSION_CODE + 1))
                assertEquals(server.url("/apk/diploma-quest-signed-aaaaaaaaaaaa.apk").toString(), AppUpdates.latest(context)?.downloadUrl)
                server.enqueue(response(BuildConfig.VERSION_CODE + 1, "https://other.example/file.apk"))
                try {
                    AppUpdates.latest(context)
                    fail("External download must be rejected")
                } catch (_: IllegalArgumentException) {
                }
                updates.edit().putBoolean("enabled", false).commit()
                assertEquals(ListenableWorker.Result.success(), TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork())
                assertEquals(4, server.requestCount)
                if (android.os.Build.VERSION.SDK_INT >= 33) {
                    android.os.ParcelFileDescriptor
                        .AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} android.permission.POST_NOTIFICATIONS"))
                        .use { it.readBytes() }
                }
                updates
                    .edit()
                    .remove("enabled")
                    .putInt("last_notified_version", 0)
                    .commit()
                server.enqueue(response(BuildConfig.VERSION_CODE + 1))
                assertEquals(ListenableWorker.Result.success(), TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork())
                ui.waitUntil(10_000) { manager.activeNotifications.any { it.id == 16011 } }
                assertEquals(BuildConfig.VERSION_CODE + 1, updates.getInt("last_notified_version", 0))
                manager.cancel(16011)
                ui.waitUntil(10_000) { manager.activeNotifications.none { it.id == 16011 } }
                server.enqueue(response(BuildConfig.VERSION_CODE + 1))
                TestListenableWorkerBuilder<AppUpdateWorker>(context).build().doWork()
                assertFalse(manager.activeNotifications.any { it.id == 16011 })
            } finally {
                manager.cancel(16011)
                updates
                    .edit()
                    .putBoolean("enabled", priorEnabled)
                    .putInt("last_notified_version", priorNotified)
                    .commit()
                if (!hadEnabled) updates.edit().remove("enabled").commit()
                if (priorServer == null) config.edit().remove("server").commit() else config.edit().putString("server", priorServer).commit()
                HttpsURLConnection.setDefaultSSLSocketFactory(tls)
                server.shutdown()
            }
        }
}
