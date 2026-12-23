package com.diplomaquest.nativeapp

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.runtime.*
import kotlinx.coroutines.delay
import org.json.JSONObject

@Stable
internal class ArcadePresentation(
    private val vm: QuestViewModel,
    private val feedback: ArcadeFeedback
) {
    var phase by mutableStateOf(ArcadePhase.READY)
        private set
    var camp by mutableStateOf(ArcadeCamp.from(vm.casino))
        private set
    var raid by mutableStateOf(ArcadeRaid.from(vm.casino.optJSONObject("raid")))
        private set
    var turn by mutableStateOf(ArcadeTurn.from(vm.lastSpin))
        private set
    var digReceipt by mutableStateOf(vm.lastDig?.takeIf { it.has("hole") && it.has("loot") })
        private set
    var gambleResult by mutableStateOf(vm.lastDig?.takeIf { it.has("payout") && it.has("casino") })
        private set
    val history = mutableStateListOf<ArcadeTurn>()
    var pendingSpin by mutableStateOf(false)
        private set
    var pendingDig by mutableStateOf<Int?>(null)
        private set
    var stopped by mutableIntStateOf(3)
        private set
    var coins by mutableIntStateOf(vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: 0)
        private set
    var readError by mutableStateOf("")
        private set
    var deferredSpin by mutableStateOf(false)
    var deferredDig by mutableStateOf<Int?>(null)
        private set
    val impact = Animatable(1f)
    val celebration = Animatable(1f)
    private var previousSpin = vm.lastSpin
    private var previousDig = vm.lastDig
    private var started = 0L
    private var beforeCamp = camp
    private var ownerKey = playerKey(vm.state)
    val busy get() = pendingSpin || pendingDig != null

    // The dock offers FINISH YOUR RAID until the raid is settled (banked or lost); the
    // casino journey depends on that staying up while a raid is pending.
    val activeRaid get() = raid?.settled == false

    // The server keeps a raid only while its loot is unsettled, so the latest bootstrap
    // is the authority on whether the prize can still be taken; the local copy can lag.
    val serverRaidOpen get() = vm.casino.optJSONObject("raid") != null

    fun spin() {
        if (vm.error.isNotEmpty()) return
        if (busy || activeRaid) return
        if (vm.working) {
            deferredSpin = true
            return
        }
        deferredSpin = false
        readError = ""
        beforeCamp = camp
        previousSpin = vm.lastSpin
        if (raid?.complete != true) {
            raid = null
            digReceipt = null
        }
        gambleResult = null
        started = SystemClock.elapsedRealtime()
        stopped = 0
        pendingSpin = true
        phase = ArcadePhase.ROLLING
        feedback.play(ArcadeCue.SPIN)
        vm.spinSlots()
    }

    fun resumeDeferredSpin() {
        if (deferredSpin) spin()
    }

    fun resumeDeferredDig() {
        val index = deferredDig ?: return
        deferredDig = null
        dig(index)
    }

    fun gamble(risk: Boolean) {
        if (busy || vm.working) return
        raid = null
        digReceipt = null
        gambleResult = null
        phase = ArcadePhase.READY
        if (risk) feedback.play(ArcadeCue.DIG)
        vm.gambleRaid(risk)
    }

    fun dig(index: Int) {
        val board = raid ?: return
        if (busy || board.complete || index !in board.spots.indices || board.spots[index].dug) return
        if (vm.working) {
            deferredDig = index
            return
        }
        deferredDig = null
        previousDig = vm.lastDig
        gambleResult = null
        started = SystemClock.elapsedRealtime()
        pendingDig = index
        phase = ArcadePhase.DIGGING
        feedback.play(ArcadeCue.DIG)
        vm.digSpot(index)
    }

    suspend fun revealSpin(
        receipt: JSONObject?,
        calm: Boolean,
        turbo: Boolean,
        foreground: Boolean
    ) {
        if (receipt === previousSpin) return
        if (receipt == null) {
            if (!pendingSpin || vm.working) return
            readError = "Can't read this spin. Sync arcade before playing again."
            pendingSpin = false
            phase = ArcadePhase.READY
            return
        }
        val outcome = ArcadeTurn.from(receipt)
        if (outcome == null) {
            previousSpin = receipt
            if (!pendingSpin) return
            readError = "Can't read this turn. Sync arcade before playing again."
            pendingSpin = false
            stopped = 3
            phase = ArcadePhase.READY
            return
        }
        previousSpin = receipt
        if (!pendingSpin) {
            turn = outcome
            finishSpin(outcome)
            return
        }
        if (!foreground || calm) {
            turn = outcome
            if (foreground) feedback.play(resultCue(outcome))
            finishSpin(outcome)
            return
        }
        delay(((if (turbo) 520 else 1600) - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(0))
        turn = outcome
        repeat(3) { index ->
            stopped = index + 1
            feedback.play(ArcadeCue.REEL_STOP)
            delay(if (turbo) 90 else 260)
        }
        delay(if (turbo) 160 else 480)
        outcome.attack?.let { attack ->
            phase = ArcadePhase.IMPACT
            impact.snapTo(0f)
            impact.animateTo(.35f, tween(if (turbo) 120 else 220))
            feedback.play(ArcadeCue.HIT)
            camp = if (attack.destroyed) beforeCamp.copy(hp = 0) else outcome.camp
            impact.animateTo(1f, tween(if (turbo) 280 else 500))
            if (attack.destroyed) {
                phase = ArcadePhase.COLLAPSE
                feedback.play(ArcadeCue.DESTROY)
                impact.snapTo(0f)
                impact.animateTo(1f, tween(if (turbo) 360 else 800))
                delay(if (turbo) 80 else 200)
                phase = ArcadePhase.NEXT_CAMP
                camp = outcome.camp
                impact.snapTo(0f)
                impact.animateTo(1f, tween(if (turbo) 320 else 650))
            }
        }
        outcome.counter?.let { counter ->
            phase = ArcadePhase.COUNTER
            feedback.play(if (counter.blocked) ArcadeCue.SHIELD else ArcadeCue.COUNTER)
            impact.snapTo(0f)
            impact.animateTo(1f, tween(if (turbo) 260 else 520))
        }
        raid = outcome.raid
        if (outcome.jackpot || outcome.awards.coins > 0 || outcome.awards.spins > 0 || outcome.awards.shields > 0) {
            phase = ArcadePhase.REVEAL
            feedback.play(
                if (outcome.jackpot) {
                    ArcadeCue.JACKPOT
                } else if (outcome.awards.shields > 0) {
                    ArcadeCue.SHIELD
                } else {
                    ArcadeCue.COINS
                }
            )
            celebration.snapTo(0f)
            val celebrationMs =
                when {
                    turbo -> 520
                    outcome.jackpot -> 1100
                    else -> 700
                }
            celebration.animateTo(1f, tween(celebrationMs))
        }
        finishSpin(outcome)
    }

    private suspend fun finishSpin(outcome: ArcadeTurn) {
        camp = outcome.camp
        raid = outcome.raid
        history.add(0, outcome)
        if (history.size > 5) history.removeAt(history.lastIndex)
        impact.snapTo(1f)
        celebration.snapTo(1f)
        stopped = 3
        pendingSpin = false
        phase = ArcadePhase.READY
        coins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: coins
    }

    suspend fun revealDig(
        receipt: JSONObject?,
        calm: Boolean,
        foreground: Boolean
    ) {
        if (receipt === previousDig) {
            if (receipt != null && pendingDig == receipt.optInt("hole", -1)) {
                raid = raid?.reveal(receipt)
                digReceipt = receipt
                pendingDig = null
                phase = ArcadePhase.READY
                coins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: coins
            } else if (pendingDig != null && !vm.working) {
                // No request is in flight, so no reply is coming for this turn. Leaving the
                // flag set keeps `busy` true and disables every remaining tile.
                readError = "Can't read this dig. Sync arcade before playing again."
                pendingDig = null
                phase = ArcadePhase.READY
            }
            return
        }
        if (receipt == null) {
            if (pendingDig == null || vm.working) return
            readError = "Can't read this dig. Sync arcade before playing again."
            pendingDig = null
            phase = ArcadePhase.READY
            return
        }
        if (!receipt.has("hole") || !receipt.has("loot")) {
            previousDig = receipt
            if (pendingDig == null) {
                if (receipt.has("payout") && receipt.has("casino")) {
                    gambleResult = receipt
                    if (foreground) {
                        feedback.play(
                            when {
                                receipt.optBoolean("risk") && receipt.optBoolean("won") && receipt.optInt("payout") > 0 -> ArcadeCue.JACKPOT
                                receipt.optBoolean("risk") -> ArcadeCue.COUNTER
                                receipt.optInt("payout") > 0 -> ArcadeCue.COINS
                                else -> ArcadeCue.EMPTY_DIG
                            }
                        )
                    }
                }
                return
            }
            readError = "Can't read this dig. Sync arcade before playing again."
            pendingDig = null
            phase = ArcadePhase.READY
            return
        }
        if (pendingDig == null) {
            raid = raid?.reveal(receipt)
            previousDig = receipt
            digReceipt = receipt
            return
        }
        if (!calm && foreground) delay((350 - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(0))
        raid = raid?.reveal(receipt)
        previousDig = receipt
        digReceipt = receipt
        if (foreground) feedback.play(if (receipt.optInt("loot") > 0) ArcadeCue.COINS else ArcadeCue.EMPTY_DIG)
        phase = ArcadePhase.REVEAL
        if (!calm && foreground) {
            impact.snapTo(0f)
            impact.animateTo(1f, tween(850))
            if (receipt.optBoolean("done") && receipt.optInt("loot") > 0) {
                feedback.play(ArcadeCue.JACKPOT)
                celebration.snapTo(0f)
                celebration.animateTo(1f, tween(800))
            }
        }
        impact.snapTo(1f)
        celebration.snapTo(1f)
        pendingDig = null
        phase = ArcadePhase.READY
        coins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: coins
    }

    fun syncSettledState() {
        val owner = playerKey(vm.state)
        if (owner != ownerKey) {
            ownerKey = owner
            history.clear()
            turn = null
            raid = null
            digReceipt = null
            gambleResult = null
            deferredSpin = false
            deferredDig = null
            pendingSpin = false
            pendingDig = null
            stopped = 3
            phase = ArcadePhase.READY
        }
        // A reveal in flight has not recorded its award yet, so merging here would hand back a
        // dug hole with no loot and the tile would read DUG instead of its prize.
        if (busy || vm.working || phase == ArcadePhase.REVEAL) return
        camp = ArcadeCamp.from(vm.casino)
        coins = vm.state.optJSONObject("player")?.optInt("arcadeCoins") ?: coins
        val freshRaid = ArcadeRaid.from(vm.casino.optJSONObject("raid"))
        if (freshRaid != null && (raid == null || raid?.digs != freshRaid.digs)) {
            raid = mergeAwards(freshRaid, raid)
        } else if (raid?.complete == true && raid?.settled == false && freshRaid == null) {
            // The server only keeps a raid while its loot is unsettled; once banking clears it, the
            // board is settled locally so the player may spin again.
            raid = raid?.copy(settled = true)
        } else if (freshRaid == null && raid?.complete != true) {
            raid = null
        }
    }

    // The server raid only carries dug flags; keep the loot the local reveal already
    // showed so a bootstrap cannot turn "+2" back into "DUG".
    private fun mergeAwards(
        fresh: ArcadeRaid,
        current: ArcadeRaid?
    ): ArcadeRaid {
        if (current == null) return fresh
        // A failed bootstrap leaves vm.state stale; keep the local reveal if it got
        // further than the server snapshot the UI is reading.
        if (current.digs > fresh.digs) return current
        return fresh.copy(
            spots =
                fresh.spots.mapIndexed { index, spot ->
                    val awarded = current.spots.getOrNull(index)?.awarded
                    if (spot.dug && awarded != null) spot.copy(awarded = awarded) else spot
                }
        )
    }

    fun failPending() {
        if (vm.working || vm.error.isEmpty()) return
        if (pendingSpin && vm.lastSpin === previousSpin) {
            pendingSpin = false
            stopped = 3
            phase = ArcadePhase.READY
        }
        if (pendingDig != null && vm.lastDig === previousDig) {
            pendingDig = null
            phase = ArcadePhase.READY
        }
    }

    fun sync() {
        readError = ""
        vm.refresh()
    }

    private fun resultCue(outcome: ArcadeTurn) =
        when {
            outcome.attack?.destroyed == true -> ArcadeCue.DESTROY
            outcome.attack != null -> ArcadeCue.HIT
            outcome.jackpot -> ArcadeCue.JACKPOT
            outcome.counter?.blocked == true || outcome.awards.shields > 0 -> ArcadeCue.SHIELD
            outcome.counter != null -> ArcadeCue.COUNTER
            outcome.awards.coins > 0 || outcome.awards.spins > 0 -> ArcadeCue.COINS
            else -> ArcadeCue.REEL_STOP
        }
}

private fun playerKey(state: JSONObject): String = state.optJSONObject("player")?.optString("id").orEmpty()

@Composable internal fun rememberArcadePresentation(
    vm: QuestViewModel,
    feedback: ArcadeFeedback,
    calm: Boolean,
    turbo: Boolean,
    foreground: Boolean
): ArcadePresentation {
    val game = remember(vm, feedback) { ArcadePresentation(vm, feedback) }
    // Turbo stays out of the keys: flipping it mid-reveal must not cancel the coroutine, or the
    // in-flight receipt would never reach finishSpin and the spin would hang pending. The next
    // spin picks the new value up when lastSpin changes.
    LaunchedEffect(vm.lastSpin, game.pendingSpin, calm, foreground) { game.revealSpin(vm.lastSpin, calm, turbo, foreground) }
    LaunchedEffect(vm.lastDig, game.pendingDig, calm, foreground) { game.revealDig(vm.lastDig, calm, foreground) }
    LaunchedEffect(vm.error, vm.working) { game.failPending() }
    LaunchedEffect(vm.state, vm.working, game.busy, game.phase) { game.syncSettledState() }
    return game
}
