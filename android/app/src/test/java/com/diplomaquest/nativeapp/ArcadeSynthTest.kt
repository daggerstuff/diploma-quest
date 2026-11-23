package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.sound.sampled.AudioSystem
import kotlin.math.abs
import kotlin.math.sqrt

class ArcadeSynthTest {
    @Test fun everyCueDecodesAsAudibleShortMonoPcm() {
        for (cue in ArcadeCue.entries) {
            val wav = ArcadeSynth.wav(cue)
            AudioSystem.getAudioInputStream(wav.inputStream()).use { audio ->
                assertEquals(cue.name, 22_050f, audio.format.sampleRate, 0f)
                assertEquals(cue.name, 1, audio.format.channels)
                assertEquals(cue.name, 16, audio.format.sampleSizeInBits)
                val samples = samples(audio.readAllBytes())
                val rms = sqrt(samples.sumOf { it.toDouble() * it } / samples.size)
                assertTrue("$cue must be audible without clipping: rms=$rms", rms in 1_000.0..10_000.0)
                assertTrue("$cue must be brief", samples.size in 882..13_230)
            }
        }
    }

    @Test fun cueEnvelopesStartAndEndAtSilenceWithSoftEdges() {
        for (cue in ArcadeCue.entries) {
            val wav = ArcadeSynth.wav(cue)
            val samples = samples(wav.copyOfRange(44, wav.size))
            assertEquals(cue.name, 0, samples.first())
            assertEquals(cue.name, 0, samples.last())
            assertTrue("$cue attack must fade in", samples.take(22).maxOf { abs(it) } < 2_500)
            assertTrue("$cue release must fade out", samples.takeLast(22).maxOf { abs(it) } < 600)
        }
    }

    @Test fun coinNotesMeetAtSilenceInsteadOfClicking() {
        val wav = ArcadeSynth.wav(ArcadeCue.COINS)
        val samples = samples(wav.copyOfRange(44, wav.size))
        val noteSize = (0.085 * 22_050).toInt()
        for (boundary in listOf(noteSize, noteSize * 2)) {
            assertEquals("Note tail", 0, samples[boundary - 1])
            assertEquals("Note onset", 0, samples[boundary])
        }
    }

    @Test fun coinNotesRiseThroughRecognizableMusicalPitches() {
        val wav = ArcadeSynth.wav(ArcadeCue.COINS)
        val samples = samples(wav.copyOfRange(44, wav.size))
        val noteSize = (0.085 * 22_050).toInt()
        for ((index, pitch) in listOf(880.0, 1174.66, 1567.98).withIndex()) {
            val note = samples.subList(index * noteSize + 200, (index + 1) * noteSize - 200)
            val crossings = note.zipWithNext().count { (a, b) -> a <= 0 && b > 0 }
            val measured = crossings * 22_050.0 / note.size
            assertEquals("Coin note ${index + 1}", pitch, measured, 20.0)
        }
    }

    private fun samples(bytes: ByteArray): List<Int> {
        val buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
        return List(bytes.size / 2) { buffer.short.toInt() }
    }
}
