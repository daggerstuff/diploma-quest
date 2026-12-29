package com.diplomaquest.nativeapp

import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

internal enum class ArcadeCue { SPIN, REEL_STOP, COINS, JACKPOT, HIT, DESTROY, DIG, EMPTY_DIG, SHIELD, COUNTER, ANTICIPATE, BIG_WIN }

internal object ArcadeSynth {
    const val SAMPLE_RATE = 22_050

    private data class Note(
        val hz: Double,
        val endHz: Double = hz,
        val seconds: Double = 0.085
    )

    fun wav(cue: ArcadeCue): ByteArray {
        val notes =
            when (cue) {
                ArcadeCue.SPIN -> listOf(Note(330.0), Note(440.0), Note(660.0))

                ArcadeCue.REEL_STOP -> listOf(Note(660.0, 440.0, 0.055))

                ArcadeCue.COINS -> listOf(Note(880.0), Note(1174.66), Note(1567.98))

                ArcadeCue.JACKPOT -> listOf(Note(523.25), Note(659.25), Note(783.99), Note(1046.5, seconds = 0.18))

                ArcadeCue.HIT -> listOf(Note(180.0, 55.0, 0.16))

                ArcadeCue.DESTROY -> listOf(Note(220.0, 65.0, 0.14), Note(130.0, 35.0, 0.25))

                ArcadeCue.DIG -> listOf(Note(240.0, 100.0, 0.09), Note(480.0, seconds = 0.055))

                ArcadeCue.EMPTY_DIG -> listOf(Note(220.0, 150.0, 0.11))

                ArcadeCue.SHIELD -> listOf(Note(523.25), Note(783.99), Note(1046.5))

                ArcadeCue.COUNTER -> listOf(Note(392.0), Note(329.63), Note(261.63, seconds = 0.12))

                // Rising triplet under the last reel when it decides the outcome.
                ArcadeCue.ANTICIPATE -> listOf(Note(440.0, seconds = 0.09), Note(554.37, seconds = 0.09), Note(659.25, seconds = 0.12))

                // T2 big win: the coin chime plus a held top note.
                ArcadeCue.BIG_WIN -> listOf(Note(880.0), Note(1174.66), Note(1567.98), Note(2093.0, seconds = 0.16))
            }
        val sampleCount = notes.sumOf { (it.seconds * SAMPLE_RATE).toInt() }
        val dataSize = sampleCount * 2
        val buffer = ByteBuffer.allocate(44 + dataSize).order(ByteOrder.LITTLE_ENDIAN)
        buffer.put("RIFF".toByteArray(Charsets.US_ASCII)).putInt(36 + dataSize)
        buffer.put("WAVEfmt ".toByteArray(Charsets.US_ASCII)).putInt(16)
        buffer
            .putShort(1)
            .putShort(1)
            .putInt(SAMPLE_RATE)
            .putInt(SAMPLE_RATE * 2)
        buffer.putShort(2).putShort(16)
        buffer.put("data".toByteArray(Charsets.US_ASCII)).putInt(dataSize)
        for (note in notes) {
            val count = (note.seconds * SAMPLE_RATE).toInt()
            var phase = 0.0
            for (i in 0 until count) {
                val progress = i.toDouble() / (count - 1)
                val attack = min(1.0, i / (SAMPLE_RATE * 0.005))
                val release = min(1.0, (count - 1 - i) / (SAMPLE_RATE * 0.025))
                val envelope = attack * release * (1.0 - 0.45 * progress)
                val wave = sin(phase) + 0.22 * sin(phase * 3) + 0.1 * sin(phase * 5)
                buffer.putShort((wave * envelope * 10_000).toInt().toShort())
                phase += 2 * PI * (note.hz + (note.endHz - note.hz) * progress) / SAMPLE_RATE
            }
        }
        return buffer.array()
    }
}
