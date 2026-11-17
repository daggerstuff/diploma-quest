package com.diplomaquest.nativeapp

import android.graphics.Bitmap
import android.os.SystemClock
import androidx.test.platform.app.InstrumentationRegistry

internal fun captureArcadeScreen(): Bitmap {
    val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
    repeat(5) {
        automation.takeScreenshot()?.let { bitmap -> return bitmap }
        SystemClock.sleep(50)
    }
    error("Android could not capture the arcade display after five attempts")
}
