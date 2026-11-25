package com.diplomaquest.nativeapp

import android.app.Application
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.viewModelScope
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.Job
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

@RunWith(AndroidJUnit4::class)
class BirthdaySessionTest {
    @Test fun lateBirthdaySuccessDoesNotReplaceNewSession() = checkLateResponse(200)

    @Test fun lateBirthdayFailureDoesNotClearNewSession() = checkLateResponse(503)

    @Test fun currentBirthdaySuccessUpdatesCurrentSession() = checkLateResponse(200, changeSession = false)

    private fun checkLateResponse(
        status: Int,
        changeSession: Boolean = true
    ) = runBlocking {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val app = instrumentation.targetContext.applicationContext as Application
        val prefs = app.getSharedPreferences("dq_config", 0)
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
        val birthdayStarted = CountDownLatch(1)
        val releaseBirthday = CountDownLatch(1)

        // Assertions inside dispatch run on a MockWebServer thread inside the app process: a
        // failure there is an uncaught exception that crashes the process, so the release
        // timeout is recorded and asserted on the test thread instead.
        val birthdayReleasedInTime =
            java.util.concurrent.atomic
                .AtomicBoolean(true)
        val store = ViewModelStore()
        val server = MockWebServer()
        server.useHttps(serverTls.sslSocketFactory(), false)
        server.dispatcher =
            object : Dispatcher() {
                private var user = "A"

                override fun dispatch(request: RecordedRequest): MockResponse =
                    when (request.path) {
                        "/api/birthday" -> {
                            birthdayStarted.countDown()
                            if (!releaseBirthday.await(20, TimeUnit.SECONDS)) birthdayReleasedInTime.set(false)
                            MockResponse().setResponseCode(status).setBody("""{"eligible":false,"eventId":"A"}""")
                        }

                        "/api/logout" -> {
                            user = ""
                            MockResponse().setBody("{}")
                        }

                        "/api/login" -> {
                            user = "B"
                            MockResponse().setBody("{}")
                        }

                        "/api/bootstrap" -> {
                            MockResponse().setBody(
                                """{"authenticated":${user.isNotEmpty()},"user":{"id":"$user"},"birthday":{"eligible":true,"eventId":"$user"}}"""
                            )
                        }

                        else -> {
                            MockResponse().setResponseCode(404)
                        }
                    }
            }
        server.start()
        try {
            HttpsURLConnection.setDefaultSSLSocketFactory(clientTls.sslSocketFactory())
            prefs.edit().putString("server", server.url("/").toString()).commit()
            lateinit var vm: QuestViewModel

            suspend fun operation(block: () -> Unit) {
                var jobs = emptyList<Job>()
                instrumentation.runOnMainSync {
                    block()
                    jobs =
                        vm.viewModelScope.coroutineContext[Job]!!
                            .children
                            .toList()
                }
                withTimeout(20_000) { jobs.forEach { it.join() } }
            }
            operation {
                vm = ViewModelProvider(store, ViewModelProvider.AndroidViewModelFactory(app))[QuestViewModel::class.java]
            }
            lateinit var pendingBirthday: Job
            instrumentation.runOnMainSync {
                vm.checkBirthday()
                pendingBirthday =
                    vm.viewModelScope.coroutineContext[Job]!!
                        .children
                        .single()
            }
            assertTrue("Birthday request did not start", birthdayStarted.await(10, TimeUnit.SECONDS))

            suspend fun authenticate(path: String) {
                lateinit var action: Job
                instrumentation.runOnMainSync {
                    vm.execute(path)
                    action =
                        vm.viewModelScope.coroutineContext[Job]!!
                            .children
                            .single { it !== pendingBirthday }
                }
                withTimeout(10_000) { action.join() }
            }
            if (changeSession) {
                authenticate("logout")
                authenticate("login")
                instrumentation.runOnMainSync { assertEquals("B", vm.birthday.getString("eventId")) }
            }
            releaseBirthday.countDown()
            withTimeout(10_000) { pendingBirthday.join() }
            instrumentation.runOnMainSync {
                assertEquals(if (changeSession) "B" else "A", vm.birthday.getString("eventId"))
                assertEquals(changeSession, vm.birthday.getBoolean("eligible"))
            }
            assertTrue("Birthday response was not released", birthdayReleasedInTime.get())
        } finally {
            releaseBirthday.countDown()
            instrumentation.runOnMainSync { store.clear() }
            server.shutdown()
            HttpsURLConnection.setDefaultSSLSocketFactory(originalTls)
            if (prior == null) prefs.edit().remove("server").commit() else prefs.edit().putString("server", prior).commit()
            SecureSessionStore(app).clear()
        }
    }
}
