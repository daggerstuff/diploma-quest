package com.diplomaquest.nativeapp

import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

// The focus timer is a small state machine: server-owned sessions, a local elapsed-realtime
// display, pause/resume, the break phase and the one-save path. Keeping it out of the
// ViewModel lets the screens keep reading focusState and calling the same actions.
internal class FocusController(
    private val scope: CoroutineScope,
    private val api: QuestApi,
    private val store: FocusSnapshotStore,
    private val isWorking: () -> Boolean,
    private val setWorking: (Boolean) -> Unit,
    private val onError: (String) -> Unit,
    private val onToast: (String) -> Unit,
    private val onBootstrap: (JSONObject) -> Unit,
    private val playerXp: () -> Long,
    private val onLevelUp: (Long, String, Long) -> Unit,
    private val onCelebrate: (CelebrationBeat, Long) -> Unit = { _, _ -> },
    private val generation: () -> Long = { 0L },
    private val nowWall: () -> Long = System::currentTimeMillis
) {
    // Elapsed realtime cannot be advanced by adjusting the device wall clock.
    // This is UX-level validation only: server-side attestations will be required for anti-abuse.
    var state by mutableStateOf(FocusTimerState())
        private set
    private var tickerJob: Job? = null
    private var sessionId: String? = null
    private var accumulatedPhaseMs = 0L
    private var activeSegmentStartMs: Long? = null

    init {
        restore()
    }

    fun selectPreset(preset: FocusPreset) {
        if (isWorking() || state.phase != FocusPhase.IDLE) return
        state =
            state.copy(
                preset = preset,
                remainingMs = preset.durationMs,
                totalPhaseMs = preset.durationMs,
                elapsedStudyMs = 0L
            )
    }

    fun selectCourse(courseId: String) {
        if (isWorking() || state.phase != FocusPhase.IDLE) return
        state = state.copy(selectedCourseId = courseId.trim().take(24))
    }

    fun start() {
        if (isWorking() || state.phase != FocusPhase.IDLE) return
        scope.launch { startSession() }
    }

    /** Starts the server-owned session and reports whether the server accepted it. */
    suspend fun startSession(): Boolean {
        if (isWorking() || state.phase != FocusPhase.IDLE) {
            onError("Finish the running timer first")
            return false
        }
        // The server issues the session and owns the clock; the local timer only shows it.
        setWorking(true)
        onError("")
        return try {
            // A failed reset keeps its token; release that session before opening a new one.
            sessionId?.let { stale ->
                val cancelled =
                    runCatching { api.action("focus/cancel", payload("sessionId" to stale)) }.isSuccess
                if (cancelled) sessionId = null
            }
            val payload = JSONObject().put("preset", state.preset.serverPreset)
            if (state.selectedCourseId.isNotBlank()) {
                payload.put("course_id", state.selectedCourseId)
            }
            val session = api.action("focus/start", payload)
            val id = session.optString("sessionId")
            if (id.isBlank()) throw IllegalStateException("The server did not start the timer")
            sessionId = id
            accumulatedPhaseMs = 0L
            activeSegmentStartMs = SystemClock.elapsedRealtime()
            state =
                state.copy(
                    phase = FocusPhase.FOCUS_RUNNING,
                    remainingMs = state.preset.durationMs,
                    totalPhaseMs = state.preset.durationMs,
                    elapsedStudyMs = 0L,
                    completedPomodoros = 0
                )
            persist()
            startTicker()
            true
        } catch (e: Exception) {
            onError(e.message ?: "Could not start focus session")
            false
        } finally {
            setWorking(false)
        }
    }

    /** The labelled fallback for studying away from the phone. */
    fun recordOffline() {
        if (isWorking()) return
        scope.launch {
            setWorking(true)
            onError("")
            val beforeXp = playerXp()
            try {
                val payload = JSONObject().put("preset", state.preset.serverPreset)
                if (state.selectedCourseId.isNotBlank()) payload.put("course_id", state.selectedCourseId)
                val receipt = api.action("focus", payload)
                onBootstrap(api.call("bootstrap"))
                onToast("Offline session recorded")
                onLevelUp(beforeXp, "focus", receipt.optInt("coins").toLong())
            } catch (e: Exception) {
                onError(e.message ?: "Could not record focus session")
            } finally {
                setWorking(false)
            }
        }
    }

    fun pause() {
        val current = state
        if (!current.isRunning) return
        val now = SystemClock.elapsedRealtime()
        accumulatedPhaseMs = FocusTimerCalculator.computeElapsedMs(accumulatedPhaseMs, activeSegmentStartMs, now)
        activeSegmentStartMs = null
        tickerJob?.cancel()
        val pausedPhase = if (current.isBreakActive) FocusPhase.BREAK_PAUSED else FocusPhase.FOCUS_PAUSED
        val remaining = FocusTimerCalculator.computeRemainingMs(current.totalPhaseMs, accumulatedPhaseMs, null, now)
        state =
            current.copy(
                phase = pausedPhase,
                remainingMs = remaining,
                elapsedStudyMs = if (current.isFocusActive) accumulatedPhaseMs else current.elapsedStudyMs
            )
        persist()
    }

    fun resume() {
        val current = state
        if (!current.isPaused) return
        activeSegmentStartMs = SystemClock.elapsedRealtime()
        state = current.copy(phase = if (current.isBreakActive) FocusPhase.BREAK_RUNNING else FocusPhase.FOCUS_RUNNING)
        persist()
        startTicker()
    }

    fun cancel() {
        val session = sessionId
        sessionId = null
        tickerJob?.cancel()
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        state =
            state.copy(
                phase = FocusPhase.IDLE,
                remainingMs = state.preset.durationMs,
                totalPhaseMs = state.preset.durationMs,
                elapsedStudyMs = 0L,
                completedPomodoros = 0
            )
        persist()
        // Reset releases the server-owned timer so the next block can start immediately.
        if (session != null) {
            setWorking(true)
            scope.launch {
                val cancelled =
                    runCatching { api.action("focus/cancel", payload("sessionId" to session)) }.isSuccess
                if (!cancelled && sessionId == null) {
                    // Only a failed cancel needs the token back; a spent token would make the next
                    // Start send a redundant request. A failed refresh must not restore it.
                    sessionId = session
                } else if (cancelled) {
                    runCatching { onBootstrap(api.call("bootstrap")) }
                }
                setWorking(false)
            }
        }
    }

    fun skipBreak() {
        if (!state.isBreakActive) return
        cancel()
    }

    private fun startTicker() {
        tickerJob?.cancel()
        tickerJob =
            scope.launch {
                while (true) {
                    delay(250)
                    val current = state
                    if (!current.isRunning) break
                    val now = SystemClock.elapsedRealtime()
                    val elapsed = FocusTimerCalculator.computeElapsedMs(accumulatedPhaseMs, activeSegmentStartMs, now)
                    val remaining = FocusTimerCalculator.computeRemainingMs(current.totalPhaseMs, accumulatedPhaseMs, activeSegmentStartMs, now)
                    state =
                        current.copy(
                            remainingMs = remaining,
                            elapsedStudyMs = if (current.isFocusActive) elapsed.coerceAtMost(current.totalPhaseMs) else current.elapsedStudyMs
                        )
                    if (remaining == 0L) {
                        if (current.phase == FocusPhase.FOCUS_RUNNING) {
                            completePhase(current.copy(elapsedStudyMs = current.totalPhaseMs))
                        } else if (current.phase == FocusPhase.BREAK_RUNNING) {
                            accumulatedPhaseMs = 0L
                            activeSegmentStartMs = null
                            state =
                                state.copy(
                                    phase = FocusPhase.IDLE,
                                    remainingMs = state.preset.durationMs,
                                    totalPhaseMs = state.preset.durationMs,
                                    elapsedStudyMs = 0L
                                )
                            onToast("Recharge break complete — ready for the next block.")
                        }
                        break
                    }
                }
            }
    }

    private fun completePhase(completedState: FocusTimerState) {
        tickerJob?.cancel()
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        state = completedState.copy(phase = FocusPhase.SAVING, remainingMs = 0L)
        scope.launch {
            setWorking(true)
            onError("")
            val beforeXp = playerXp()
            val gen = generation()
            try {
                val payload = JSONObject()
                val session = sessionId
                val receipt =
                    if (session != null) {
                        payload.put("sessionId", session)
                        api.action("focus/complete", payload)
                    } else {
                        payload.put("preset", completedState.preset.serverPreset)
                        if (completedState.selectedCourseId.isNotBlank()) payload.put("course_id", completedState.selectedCourseId)
                        api.action("focus", payload)
                    }
                sessionId = null
                persist()
                if (session != null) {
                    // Only the timed server session earns the celebration beat; emit it from
                    // the receipt before the refresh so a failed sync cannot swallow the payout.
                    onCelebrate(
                        CelebrationBeats.focusComplete(
                            xp = receipt.optInt("xp"),
                            coins = receipt.optInt("coins"),
                            tickets = receipt.optInt("spins")
                        ),
                        gen
                    )
                }
                try {
                    onBootstrap(api.call("bootstrap"))
                } catch (e: Exception) {
                    // The server already committed the payout; keep the timer moving and
                    // surface the refresh failure instead of resetting a saved session.
                    onError(e.message ?: "Saved, but could not refresh")
                }
                onToast("Focus session recorded")
                onLevelUp(beforeXp, "focus", receipt.optInt("coins").toLong())
                accumulatedPhaseMs = 0L
                activeSegmentStartMs = SystemClock.elapsedRealtime()
                state =
                    state.copy(
                        phase = FocusPhase.BREAK_RUNNING,
                        remainingMs = FocusTimerCalculator.BREAK_DURATION_MS,
                        totalPhaseMs = FocusTimerCalculator.BREAK_DURATION_MS,
                        completedPomodoros = state.completedPomodoros + 1
                    )
                startTicker()
            } catch (e: Exception) {
                onError(e.message ?: "Could not save focus session")
                cancel()
            } finally {
                setWorking(false)
            }
        }
    }

    fun reset() {
        tickerJob?.cancel()
        tickerJob = null
        sessionId = null
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        state = FocusTimerState()
        persist()
    }

    fun dispose() {
        tickerJob?.cancel()
        tickerJob = null
    }

    suspend fun releaseServerSession() {
        val session = sessionId ?: return
        tickerJob?.cancel()
        tickerJob = null
        sessionId = null
        persist()
        runCatching { api.action("focus/cancel", payload("sessionId" to session)) }
    }

    private fun persist() {
        val session = sessionId
        if (session == null) {
            store.clear()
            return
        }
        val current = state
        store.save(
            FocusPersistence.encode(
                FocusSnapshot(
                    sessionId = session,
                    preset = current.preset,
                    phase = current.phase,
                    selectedCourseId = current.selectedCourseId,
                    totalPhaseMs = current.totalPhaseMs,
                    remainingMs = current.remainingMs,
                    accumulatedMs = accumulatedPhaseMs,
                    segmentStartElapsedMs = if (current.isRunning) activeSegmentStartMs else null,
                    elapsedStudyMs = current.elapsedStudyMs,
                    completedPomodoros = current.completedPomodoros,
                    savedAtWallMs = nowWall()
                )
            )
        )
    }

    private fun restore() {
        val raw = store.load() ?: return
        val snapshot = FocusPersistence.decode(raw)
        if (snapshot == null) {
            store.clear()
            return
        }
        if (FocusPersistence.isStale(snapshot, nowWall())) {
            store.clear()
            scope.launch {
                runCatching { api.action("focus/cancel", payload("sessionId" to snapshot.sessionId)) }
            }
            return
        }
        sessionId = snapshot.sessionId
        val remaining =
            FocusPersistence.remainingAfterRestore(snapshot, SystemClock.elapsedRealtime(), nowWall())
        accumulatedPhaseMs = (snapshot.totalPhaseMs - remaining).coerceAtLeast(0L)
        val phase = if (snapshot.phase == FocusPhase.SAVING) FocusPhase.FOCUS_RUNNING else snapshot.phase
        state =
            FocusTimerState(
                preset = snapshot.preset,
                phase = phase,
                selectedCourseId = snapshot.selectedCourseId,
                remainingMs = if (snapshot.phase == FocusPhase.SAVING) 0L else remaining,
                totalPhaseMs = snapshot.totalPhaseMs,
                elapsedStudyMs = snapshot.elapsedStudyMs,
                completedPomodoros = snapshot.completedPomodoros
            )
        if (phase == FocusPhase.FOCUS_RUNNING || phase == FocusPhase.BREAK_RUNNING) {
            activeSegmentStartMs = SystemClock.elapsedRealtime()
            startTicker()
        } else {
            activeSegmentStartMs = null
        }
    }
}
