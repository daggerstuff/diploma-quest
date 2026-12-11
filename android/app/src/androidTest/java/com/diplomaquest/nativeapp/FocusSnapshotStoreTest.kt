package com.diplomaquest.nativeapp

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class FocusSnapshotStoreTest {
    @Test
    fun sealedSnapshotSurvivesANewInstanceAndClears() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val store = PrefsFocusSnapshotStore(context)
        store.clear()
        try {
            store.save("dq-focus-1\nsessionId=sample")
            assertEquals("dq-focus-1\nsessionId=sample", PrefsFocusSnapshotStore(context).load())
            PrefsFocusSnapshotStore(context).clear()
            assertNull(PrefsFocusSnapshotStore(context).load())
        } finally {
            store.clear()
        }
    }
}
