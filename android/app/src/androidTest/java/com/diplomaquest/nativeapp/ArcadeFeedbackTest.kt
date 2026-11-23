package com.diplomaquest.nativeapp

import android.app.NotificationManager
import android.content.Context
import android.media.AudioManager
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ArcadeFeedbackTest {
    private class FeedbackView(
        context: Context
    ) : View(context) {
        val effects = mutableListOf<Int>()

        override fun performHapticFeedback(feedbackConstant: Int): Boolean {
            effects.add(feedbackConstant)
            return true
        }
    }

    @Test fun nativeSoundPoolAcceptsSynthesizedAudioAndRejectsMutedOrBackgroundCues() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val audio = context.getSystemService(AudioManager::class.java)
        assertEquals(AudioManager.RINGER_MODE_NORMAL, audio.ringerMode)
        assertTrue("Test device must have media volume", audio.getStreamVolume(AudioManager.STREAM_MUSIC) > 0)
        lateinit var feedback: ArcadeFeedback
        val activity = ActivityScenario.launch(MainActivity::class.java)
        activity.onActivity {
            feedback = ArcadeFeedback(it.window.decorView)
            feedback.update(true, false, true)
            feedback.setResumed(true)
        }

        fun play(cue: ArcadeCue): Int {
            var stream = 0
            instrumentation.runOnMainSync { stream = feedback.play(cue) }
            return stream
        }
        try {
            runBlocking { withContext(Dispatchers.Main) { feedback.prepare() } }
            var ready = false
            val deadline = SystemClock.elapsedRealtime() + 5000
            while (!ready && SystemClock.elapsedRealtime() < deadline) {
                instrumentation.runOnMainSync { ready = feedback.samplesReady }
                if (!ready) Thread.sleep(10)
            }
            assertTrue("Native SoundPool loaded the actual synthesized WAVs", ready)
            assertTrue("Native SoundPool must accept the synthesized jackpot", play(ArcadeCue.JACKPOT) > 0)
            instrumentation.runOnMainSync { feedback.update(false, false, true) }
            assertEquals("Muted cue must not start native audio", 0, play(ArcadeCue.JACKPOT))
            instrumentation.runOnMainSync { feedback.update(true, false, true) }
            assertTrue("Unmuting must permit a fresh native cue", play(ArcadeCue.JACKPOT) > 0)
            instrumentation.runOnMainSync { feedback.setResumed(false) }
            assertEquals("Background cue must not start native audio", 0, play(ArcadeCue.DIG))
            instrumentation.runOnMainSync {
                feedback.setResumed(true)
                feedback.update(true, false, false)
            }
            assertEquals("Hidden arcade must not start native audio", 0, play(ArcadeCue.DIG))
            instrumentation.runOnMainSync { feedback.update(true, false, true) }
            assertTrue("Foreground arcade must accept a fresh dig cue", play(ArcadeCue.DIG) > 0)
            instrumentation.runOnMainSync { feedback.release() }
            assertEquals("Released native player must reject cues", 0, play(ArcadeCue.JACKPOT))
        } finally {
            instrumentation.runOnMainSync { feedback.release() }
            activity.close()
        }
    }

    @Test fun hapticPreferenceVisibilityAndLifecycleGateDispatchWithoutReplaying() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        instrumentation.runOnMainSync {
            val context = instrumentation.targetContext
            assertEquals(
                "Device must permit haptics",
                AudioManager.RINGER_MODE_NORMAL,
                context.getSystemService(AudioManager::class.java).ringerMode
            )
            assertEquals(
                "Device must permit feedback",
                NotificationManager.INTERRUPTION_FILTER_ALL,
                context.getSystemService(NotificationManager::class.java).currentInterruptionFilter
            )
            val view = FeedbackView(context)
            val feedback = ArcadeFeedback(view)
            try {
                feedback.update(false, true, true)
                feedback.setResumed(true)
                feedback.play(ArcadeCue.REEL_STOP)
                assertEquals(listOf(HapticFeedbackConstants.CLOCK_TICK), view.effects)
                view.effects.clear()
                feedback.update(false, false, true)
                feedback.play(ArcadeCue.HIT)
                feedback.update(false, true, false)
                feedback.play(ArcadeCue.DIG)
                feedback.update(false, true, true)
                feedback.setResumed(false)
                feedback.play(ArcadeCue.JACKPOT)
                feedback.setResumed(true)
                assertEquals(emptyList<Int>(), view.effects)
                feedback.play(ArcadeCue.HIT)
                assertEquals(listOf(HapticFeedbackConstants.LONG_PRESS), view.effects)
            } finally {
                feedback.release()
            }
        }
    }

    @Test fun releasedFeedbackCannotDispatchEvenIfReactivated() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        instrumentation.runOnMainSync {
            val view = FeedbackView(instrumentation.targetContext)
            val feedback = ArcadeFeedback(view)
            feedback.release()
            feedback.update(true, true, true)
            feedback.setResumed(true)
            ArcadeCue.entries.forEach(feedback::play)
            feedback.release()
            assertEquals(emptyList<Int>(), view.effects)
        }
    }
}
