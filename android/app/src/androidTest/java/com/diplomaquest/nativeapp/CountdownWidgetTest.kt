package com.diplomaquest.nativeapp

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.util.AttributeSet
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.xmlpull.v1.XmlPullParser
import java.io.File
import java.time.Instant
import java.time.temporal.ChronoUnit
import kotlin.math.ceil

/**
 * The widget only ever exists on a launcher, so it is checked the way a launcher shows it: the
 * RemoteViews are inflated at the size the provider declares, laid out, and drawn to a bitmap. The
 * numbers are then read back off that view tree, and a PNG of the frame is left in the app's
 * external files directory so a reviewer can look at what the emulator actually produced.
 */
@RunWith(AndroidJUnit4::class)
class CountdownWidgetTest {
    @Test
    fun rendersTheDayCountTheServerPublished() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        // The target is derived from the clock: a fixed future date starts asserting the reached
        // state the day it passes, which is correct behavior and would fail this gate from then on.
        // The values are also deliberately unlike the widget's own defaults, because a fixture that
        // repeated them would pass even when the seeded store was never read.
        val payload =
            JSONObject()
                .put("title", "FIELD CONTRACT CHECK")
                .put("target", Instant.now().plus(45, ChronoUnit.DAYS).toString())
                .put("timeZone", "America/New_York")
                .put("dateLabel", "SIX WEEKS OUT · 9:00 AM EDT")
                .toString()
        seeded(context, payload) { snapshot ->
            val before = Instant.now()
            val frame = drawWidget(context)
            val after = Instant.now()
            assertEquals("FIELD CONTRACT CHECK", text(frame, R.id.widget_title))
            assertEquals("DAYS TO GO", text(frame, R.id.widget_label))
            assertEquals("SIX WEEKS OUT · 9:00 AM EDT", text(frame, R.id.widget_date))
            val rendered = text(frame, R.id.widget_days)
            assertEquals("the day count is padded to three digits", 3, rendered.length)
            // The number flips at the zone's midnight, so a run that straddles it may legitimately
            // read either day; anything else means the widget drew a number the store does not hold.
            val acceptable = setOf(snapshot.daysLeft(before), snapshot.daysLeft(after))
            assertTrue("$rendered is not the day count the store holds", rendered.toLong() in acceptable)
            assertFits(frame)
            assertTrue("the day count never painted", painted(frame, R.id.widget_days, DAYS_COLOR) > 0)
            capture(context, "days-to-go", frame)
        }
    }

    @Test
    fun rendersTheTargetDayOnceTheCountdownHasRunOut() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        seeded(
            context,
            """{"title":"GRADUATION DAY","target":"2020-05-15T13:00:00Z","timeZone":"America/New_York","dateLabel":"MAY 15, 2020 · 9:00 AM EDT"}"""
        ) {
            val frame = drawWidget(context)
            assertEquals("000", text(frame, R.id.widget_days))
            assertEquals("THE DAY IS HERE", text(frame, R.id.widget_label))
            assertFits(frame)
            assertTrue("the target day never painted", painted(frame, R.id.widget_label, LABEL_COLOR) > 0)
            capture(context, "the-day-is-here", frame)
        }
    }

    /**
     * Seeds the store the way the sync worker does and puts the previous preferences back, because
     * the widget reads process-wide preferences that other instrumented tests also see.
     */
    private fun seeded(
        context: Context,
        payload: String,
        check: (CountdownSnapshot) -> Unit
    ) {
        val prefs = context.getSharedPreferences("dq_countdown", Context.MODE_PRIVATE)
        val previous = prefs.all
        val origin = CountdownStore.activeOrigin(context)
        try {
            prefs.edit().clear().commit()
            CountdownStore.save(context, origin, JSONObject(payload))
            check(CountdownStore.snapshot(context, origin))
        } finally {
            val editor = prefs.edit().clear()
            // The store only ever writes strings, so the restore needs no other branch.
            previous.forEach { (key, value) -> if (value is String) editor.putString(key, value) }
            editor.commit()
        }
    }

    /**
     * The declared minimum is the frame a launcher may hand out, so it is the strict case: content
     * that overflows here is content the user sees cut off on a two-cell widget.
     */
    private fun declaredSize(context: Context): Pair<Int, Int> {
        val parser = context.resources.getXml(R.xml.quest_countdown_widget_info)
        try {
            while (parser.eventType != XmlPullParser.START_TAG) parser.next()
            val attributes =
                context.resources.obtainAttributes(
                    parser as AttributeSet,
                    intArrayOf(android.R.attr.minWidth, android.R.attr.minHeight)
                )
            val width = attributes.getDimensionPixelSize(0, 0)
            val height = attributes.getDimensionPixelSize(1, 0)
            attributes.recycle()
            require(width > 0 && height > 0) { "the provider declares no minimum widget size" }
            return width to height
        } finally {
            parser.close()
        }
    }

    private fun drawWidget(context: Context): Frame {
        val (width, height) = declaredSize(context)
        val root = QuestCountdownWidget.render(context).apply(context, FrameLayout(context))
        root.measure(
            View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY)
        )
        root.layout(0, 0, width, height)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        root.draw(Canvas(bitmap))
        return Frame(root, bitmap, width, height)
    }

    private fun text(
        frame: Frame,
        id: Int
    ): String =
        frame.root
            .findViewById<TextView>(id)
            .text
            .toString()

    private fun assertFits(frame: Frame) {
        val root = frame.root
        assertEquals(frame.width, root.width)
        assertEquals(frame.height, root.height)
        everyTextView(root) { view ->
            val text = view.text.toString()
            assertTrue("$text starts above the widget", view.top >= 0)
            assertTrue("$text runs past the bottom of the widget", view.bottom <= root.height)
            val available = view.width - view.paddingLeft - view.paddingRight
            val needed = ceil(view.paint.measureText(text)).toInt()
            assertTrue("$text needs ${needed}px and only ${available}px are available", needed <= available)
            // A TextView can sit inside the widget while its glyphs do not: the width and ellipsis
            // checks alone would accept a line that is cut off at the top or the bottom.
            val content = view.height - view.paddingTop - view.paddingBottom
            val layout = view.layout
            if (layout != null) {
                assertTrue("$text is taller (${layout.height}px) than its ${content}px box", layout.height <= content)
                for (line in 0 until layout.lineCount) {
                    assertEquals("$text is ellipsized on line $line", 0, layout.getEllipsisCount(line))
                    assertTrue("line $line of $text is clipped", layout.getLineBottom(line) <= content)
                }
            }
        }
    }

    private fun everyTextView(
        view: View,
        check: (TextView) -> Unit
    ) {
        if (view is TextView) check(view)
        if (view !is ViewGroup) return
        for (index in 0 until view.childCount) everyTextView(view.getChildAt(index), check)
    }

    /** Counts the pixels of one colour inside a view, which is how "the text was painted" is proven. */
    private fun painted(
        frame: Frame,
        id: Int,
        color: Int
    ): Int {
        val view = frame.root.findViewById<View>(id)
        if (view.width <= 0 || view.height <= 0) return 0
        val pixels = IntArray(view.width * view.height)
        frame.bitmap.getPixels(pixels, 0, view.width, view.left, view.top, view.width, view.height)
        return pixels.count { it == color }
    }

    private fun capture(
        context: Context,
        name: String,
        frame: Frame
    ) {
        val directory = File(context.getExternalFilesDir(null), "widget-captures").apply { mkdirs() }
        val file = File(directory, "countdown-$name.png")
        file.outputStream().use { frame.bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
        println("countdown widget capture: ${file.absolutePath} ${frame.width}x${frame.height}")
    }

    private class Frame(
        val root: View,
        val bitmap: Bitmap,
        val width: Int,
        val height: Int
    )

    private companion object {
        const val DAYS_COLOR = 0xFFFFD46C.toInt()
        const val LABEL_COLOR = 0xFFFFF3D8.toInt()
    }
}
