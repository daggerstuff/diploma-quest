package com.diplomaquest.nativeapp

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ArcadeRevealTest {
    private fun visible(
        top: Float,
        bottom: Float,
        viewportTop: Float,
        viewportBottom: Float
    ) = top >= viewportTop && bottom <= viewportBottom

    @Test
    fun bannerAboveTheViewportScrollsBackByItsShortfall() {
        assertEquals(-100f, revealDelta(0f, 40f, 100f, 300f), 0f)
    }

    @Test
    fun bannerBelowTheViewportScrollsForwardByItsOverhang() {
        assertEquals(160f, revealDelta(400f, 460f, 100f, 300f), 0f)
    }

    @Test
    fun bannerAlreadyInsideTheViewportNeedsNoMovement() {
        assertEquals(0f, revealDelta(120f, 180f, 100f, 300f), 0f)
    }

    @Test
    fun bannerTallerThanTheViewportAlignsToTheTop() {
        assertEquals(-150f, revealDelta(50f, 600f, 200f, 300f), 0f)
    }

    @Test
    fun calmRevealShowsTheOutcomeWhereTheJumpToThePageEndLeftItOut() {
        // A short stacked window: the finished spin's banner lands just below the visible band and
        // the deck folds underneath it. The reveal used to jump to the end of the page, which
        // carried the banner above the band, so the player never saw what the spin paid.
        val viewportTop = 100f
        val viewportBottom = 300f
        val bannerTop = 400f
        val bannerBottom = 460f
        val scrollValue = 0
        val maxValue = 700

        val oldJump = (maxValue - scrollValue).toFloat()
        assertFalse(
            "jumping to the end of the page has to hide the outcome for this to prove the change",
            visible(bannerTop - oldJump, bannerBottom - oldJump, viewportTop, viewportBottom)
        )

        val reveal = revealDelta(bannerTop, bannerBottom, viewportTop, viewportBottom)
        assertTrue(
            "the calm reveal has to put the outcome inside the visible band",
            visible(bannerTop - reveal, bannerBottom - reveal, viewportTop, viewportBottom)
        )
    }

    @Test
    fun revealTargetStaysInsideThePage() {
        assertEquals(0, revealScrollTarget(0, -40f, 700))
        assertEquals(700, revealScrollTarget(600, 300f, 700))
        assertEquals(660, revealScrollTarget(500, 160f, 700))
    }
}
