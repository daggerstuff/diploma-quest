package com.diplomaquest.nativeapp

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException

@Composable
internal fun rememberArcadeFeedback(
    soundEnabled: Boolean,
    hapticsEnabled: Boolean,
    active: Boolean
): ArcadeFeedback {
    val view = LocalView.current
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val feedback = remember(view, lifecycle) { ArcadeFeedback(view) }
    SideEffect { feedback.update(soundEnabled, hapticsEnabled, active) }
    LaunchedEffect(feedback) { feedback.prepare() }
    DisposableEffect(feedback, lifecycle) {
        feedback.setResumed(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
        val observer =
            LifecycleEventObserver { _, _ ->
                feedback.setResumed(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
            }
        lifecycle.addObserver(observer)
        onDispose {
            lifecycle.removeObserver(observer)
            feedback.release()
        }
    }
    return feedback
}

internal class ArcadeFeedback(
    private val view: View
) {
    private val context = view.context.applicationContext
    private val audio = context.getSystemService(AudioManager::class.java)
    private val notifications = context.getSystemService(NotificationManager::class.java)
    private val pool =
        SoundPool
            .Builder()
            .setMaxStreams(6)
            .setAudioAttributes(
                AudioAttributes
                    .Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            ).build()
    private val samples = mutableMapOf<ArcadeCue, Int>()
    private val loaded = mutableSetOf<Int>()
    private val streams = ArrayDeque<Int>()
    private var soundEnabled = false
    private var hapticsEnabled = false
    private var active = false
    private var resumed = false
    private var released = false
    internal val samplesReady: Boolean get() = !released && samples.isNotEmpty() && samples.values.all { it in loaded }
    private val quietReceiver =
        object : BroadcastReceiver() {
            override fun onReceive(
                context: Context,
                intent: Intent
            ) {
                if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY || !soundAllowed()) stop()
            }
        }

    init {
        pool.setOnLoadCompleteListener { _, id, status ->
            if (!released && status == 0) loaded.add(id)
        }
        ContextCompat.registerReceiver(
            context,
            quietReceiver,
            IntentFilter().apply {
                addAction(AudioManager.RINGER_MODE_CHANGED_ACTION)
                addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
                addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED)
            },
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    suspend fun prepare() {
        val files =
            withContext(Dispatchers.IO) {
                try {
                    ArcadeCue.entries.associateWith { cue ->
                        val file = File(context.cacheDir, "arcade-v1-${cue.name}.wav")
                        if (!file.isFile) {
                            val temporary = File.createTempFile("arcade-", ".wav", context.cacheDir)
                            try {
                                temporary.writeBytes(ArcadeSynth.wav(cue))
                                if (!temporary.renameTo(file)) throw IOException("Arcade cache unavailable")
                            } finally {
                                temporary.delete()
                            }
                        }
                        file
                    }
                } catch (_: IOException) {
                    emptyMap()
                }
            }
        if (released) return
        files.forEach { (cue, file) -> samples[cue] = pool.load(file.path, 1) }
    }

    fun update(
        soundEnabled: Boolean,
        hapticsEnabled: Boolean,
        active: Boolean
    ) {
        this.soundEnabled = soundEnabled
        this.hapticsEnabled = hapticsEnabled
        this.active = active
        if (!soundEnabled || !active) stop()
    }

    fun setResumed(resumed: Boolean) {
        this.resumed = resumed
        if (!resumed) stop()
    }

    fun play(cue: ArcadeCue): Int {
        if (released || !active || !resumed) return 0
        if (hapticsEnabled && notifications.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL &&
            audio.ringerMode != AudioManager.RINGER_MODE_SILENT
        ) {
            val effect =
                when (cue) {
                    ArcadeCue.SPIN, ArcadeCue.DIG -> {
                        HapticFeedbackConstants.VIRTUAL_KEY
                    }

                    ArcadeCue.REEL_STOP, ArcadeCue.EMPTY_DIG, ArcadeCue.ANTICIPATE -> {
                        HapticFeedbackConstants.CLOCK_TICK
                    }

                    ArcadeCue.HIT, ArcadeCue.DESTROY, ArcadeCue.COUNTER -> {
                        HapticFeedbackConstants.LONG_PRESS
                    }

                    ArcadeCue.COINS, ArcadeCue.JACKPOT, ArcadeCue.SHIELD, ArcadeCue.BIG_WIN -> {
                        if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
                    }
                }
            view.performHapticFeedback(effect)
        }
        if (!soundEnabled || !soundAllowed()) return 0
        val sample = samples[cue] ?: return 0
        if (sample !in loaded) return 0
        if (streams.size == 6) pool.stop(streams.removeFirst())
        val stream = pool.play(sample, 0.65f, 0.65f, 1, 0, 1f)
        if (stream != 0) streams.addLast(stream)
        return stream
    }

    private fun soundAllowed(): Boolean =
        audio.ringerMode == AudioManager.RINGER_MODE_NORMAL &&
            notifications.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_ALL &&
            audio.getStreamVolume(AudioManager.STREAM_MUSIC) > 0

    private fun stop() {
        if (released) return
        streams.forEach(pool::stop)
        streams.clear()
    }

    fun release() {
        if (released) return
        stop()
        released = true
        context.unregisterReceiver(quietReceiver)
        pool.setOnLoadCompleteListener(null)
        pool.release()
        samples.clear()
        loaded.clear()
    }
}
