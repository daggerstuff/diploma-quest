package com.diplomaquest.nativeapp

import android.app.UiAutomation
import android.os.ParcelFileDescriptor
import android.provider.Settings
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue

internal fun withArcadeDisplay(
    narrow: Boolean = false,
    landscape: Boolean = false,
    short: Boolean = false,
    journey: () -> Unit
) {
    val instrumentation = InstrumentationRegistry.getInstrumentation()
    val automation = instrumentation.uiAutomation
    val resolver = instrumentation.targetContext.contentResolver
    val autoRotate = Settings.System.getInt(resolver, Settings.System.ACCELEROMETER_ROTATION, 0)
    val rotation = Settings.System.getInt(resolver, Settings.System.USER_ROTATION, 0)

    fun shell(command: String) =
        ParcelFileDescriptor.AutoCloseInputStream(automation.executeShellCommand(command)).use {
            it.readBytes().toString(Charsets.UTF_8)
        }
    val previousDensity =
        Regex("Override density: (\\d+)")
            .find(shell("wm density"))
            ?.groupValues
            ?.get(1)
            ?.toInt()
    val previousSize =
        Regex("Override size: (\\d+x\\d+)")
            .find(shell("wm size"))
            ?.groupValues
            ?.get(1)
    try {
        assertTrue(
            "Device must support the requested rotation",
            automation.setRotation(
                if (landscape) UiAutomation.ROTATION_FREEZE_90 else UiAutomation.ROTATION_FREEZE_0
            )
        )
        if (narrow) {
            val dimensions = requireNotNull(Regex("Physical size: (\\d+)x(\\d+)").find(shell("wm size")))
            val width = minOf(dimensions.groupValues[1].toInt(), dimensions.groupValues[2].toInt())
            shell("wm density ${width / 2}")
        }
        // A short window is a thin display in its natural orientation, which is the height once
        // it is rotated: the arcade's stacked layout folds the deck under the art there. Both
        // edges have to stay small once rotated - the long edge under 600 dp so the cabinet does
        // not switch to side-by-side at 280 dpi (800 px is 457 dp), the thin edge under the deck's
        // floor so the play area is crowded (229 dp against a 192 dp floor).
        if (short) {
            // Pin the density with the size: the dp figures below and the short-window
            // guard in the journey test both assume 280 dpi, so a device left at its
            // own density reports 267 dp for the thin edge instead of 229 and the
            // profile never matches.
            shell("wm density 280")
            shell("wm size 400x800")
        }
        journey()
    } finally {
        shell("wm size ${previousSize ?: "reset"}")
        shell("wm density ${previousDensity ?: "reset"}")
        assertTrue(
            "Device rotation must be restored",
            automation.setRotation(
                if (autoRotate == 0) rotation else UiAutomation.ROTATION_UNFREEZE
            )
        )
    }
}
