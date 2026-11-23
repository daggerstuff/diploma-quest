package com.diplomaquest.nativeapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SecureSessionStoreTest {
    @Test
    fun encryptedSessionCanBeRestoredAndExplicitlyCleared() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val store = SecureSessionStore(context)
        store.clear()
        try {
            store.save("dq_session=sampleSessionToken_123")
            val secondInstance = SecureSessionStore(context)
            assertEquals("dq_session=sampleSessionToken_123", secondInstance.load())
            secondInstance.clear()
            assertNull(SecureSessionStore(context).load())
        } finally {
            store.clear()
        }
    }
}
