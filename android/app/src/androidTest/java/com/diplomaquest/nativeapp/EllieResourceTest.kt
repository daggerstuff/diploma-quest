package com.diplomaquest.nativeapp

import android.graphics.BitmapFactory
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class EllieResourceTest {
    @Test fun everyPackagedPoseDecodesOnAndroid() {
        val resources = InstrumentationRegistry.getInstrumentation().targetContext.resources
        for (id in listOf(
            R.drawable.ellie_master,
            R.drawable.ellie_welcome,
            R.drawable.ellie_guide,
            R.drawable.ellie_thinking,
            R.drawable.ellie_celebrate,
            R.drawable.ellie_jackpot,
            R.drawable.ellie_encourage
        )) {
            val image = BitmapFactory.decodeResource(resources, id)
            assertNotNull("Ellie resource $id must decode", image)
            assertTrue(image.width > 100 && image.height > 100)
            image.recycle()
        }
    }
}
