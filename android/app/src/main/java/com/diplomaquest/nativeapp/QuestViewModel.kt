package com.diplomaquest.nativeapp

import android.app.Application
import android.net.Uri
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

class QuestViewModel(
    app: Application
) : AndroidViewModel(app) {
    val api = QuestApi(app)
    var state by androidx.compose.runtime.mutableStateOf(JSONObject())
        private set
    var error by androidx.compose.runtime.mutableStateOf("")
    var working by androidx.compose.runtime.mutableStateOf(false)
        private set
    var toast by androidx.compose.runtime.mutableStateOf("")
        private set
    private var sessionGeneration = 0L

    // Every inbox request carries a ticket, so a snapshot that started before a newer one
    // cannot land on top of it; a clear followed by a slow poll must stay cleared.
    private var inboxTicket = 0L
    private var inboxApplied = 0L

    // Quest notes: the server owns the inbox, so this client renders the rows it was handed
    // and reports read, dismiss and clear back instead of keeping a second copy of the truth.
    val notifications get() = state.optJSONObject("notifications") ?: EMPTY_NOTIFICATIONS
    var notificationPanelOpen by androidx.compose.runtime.mutableStateOf(false)
        private set

    // ── coursework drafts (DIP-53) ─────────────────────────────────────────
    // A draft is local work-in-progress: it never implies a submission, a grade or USCI
    // state. The server owns the revision, so a save carries the one this screen last saw
    // and a conflict is shown to the player rather than written over.
    var drafts by androidx.compose.runtime.mutableStateOf(JSONArray())
        private set
    var draftsLoaded by androidx.compose.runtime.mutableStateOf(false)
        private set
    var draftEdit by androidx.compose.runtime.mutableStateOf<DraftEdit?>(null)
        private set
    var draftStatus by androidx.compose.runtime.mutableStateOf("")
        private set
    var draftConflict by androidx.compose.runtime.mutableStateOf<DraftConflict?>(null)
        private set
    private var draftSaveJob: Job? = null

    // ── coursework consent (DIP-57) ─────────────────────────────────────
    // The rows ride bootstrap with the server's own label and detail copy, so a screen
    // renders exactly the words the player agreed to without a second round trip. Only
    // "coursework" is enforced today: the drafts route refuses a save without it, while
    // reads and discards stay open, so withdrawing never traps the player's own text -
    // this client never hides or deletes a draft over a consent state.
    val consent get() = state.optJSONArray("consent") ?: EMPTY_CONSENT
    val courseworkConsent get() = consent.objects().firstOrNull { it.optString("key") == "coursework" }
    val courseworkConsentGranted get() = courseworkConsent?.optBoolean("granted") == true
    var consentBusy by androidx.compose.runtime.mutableStateOf(false)
        private set

    // A save the consent gate refused. The editor keeps the text and renders a one-tap
    // grant next to the server's message; the flag clears when the grant lands.
    var draftConsentBlocked by androidx.compose.runtime.mutableStateOf(false)
        private set
    var draftConsentMessage by androidx.compose.runtime.mutableStateOf("")
        private set

    // ── USCI coursework workspace (DIP-52) ────────────────────────────────
    // The server joins the local curriculum with the pasted school schedule, the last
    // lesson checkpoint and any lesson draft. There is no live USCI read, so every
    // external link is labelled and nothing here submits.
    var workspace by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set

    // Elapsed realtime cannot be advanced by adjusting the device wall clock.
    // This is UX-level validation only: server-side attestations will be required for anti-abuse.
    var focusState by androidx.compose.runtime.mutableStateOf(FocusTimerState())
        private set
    var lastLevelUp by androidx.compose.runtime.mutableStateOf<StudySessionOutcome?>(null)
        private set
    private var focusTickerJob: Job? = null
    private var focusSessionId: String? = null
    private var accumulatedPhaseMs = 0L
    private var activeSegmentStartMs: Long? = null

    fun selectFocusPreset(preset: FocusPreset) {
        if (working || focusState.phase != FocusPhase.IDLE) return
        focusState =
            focusState.copy(
                preset = preset,
                remainingMs = preset.durationMs,
                totalPhaseMs = preset.durationMs,
                elapsedStudyMs = 0L
            )
    }

    fun selectFocusCourse(courseId: String) {
        if (working || focusState.phase != FocusPhase.IDLE) return
        focusState = focusState.copy(selectedCourseId = courseId.trim().take(24))
    }

    fun startFocus() {
        if (working || focusState.phase != FocusPhase.IDLE) return
        viewModelScope.launch { startFocusSession() }
    }

    /** Starts the server-owned session and reports whether the server accepted it. */
    private suspend fun startFocusSession(): Boolean {
        if (working || focusState.phase != FocusPhase.IDLE) {
            error = "Finish the running timer first"
            return false
        }
        // The server issues the session and owns the clock; the local timer only shows it.
        working = true
        error = ""
        return try {
            // A failed reset keeps its token; release that session before opening a new one.
            focusSessionId?.let { stale ->
                val cancelled =
                    runCatching { api.action("focus/cancel", payload("sessionId" to stale)) }.isSuccess
                if (cancelled) focusSessionId = null
            }
            val payload = JSONObject().put("preset", focusState.preset.serverPreset)
            if (focusState.selectedCourseId.isNotBlank()) {
                payload.put("course_id", focusState.selectedCourseId)
            }
            val session = api.action("focus/start", payload)
            val id = session.optString("sessionId")
            if (id.isBlank()) throw IllegalStateException("The server did not start the timer")
            focusSessionId = id
            accumulatedPhaseMs = 0L
            activeSegmentStartMs = SystemClock.elapsedRealtime()
            focusState =
                focusState.copy(
                    phase = FocusPhase.FOCUS_RUNNING,
                    remainingMs = focusState.preset.durationMs,
                    totalPhaseMs = focusState.preset.durationMs,
                    elapsedStudyMs = 0L,
                    completedPomodoros = 0
                )
            startFocusTicker()
            true
        } catch (e: Exception) {
            error = e.message ?: "Could not start focus session"
            false
        } finally {
            working = false
        }
    }

    /** The labelled fallback for studying away from the phone. */
    fun recordOfflineFocus() {
        if (working) return
        viewModelScope.launch {
            working = true
            error = ""
            val beforeXp = playerXp()
            try {
                val payload = JSONObject().put("preset", focusState.preset.serverPreset)
                if (focusState.selectedCourseId.isNotBlank()) payload.put("course_id", focusState.selectedCourseId)
                val receipt = api.action("focus", payload)
                state = api.call("bootstrap")
                toast = "Offline session recorded"
                maybeLevelUp(beforeXp, "focus", receipt.optInt("coins").toLong())
            } catch (e: Exception) {
                error = e.message ?: "Could not record focus session"
            } finally {
                working = false
            }
        }
    }

    fun pauseFocus() {
        val current = focusState
        if (!current.isRunning) return
        val now = SystemClock.elapsedRealtime()
        accumulatedPhaseMs = FocusTimerCalculator.computeElapsedMs(accumulatedPhaseMs, activeSegmentStartMs, now)
        activeSegmentStartMs = null
        focusTickerJob?.cancel()
        val pausedPhase = if (current.isBreakActive) FocusPhase.BREAK_PAUSED else FocusPhase.FOCUS_PAUSED
        val remaining = FocusTimerCalculator.computeRemainingMs(current.totalPhaseMs, accumulatedPhaseMs, null, now)
        focusState =
            current.copy(
                phase = pausedPhase,
                remainingMs = remaining,
                elapsedStudyMs = if (current.isFocusActive) accumulatedPhaseMs else current.elapsedStudyMs
            )
    }

    fun resumeFocus() {
        val current = focusState
        if (!current.isPaused) return
        activeSegmentStartMs = SystemClock.elapsedRealtime()
        focusState = current.copy(phase = if (current.isBreakActive) FocusPhase.BREAK_RUNNING else FocusPhase.FOCUS_RUNNING)
        startFocusTicker()
    }

    fun cancelFocus() {
        val session = focusSessionId
        focusSessionId = null
        focusTickerJob?.cancel()
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        focusState =
            focusState.copy(
                phase = FocusPhase.IDLE,
                remainingMs = focusState.preset.durationMs,
                totalPhaseMs = focusState.preset.durationMs,
                elapsedStudyMs = 0L,
                completedPomodoros = 0
            )
        // Reset releases the server-owned timer so the next block can start immediately.
        if (session != null) {
            working = true
            viewModelScope.launch {
                val cancelled =
                    runCatching { api.action("focus/cancel", payload("sessionId" to session)) }.isSuccess
                if (!cancelled && focusSessionId == null) {
                    // Only a failed cancel needs the token back; a spent token would make the next
                    // Start send a redundant request. A failed refresh must not restore it.
                    focusSessionId = session
                } else if (cancelled) {
                    runCatching { state = api.call("bootstrap") }
                }
                working = false
            }
        }
    }

    fun skipBreak() {
        if (!focusState.isBreakActive) return
        cancelFocus()
    }

    private fun startFocusTicker() {
        focusTickerJob?.cancel()
        focusTickerJob =
            viewModelScope.launch {
                while (true) {
                    delay(250)
                    val current = focusState
                    if (!current.isRunning) break
                    val now = SystemClock.elapsedRealtime()
                    val elapsed = FocusTimerCalculator.computeElapsedMs(accumulatedPhaseMs, activeSegmentStartMs, now)
                    val remaining = FocusTimerCalculator.computeRemainingMs(current.totalPhaseMs, accumulatedPhaseMs, activeSegmentStartMs, now)
                    focusState =
                        current.copy(
                            remainingMs = remaining,
                            elapsedStudyMs = if (current.isFocusActive) elapsed.coerceAtMost(current.totalPhaseMs) else current.elapsedStudyMs
                        )
                    if (remaining == 0L) {
                        if (current.phase == FocusPhase.FOCUS_RUNNING) {
                            completeFocusPhase(current.copy(elapsedStudyMs = current.totalPhaseMs))
                        } else if (current.phase == FocusPhase.BREAK_RUNNING) {
                            accumulatedPhaseMs = 0L
                            activeSegmentStartMs = null
                            focusState =
                                focusState.copy(
                                    phase = FocusPhase.IDLE,
                                    remainingMs = focusState.preset.durationMs,
                                    totalPhaseMs = focusState.preset.durationMs,
                                    elapsedStudyMs = 0L
                                )
                            toast = "Recharge break complete — ready for the next block."
                        }
                        break
                    }
                }
            }
    }

    private fun completeFocusPhase(completedState: FocusTimerState) {
        focusTickerJob?.cancel()
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        focusState = completedState.copy(phase = FocusPhase.SAVING, remainingMs = 0L)
        viewModelScope.launch {
            working = true
            error = ""
            val beforeXp = playerXp()
            try {
                val payload = JSONObject()
                val session = focusSessionId
                val receipt =
                    if (session != null) {
                        payload.put("sessionId", session)
                        api.action("focus/complete", payload)
                    } else {
                        payload.put("preset", completedState.preset.serverPreset)
                        if (completedState.selectedCourseId.isNotBlank()) payload.put("course_id", completedState.selectedCourseId)
                        api.action("focus", payload)
                    }
                focusSessionId = null
                state = api.call("bootstrap")
                toast = "Focus session recorded"
                maybeLevelUp(beforeXp, "focus", receipt.optInt("coins").toLong())
                accumulatedPhaseMs = 0L
                activeSegmentStartMs = SystemClock.elapsedRealtime()
                focusState =
                    focusState.copy(
                        phase = FocusPhase.BREAK_RUNNING,
                        remainingMs = FocusTimerCalculator.BREAK_DURATION_MS,
                        totalPhaseMs = FocusTimerCalculator.BREAK_DURATION_MS,
                        completedPomodoros = focusState.completedPomodoros + 1
                    )
                startFocusTicker()
            } catch (e: Exception) {
                error = e.message ?: "Could not save focus session"
                cancelFocus()
            } finally {
                working = false
            }
        }
    }

    private fun playerXp(): Long = state.optJSONObject("player")?.optLong("xp") ?: -1L

    private fun maybeLevelUp(
        beforeXp: Long,
        sessionKind: String,
        coinsDelta: Long = 0L
    ) {
        val afterXp = playerXp()
        if (beforeXp < 0L || afterXp <= beforeXp) return
        val outcome = CharacterProgression.applyStudySessionXp(beforeXp, afterXp - beforeXp, sessionKind, coinsDelta)
        if (outcome.didLevelUp) lastLevelUp = outcome
    }

    fun clearLevelUp() {
        lastLevelUp = null
    }

    fun setNotice(message: String) {
        toast = message
    }

    fun showError(message: String) {
        error = message
    }

    fun importCsv(
        uri: Uri,
        onLoaded: (String) -> Unit
    ) {
        viewModelScope.launch {
            working = true
            error = ""
            try {
                val csv =
                    withContext(Dispatchers.IO) {
                        getApplication<Application>().contentResolver.openInputStream(uri)?.use { input ->
                            val output = java.io.ByteArrayOutputStream()
                            val chunk = ByteArray(8192)
                            while (true) {
                                val count = input.read(chunk)
                                if (count == -1) break
                                output.write(chunk, 0, count)
                                if (output.size() > 120_000) throw IllegalArgumentException("CSV exceeds 120 KB")
                            }
                            output.toString("UTF-8")
                        } ?: throw IllegalArgumentException("Unable to read CSV")
                    }
                onLoaded(csv)
            } catch (e: Exception) {
                error = e.message ?: "Could not read CSV"
            } finally {
                working = false
            }
        }
    }

    val configured get() = api.baseUrl.isNotEmpty()
    val authenticated get() = state.optBoolean("authenticated")
    val initialized get() = state.optBoolean("initialized")
    val master get() = state.optJSONObject("user")?.optString("role") == "master"

    init {
        if (configured) refresh()
    }

    override fun onCleared() {
        focusTickerJob?.cancel()
    }

    var birthdayPreview by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var birthdayError by androidx.compose.runtime.mutableStateOf("")
        private set
    var birthdaySaving by androidx.compose.runtime.mutableStateOf(false)
        private set
    val birthday get() = state.optJSONObject("birthday") ?: JSONObject()
    var appRelease by androidx.compose.runtime.mutableStateOf<AppRelease?>(null)
        private set

    fun checkForUpdate() {
        viewModelScope.launch {
            try {
                appRelease = AppUpdates.latest(getApplication())
            } catch (_: java.io.IOException) {
                appRelease = null
            } catch (_: org.json.JSONException) {
                appRelease = null
            } catch (_: IllegalArgumentException) {
                appRelease = null
            }
        }
    }

    fun claimBirthdayPresent() = execute("birthday/present", message = "Your birthday wish voucher is saved in the Reward Vault. The wish is your choice, Tay. Choose it now or whenever you are ready.")

    fun saveBirthdayWish(wish: String) = execute("birthday/wish", payload("wish" to wish), "Your birthday wish is saved. Your Game Master can see your choice.")

    fun previewBirthday() {
        viewModelScope.launch {
            try {
                birthdayPreview = api.call("admin/birthday-preview")
            } catch (e: Exception) {
                showError(e.message ?: "Preview unavailable")
            }
        }
    }

    fun closeBirthdayPreview() {
        birthdayPreview = null
    }

    fun checkBirthday() {
        if (!authenticated || working || birthdaySaving) return
        val requestSession = sessionGeneration
        viewModelScope.launch {
            try {
                val event = api.call("birthday")
                if (requestSession != sessionGeneration || !authenticated) return@launch
                state = JSONObject(state.toString()).put("birthday", event)
            } catch (e: Exception) {
                if (requestSession != sessionGeneration || !authenticated) return@launch
                if (e is ApiError && e.status == 401) {
                    invalidateSession()
                    return@launch
                }
                val notes = birthday.optJSONArray("hints")
                state =
                    JSONObject(state.toString()).put(
                        "birthday",
                        JSONObject().put("eligible", false).apply {
                            if (notes != null) put("hints", notes)
                        }
                    )
            }
        }
    }

    fun markBirthdayViewed() {
        val eventId = birthday.optString("eventId")
        if (!birthday.optBoolean("eligible") || birthdaySaving) return
        viewModelScope.launch {
            runCatching { api.action("birthday/viewed", payload("eventId" to eventId)) }
        }
    }

    fun dismissBirthday() {
        if (birthdaySaving || !birthday.optBoolean("eligible")) return
        val requestSession = sessionGeneration
        val eventId = birthday.optString("eventId")
        birthdaySaving = true
        birthdayError = ""
        viewModelScope.launch {
            try {
                val event = api.action("birthday/dismiss", payload("eventId" to eventId))
                state = JSONObject(state.toString()).put("birthday", event)
            } catch (e: Exception) {
                if (requestSession != sessionGeneration || !authenticated) return@launch
                if (e is ApiError && e.status == 401) {
                    invalidateSession()
                    return@launch
                }
                birthdayError = "Could not save. Reconnect and try again; your progress is safe."
            } finally {
                birthdaySaving = false
            }
        }
    }

    fun clearToast() {
        toast = ""
    }

    // Ellie's fortune machine: spins, reel results and raid digs all stay server-owned.
    var lastSpin by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var lastDig by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    val casino get() = state.optJSONObject("casino") ?: JSONObject()
    var lastHighRoller by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    val highRoller get() = state.optJSONObject("highRoller") ?: JSONObject()

    fun spinHighRoller(
        betPerLine: Int,
        lines: Int
    ) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("high-roller/spin", payload("betPerLine" to betPerLine, "lines" to lines))
                lastHighRoller = receipt
                recorded = true
                applyHighRollerReceipt(receipt)
                state = api.call("bootstrap")
            } catch (e: Exception) {
                // The bet is on the server once the action answered 2xx; a failed bootstrap
                // must never read as a lost bet, or the player would spin the same wager twice.
                error = if (recorded) "Spin saved. Sync arcade to refresh your wallet." else e.message ?: "High Roller spin failed"
            } finally {
                working = false
            }
        }
    }

    fun spinSlots() {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                lastDig = null
                val receipt = api.action("casino/spin")
                lastSpin = receipt
                recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
            } catch (e: Exception) {
                error = if (recorded) "Turn saved. Sync arcade to refresh your wallet." else e.message ?: "Spin failed"
            } finally {
                working = false
            }
        }
    }

    fun claimDailyQuest() = execute("daily/claim", message = "Daily quest claimed · +20 XP", trackLevelUp = true)

    fun gambleRaid(risk: Boolean) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/gamble", payload("risk" to risk))
                lastDig = receipt
                recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
            } catch (e: Exception) {
                error = if (recorded) "Bank or risk saved. Sync arcade to refresh your wallet." else e.message ?: "Could not settle the raid"
            } finally {
                working = false
            }
        }
    }

    fun buyArcade(item: String) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/buy", payload("item" to item))
                recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
                toast = if (item == "spins") "Five spins loaded" else "A shield is ready"
            } catch (e: Exception) {
                // A 2xx means the coins are already spent on the server; the receipt and the
                // failed refresh must read as a saved purchase, not a failure to retry.
                error = if (recorded) "Purchase saved. Sync arcade to refresh your wallet." else e.message ?: "Purchase failed"
            } finally {
                working = false
            }
        }
    }

    private var deferredDigHole: Int? = null

    fun digSpot(hole: Int) {
        // Checking inside the coroutine drops the tap whenever another request is already
        // running, and the caller has no way to know. Defer it and replay once idle instead.
        if (working) {
            deferredDigHole = hole
            return
        }
        working = true
        error = ""
        viewModelScope.launch {
            var recorded = false
            try {
                val receipt = api.action("casino/dig", payload("hole" to hole))
                lastDig = receipt
                recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
            } catch (e: Exception) {
                error = if (recorded) "Dig saved. Sync arcade to refresh your wallet." else e.message ?: "Dig failed"
            } finally {
                working = false
                deferredDigHole?.let { pending ->
                    deferredDigHole = null
                    digSpot(pending)
                }
            }
        }
    }

    private fun applyCasinoReceipt(receipt: JSONObject) {
        receipt.optJSONObject("casino")?.let { state = JSONObject(state.toString()).put("casino", it) }
    }

    // A successful spin's receipt is authoritative even if the following bootstrap fails.
    private fun applyHighRollerReceipt(receipt: JSONObject) {
        val highRoller = receipt.optJSONObject("highRoller") ?: return
        val next = JSONObject(state.toString())
        next.optJSONObject("player")?.let { player ->
            highRoller.optJSONObject("wallet")?.let { wallet ->
                player.put("studyCoins", wallet.optInt("studyCoins", player.optInt("studyCoins")))
                player.put("arcadeCoins", wallet.optInt("arcadeCoins", player.optInt("arcadeCoins")))
                player.put("coins", wallet.optInt("coins", player.optInt("coins")))
            }
        }
        next.put("highRoller", highRoller)
        state = next
    }

    // Ellie's how-to plays once per app session when the Quest Board opens the machine.
    var slotsHowToSeen by androidx.compose.runtime.mutableStateOf(false)
        private set

    fun markSlotsHowToSeen() {
        slotsHowToSeen = true
    }

    var companionMessage by androidx.compose.runtime.mutableStateOf("")
        private set
    var companionMood by androidx.compose.runtime.mutableStateOf("welcome")
        private set
    var companionBusy by androidx.compose.runtime.mutableStateOf(false)
        private set
    var companionError by androidx.compose.runtime.mutableStateOf("")
        private set
    var companionDialogOpen by androidx.compose.runtime.mutableStateOf(false)
        private set
    var companionHistory by androidx.compose.runtime.mutableStateOf<List<JSONObject>>(emptyList())
        private set
    var companionQuickPrompts by androidx.compose.runtime.mutableStateOf<List<String>>(emptyList())
        private set
    var companionRecommendation by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set

    // The prompt of the companion turn currently in flight or last failed. Retry replays it
    // instead of falling back to a check-in; it clears on success and on session change.
    private var lastCompanionPrompt: String = ""

    fun openCompanionDialog() {
        companionDialogOpen = true
        if (companionMessage.isBlank()) {
            askCompanion()
        }
    }

    fun dismissCompanionDialog() {
        companionDialogOpen = false
    }

    fun executeCompanionRecommendation() {
        val rec = companionRecommendation ?: return
        val type = rec.optString("type")
        if (type == "focus") {
            // The server names the preset it wants ("classic"); map it onto the local enum so
            // the timer that starts is the one the card promised.
            val wanted = rec.optString("preset")
            val preset =
                FocusPreset.values().firstOrNull { it.serverPreset.equals(wanted, ignoreCase = true) }
                    ?: FocusPreset.CLASSIC_25
            // "Start Timer" has to start one, and the card only closes once the server has
            // accepted the session, so a rejection keeps it open with the reason on it.
            viewModelScope.launch {
                selectFocusPreset(preset)
                companionBusy = true
                val started = startFocusSession()
                companionBusy = false
                if (started) {
                    requestedTab = "Quests"
                    dismissCompanionDialog()
                } else {
                    companionError = error.ifBlank { "Could not start the timer" }
                }
            }
        } else if (type == "module") {
            val courseId = rec.optString("course_id")
            val index = rec.optInt("index", 0)
            val course = state.optJSONArray("curriculum")?.objects()?.find { it.string("id") == courseId }
            val module = course?.optJSONArray("modules")?.objects()?.getOrNull(index)
            if (course != null && module != null) {
                openStudy(course, module, index)
                dismissCompanionDialog()
            }
        } else if (type == "evidence_review" || type == "funding") {
            requestedTab = "Master"
            dismissCompanionDialog()
        }
    }

    fun askCompanion(message: String = "") {
        if (companionBusy) return
        companionBusy = true
        companionError = ""
        // Retry replays what this turn actually asked for rather than falling back to a
        // check-in, so remember the prompt until the turn succeeds or the session ends.
        lastCompanionPrompt = message.trim()
        // A reply belongs to the account and server that asked for it. A server switch or sign
        // out during the request bumps the generation, and the late answer is dropped rather
        // than shown on the next player's Home screen.
        val previousMessage = companionMessage
        val previousMood = companionMood
        val generation = sessionGeneration
        viewModelScope.launch {
            try {
                val history = JSONArray()
                companionHistory.takeLast(6).forEach { history.put(it) }
                val reqPayload = JSONObject()
                if (message.isNotBlank()) {
                    reqPayload.put("message", message.trim())
                }
                reqPayload.put("history", history)
                companionMessage = ""
                val reply =
                    api.streamAction("companion", reqPayload) { event ->
                        val reset = event.optBoolean("reset")
                        val chunk = event.optString("chunk", "")
                        if (reset || chunk.isNotEmpty()) {
                            withContext(Dispatchers.Main) {
                                if (generation != sessionGeneration) return@withContext
                                // A reset means the chunks already painted were not the answer:
                                // drop them instead of letting the fallback contradict them.
                                if (reset) companionMessage = ""
                                if (chunk.isNotEmpty()) companionMessage += chunk
                            }
                        }
                    }
                if (generation != sessionGeneration) return@launch
                val answer = reply.optString("answer", "Ready for adventure, Tay!")
                val mood = reply.optString("mood", "guide")
                companionMessage = answer
                companionMood = mood
                val promptsArr = reply.optJSONArray("quick_prompts")
                if (promptsArr != null) {
                    companionQuickPrompts = (0 until promptsArr.length()).map { promptsArr.optString(it) }.filter { it.isNotBlank() }
                }
                companionRecommendation = reply.optJSONObject("recommended_action")
                if (message.isNotBlank()) {
                    companionHistory =
                        (
                            companionHistory +
                                listOf(
                                    JSONObject().put("role", "user").put("content", message.trim()),
                                    JSONObject().put("role", "assistant").put("content", answer)
                                )
                        ).takeLast(6)
                }
                lastCompanionPrompt = ""
                // Answering Ellie ticks the "Ask Ellie one question" daily quest on the
                // server. Pull the fresh bootstrap so the quest row updates now, and keep
                // the answer if that refresh fails. A sign-out during the refresh bumps the
                // generation: restoring the old player's bootstrap then would put private
                // records back on the signed-out screen, so the refresh is dropped.
                runCatching { api.call("bootstrap") }.onSuccess { if (generation == sessionGeneration) state = it }
            } catch (e: Exception) {
                // The session this failure belongs to is gone: clearCompanion() already reset
                // the companion surface, and the stale error must not land on whatever - or
                // whoever - is on the screen now.
                if (generation != sessionGeneration) return@launch
                companionError = e.message ?: "Ellie is resting right now"
                // A rejected question or a stream cut mid-answer must not eat the reply the
                // player was reading, and must not leave the half-painted one behind.
                companionMessage = previousMessage.ifBlank { "Ready to quest together, Tay!" }
                companionMood = previousMood
            } finally {
                // A new session may already be running its own turn; clearCompanion() reset
                // the busy flag for this one.
                if (generation == sessionGeneration) companionBusy = false
            }
        }
    }

    fun retryCompanion() = askCompanion(lastCompanionPrompt)

    fun clearCompanion() {
        companionMessage = ""
        companionError = ""
        lastCompanionPrompt = ""
        companionMood = "welcome"
        // The transcript and the last recommendation are per-player too: leaving them behind
        // lets the next sign-in open onto someone else's conversation.
        companionHistory = emptyList()
        companionQuickPrompts = emptyList()
        companionRecommendation = null
        companionDialogOpen = false
        companionBusy = false
    }

    // A recommendation can ask the shell to switch to the tab its action belongs to. The shell
    // consumes it once, so a dismissed action cannot keep pulling the player off their tab.
    var requestedTab by androidx.compose.runtime.mutableStateOf<String?>(null)
        private set

    fun consumeRequestedTab() {
        requestedTab = null
    }

    var studyModule by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var studyBusy by androidx.compose.runtime.mutableStateOf(false)
        private set
    var studyAnswer by androidx.compose.runtime.mutableStateOf("")
        private set
    var studyError by androidx.compose.runtime.mutableStateOf("")
        private set
    var studyQuiz by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var studyQuizResult by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var studyHistory by androidx.compose.runtime.mutableStateOf<List<JSONObject>>(emptyList())
        private set

    fun openStudy(
        course: JSONObject,
        module: JSONObject,
        index: Int
    ) {
        studyModule =
            JSONObject()
                .put("course_id", course.string("id"))
                .put("index", index)
                .put("course", course.optString("name"))
                .put("module", module.optString("name"))
                .put("learn", module.optString("learn"))
                .put("mastery", module.optString("mastery"))
        studyAnswer = ""
        studyError = ""
        studyBusy = false
        studyQuiz = null
        studyQuizResult = null
        studyHistory = emptyList()
    }

    fun closeStudy() {
        studyModule = null
        studyBusy = false
        studyQuiz = null
        studyQuizResult = null
        studyHistory = emptyList()
    }

    fun clearStudyOutput() {
        studyAnswer = ""
        studyError = ""
        studyQuiz = null
        studyQuizResult = null
    }

    private fun studyPayload(lesson: JSONObject) =
        payload(
            "course_id" to lesson.optString("course_id"),
            "index" to lesson.optInt("index"),
            "course" to lesson.optString("course"),
            "module" to lesson.optString("module"),
            "learn" to lesson.optString("learn"),
            "mastery" to lesson.optString("mastery")
        )

    fun askEllie(question: String) {
        val lesson = studyModule ?: return
        if (studyBusy || question.isBlank()) return
        studyBusy = true
        studyError = ""
        studyAnswer = ""
        viewModelScope.launch {
            try {
                val history = JSONArray()
                studyHistory.takeLast(8).forEach { history.put(it) }
                val reply = api.action("study/chat", studyPayload(lesson).put("question", question.trim()).put("history", history))
                studyAnswer = reply.optString("answer")
                studyHistory =
                    (
                        studyHistory +
                            listOf(
                                JSONObject().put("role", "user").put("content", question.trim()),
                                JSONObject().put("role", "assistant").put("content", studyAnswer)
                            )
                    ).takeLast(8)
            } catch (e: Exception) {
                studyError = e.message ?: "Ellie could not answer"
            } finally {
                studyBusy = false
            }
        }
    }

    fun explainStudy() {
        val lesson = studyModule ?: return
        if (studyBusy) return
        studyBusy = true
        studyError = ""
        studyAnswer = ""
        viewModelScope.launch {
            try {
                val reply = api.action("study/explain", payload("course_id" to lesson.optString("course_id"), "index" to lesson.optInt("index")))
                studyAnswer = reply.optString("answer")
            } catch (e: Exception) {
                studyError = e.message ?: "Ellie could not explain"
            } finally {
                studyBusy = false
            }
        }
    }

    fun generateStudyQuiz() {
        val lesson = studyModule ?: return
        if (studyBusy) return
        studyBusy = true
        studyError = ""
        studyAnswer = ""
        studyQuizResult = null
        viewModelScope.launch {
            try {
                val reply = api.action("study/quiz", payload("course_id" to lesson.optString("course_id"), "index" to lesson.optInt("index")))
                studyQuiz = reply
                studyAnswer = "Quiz ready — answer every question, then submit."
            } catch (e: Exception) {
                studyError = e.message ?: "Ellie could not build a quiz"
            } finally {
                studyBusy = false
            }
        }
    }

    fun submitStudyQuiz(answers: JSONArray) {
        val quiz = studyQuiz ?: return
        if (working) return
        viewModelScope.launch {
            working = true
            error = ""
            val beforeXp = playerXp()
            try {
                val result = api.action("study/quiz/score", payload("quiz_id" to quiz.string("quiz_id"), "answers" to answers))
                studyQuizResult = result
                state = api.call("bootstrap")
                maybeLevelUp(beforeXp, "study", result.optInt("coins").toLong())
            } catch (e: Exception) {
                error = e.message ?: "Quiz could not be scored"
            } finally {
                working = false
            }
        }
    }

    fun saveStudyNote(
        mode: String,
        prompt: String,
        response: String
    ) {
        val lesson = studyModule ?: return
        runOperation({
            api.action(
                "study/notes",
                payload(
                    "course_id" to lesson.optString("course_id"),
                    "module_name" to lesson.optString("module"),
                    "prompt" to prompt.trim().take(600),
                    "response" to response.trim().take(12000),
                    "mode" to mode
                )
            )
            api.call("bootstrap")
        }, "Study note saved")
    }

    fun deleteStudyNote(id: String) {
        runOperation({
            api.action("study/notes/delete", payload("id" to id))
            api.call("bootstrap")
        }, "Study note deleted")
    }

    fun changeServer(url: String) {
        runOperation({
            // Reject an unusable origin before touching any state, so a typo
            // leaves the current server, session and focus block intact.
            api.validatedOrigin(url)
            // Release the server-held focus session before the credentials are swapped;
            // after configure() the old origin's 409 is unreachable.
            releaseServerFocusSession()
            api.configure(url)
            invalidateSession(preserveOrigin = false)
            api.call("bootstrap")
        }, "Server connected")
    }

    fun refresh() = runOperation({ api.call("bootstrap") })

    /** Pulls the inbox without touching [working], so a background sync never flashes the bar. */
    fun syncNotifications() {
        if (!authenticated) return
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        viewModelScope.launch {
            runCatching { api.notifications() }.onSuccess { payload ->
                if (generation == sessionGeneration) applyInbox(ticket, payload)
            }
        }
    }

    /** Applies an inbox snapshot only when no newer snapshot has already been applied. */
    private fun applyInbox(
        ticket: Long,
        payload: JSONObject
    ) {
        if (ticket <= inboxApplied) return
        inboxApplied = ticket
        applyNotifications(payload)
    }

    /**
     * Applies a bootstrap snapshot only while the session that asked for it is still current
     * and no newer snapshot has landed: a slow read or dismiss reply can then never overwrite a
     * fresher one, or put back a note a later sync already dropped.
     */
    private fun applyBootstrap(
        request: Long,
        ticket: Long,
        fresh: JSONObject
    ) {
        if (!bootstrapApplies(request, sessionGeneration, ticket, inboxApplied)) return
        inboxApplied = ticket
        state = fresh
    }

    fun toggleNotifications() {
        if (notificationPanelOpen) closeNotifications() else openNotifications()
    }

    fun openNotifications() {
        notificationPanelOpen = true
        // Reading the panel is reading the notes, exactly as the web panel marks them on open.
        if (notifications.optInt("unread") > 0) markNotificationsRead()
    }

    fun closeNotifications() {
        notificationPanelOpen = false
    }

    fun markNotificationsRead(ids: List<String> = emptyList()) {
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        viewModelScope.launch {
            runCatching {
                api.readNotifications(ids)
                api.call("bootstrap")
            }.onSuccess { fresh -> applyBootstrap(generation, ticket, fresh) }
        }
    }

    fun dismissNotification(id: String) {
        if (id.isBlank()) return
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        viewModelScope.launch {
            runCatching {
                api.dismissNotification(id)
                api.call("bootstrap")
            }.onSuccess { fresh -> applyBootstrap(generation, ticket, fresh) }
        }
    }

    fun clearNotifications() {
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        viewModelScope.launch {
            runCatching {
                api.clearNotifications()
                api.call("bootstrap")
            }.onSuccess { fresh -> applyBootstrap(generation, ticket, fresh) }
        }
    }

    /** A note carries a screen name, not a client route, so the shell switches tab instead. */
    fun openNotification(item: JSONObject) {
        val id = item.optString("id")
        closeNotifications()
        requestedTab = notificationTab(item.optString("action"))
        // A read already refreshes the snapshot under its own ticket. A second bootstrap
        // started here would race it and could put the unread note back on screen.
        if (id.isNotBlank() && !item.optBoolean("read")) {
            markNotificationsRead(listOf(id))
        } else {
            val generation = sessionGeneration
            val ticket = ++inboxTicket
            viewModelScope.launch {
                runCatching { api.call("bootstrap") }.onSuccess { fresh -> applyBootstrap(generation, ticket, fresh) }
            }
        }
    }

    fun loadDrafts() {
        viewModelScope.launch {
            runCatching { api.drafts() }
                .onSuccess {
                    drafts = it.optJSONArray("drafts") ?: JSONArray()
                    draftsLoaded = true
                }.onFailure { setNotice(it.message ?: "Could not load drafts") }
        }
    }

    /**
     * Posts the player's choice to the consent endpoint, then re-fetches bootstrap so
     * every screen sees the change from the same snapshot. A grant also re-runs a save
     * that failed on the gate with the text it was holding, so one tap is all the editor
     * needs. A withdrawal changes nothing the player can read or discard.
     */
    fun setCourseworkConsent(granted: Boolean) {
        if (consentBusy || working) return
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        consentBusy = true
        viewModelScope.launch {
            try {
                runCatching {
                    api.consent("coursework", granted)
                    api.call("bootstrap")
                }.onSuccess { fresh ->
                    applyBootstrap(generation, ticket, fresh)
                    draftConsentBlocked = false
                    draftConsentMessage = ""
                    // A save the gate refused retries here, in this coroutine, so its request
                    // lands after the grant and before the list refresh - with the text the
                    // editor is still holding.
                    val edit = draftEdit
                    if (granted && edit != null && edit.dirty) persistDraft(edit)
                    loadDrafts()
                }.onFailure { setNotice(it.message ?: "Could not update the coursework consent") }
            } finally {
                consentBusy = false
            }
        }
    }

    fun loadWorkspace(force: Boolean = false) {
        // The workspace is the player's own school copy, checkpoints and drafts; a
        // Game Master opening the course list gets the local lesson plan only.
        if (master) return
        if (workspace != null && !force) return
        viewModelScope.launch {
            runCatching { api.workspace() }
                .onSuccess { workspace = it }
                .onFailure { setNotice(it.message ?: "Could not load the coursework workspace") }
        }
    }

    fun recordCheckpoint(
        ref: String,
        position: String = "opened",
        baseRevision: Int? = null
    ) {
        viewModelScope.launch {
            runCatching { api.checkpoint("module", ref, position, baseRevision) }
                .onSuccess { loadWorkspace(force = true) }
                .onFailure { failure ->
                    // A 409 means another device moved the position first. The reload
                    // shows the winner instead of a bare error (DIP-55).
                    if (failure.message?.contains("changed on another device") == true) {
                        setNotice("A checkpoint changed on another device - the latest position is shown.")
                        loadWorkspace(force = true)
                    } else {
                        setNotice(failure.message ?: "Could not save the lesson checkpoint")
                    }
                }
        }
    }

    fun openDraft(id: String) {
        viewModelScope.launch {
            runCatching { api.draft(id) }
                .onSuccess { d ->
                    draftEdit =
                        DraftEdit(
                            id = d.optString("id"),
                            assignmentRef = d.optString("assignment_ref"),
                            title = d.optString("title"),
                            body = d.optString("body"),
                            revision = d.optInt("revision", 1),
                            dirty = false
                        )
                    draftConflict = null
                    draftStatus = "Revision ${d.optInt("revision", 1)}"
                }.onFailure { setNotice(it.message ?: "Could not open the draft") }
        }
    }

    fun startDraft(
        ref: String,
        title: String
    ) {
        if (ref.isBlank()) {
            setNotice("Give the draft an assignment reference.")
            return
        }
        viewModelScope.launch {
            val payload =
                JSONObject()
                    .put("source", "usci")
                    .put("assignment_ref", ref.trim())
                    .put("title", title.trim())
                    .put("body", "")
            runCatching { api.saveDraft(payload) }
                .onSuccess { r ->
                    val d = r.optJSONObject("draft")
                    draftEdit =
                        DraftEdit(
                            id = d?.optString("id").orEmpty(),
                            assignmentRef = ref.trim(),
                            title = title.trim(),
                            body = "",
                            revision = d?.optInt("revision", 1) ?: 1,
                            dirty = false
                        )
                    draftStatus = "New draft"
                    loadDrafts()
                }.onFailure { setNotice(it.message ?: "Could not start the draft") }
        }
    }

    fun updateDraftBody(text: String) {
        draftEdit = draftEdit?.copy(body = text, dirty = true)
    }

    fun updateDraftTitle(text: String) {
        draftEdit = draftEdit?.copy(title = text, dirty = true)
    }

    fun saveDraft(force: Boolean = false) {
        val edit = draftEdit ?: return
        if (!edit.dirty && !force) return
        if (draftSaveJob?.isActive == true) return
        draftSaveJob = viewModelScope.launch { persistDraft(edit) }
    }

    /**
     * The write behind [saveDraft]: one payload, the server's revision on success, a
     * conflict re-read when another device moved, and the gate state when the consent
     * check refused it. The consent retry calls it inline, so that save's request is
     * ordered after the grant and before the list refresh.
     */
    private suspend fun persistDraft(edit: DraftEdit) {
        // The save may outlive the session: a logout or a 401 bumps the generation, and a
        // late reply then must not put the previous player's draft back on screen.
        val generation = sessionGeneration
        draftStatus = "Saving…"
        val payload =
            JSONObject()
                .put("source", "usci")
                .put("assignment_ref", edit.assignmentRef)
                .put("title", edit.title)
                .put("body", edit.body)
        if (edit.id.isNotBlank()) payload.put("draft_id", edit.id).put("revision", edit.revision)
        runCatching { api.saveDraft(payload) }
            .onSuccess { r ->
                if (generation != sessionGeneration) return@onSuccess
                val d = r.optJSONObject("draft")
                val revision = d?.optInt("revision", edit.revision) ?: edit.revision
                draftEdit = draftEdit?.copy(id = d?.optString("id") ?: edit.id, revision = revision, dirty = false)
                draftStatus = "Saved · revision $revision"
                draftConflict = null
                loadDrafts()
            }.onFailure { failure ->
                if (generation != sessionGeneration) return@onFailure
                draftStatus = "Not saved"
                if (failure is ApiError && failure.status == 403) {
                    // The consent gate: the text stays where it is, and the editor
                    // offers the grant instead of a dead end.
                    draftConsentBlocked = true
                    draftConsentMessage = failure.message.orEmpty()
                } else {
                    // A 409 means another device moved on. Re-read it so the player sees the
                    // revision they are being asked to accept, instead of a bare error.
                    runCatching { api.draft(edit.id) }
                        .onSuccess { fresh ->
                            val revision = fresh.optInt("revision", edit.revision)
                            if (revision != edit.revision) {
                                draftConflict = DraftConflict(revision, fresh.optString("body"))
                            } else {
                                setNotice(failure.message ?: "Could not save the draft")
                            }
                        }.onFailure { setNotice(failure.message ?: "Could not save the draft") }
                }
            }
    }

    /** Called when the app leaves the foreground, so a draft is never lost to a task kill. */
    fun flushDraft() {
        if (draftEdit?.dirty == true) saveDraft()
    }

    fun closeDraft() {
        flushDraft()
        draftEdit = null
        draftConflict = null
        draftStatus = ""
    }

    fun discardDraft() {
        val edit = draftEdit ?: return
        if (edit.id.isBlank()) {
            closeDraft()
            return
        }
        viewModelScope.launch {
            runCatching { api.discardDraft(edit.id, edit.revision) }
                .onSuccess {
                    draftEdit = null
                    draftConflict = null
                    draftStatus = ""
                    loadDrafts()
                }.onFailure { setNotice(it.message ?: "Could not discard the draft") }
        }
    }

    fun resolveDraftKeepMine() {
        val conflict = draftConflict ?: return
        draftEdit = draftEdit?.copy(revision = conflict.revision, dirty = true)
        draftConflict = null
        saveDraft(force = true)
    }

    fun resolveDraftTakeTheirs() {
        val id = draftEdit?.id ?: return
        draftConflict = null
        openDraft(id)
    }

    private fun applyNotifications(payload: JSONObject) {
        if (!payload.has("items")) return
        // A new instance is what makes Compose recompose; mutating in place keeps the same
        // identity and would leave the bell showing the count from before the tap.
        state = JSONObject(state.toString()).put("notifications", payload)
    }

    // A sign-in, a sign-out, a server change or an expired session (401) all leave through
    // here. The snapshot is the account itself - `authenticated` is read from it - and every
    // player-scoped surface must go with it, so no value from the previous player survives.
    private fun invalidateSession(preserveOrigin: Boolean = true) {
        sessionGeneration++
        inboxTicket = 0L
        inboxApplied = 0L
        notificationPanelOpen = false
        clearCompanion()
        // Drop the snapshot first: the shell renders Login the moment `authenticated` reads
        // false, and a stale one must not keep the previous player's data on screen.
        // Server-global initialization metadata survives the wipe so a failed sign-in on an
        // initialized server cannot strand the auth screen on "CREATE GAME MASTER"; a server
        // switch passes preserveOrigin=false and drops even that.
        state =
            if (preserveOrigin) {
                JSONObject().also { keep ->
                    for (key in listOf("initialized", "release", "lockWallpaper")) {
                        state.opt(key)?.let { keep.put(key, it) }
                    }
                }
            } else {
                JSONObject()
            }
        error = ""
        toast = ""
        requestedTab = null
        // Arcade receipts and the level-up banner belong to the previous player's bank.
        lastSpin = null
        lastDig = null
        lastHighRoller = null
        lastLevelUp = null
        // The focus timer counts a server session that no longer exists; stop it instead of
        // letting it keep ticking - or saving itself - on the next player's account.
        focusTickerJob?.cancel()
        focusTickerJob = null
        focusSessionId = null
        accumulatedPhaseMs = 0L
        activeSegmentStartMs = null
        focusState = FocusTimerState()
        // Learner data cached for the previous account must not survive a logout,
        // a different sign-in, or a server change.
        workspace = null
        drafts = JSONArray()
        draftsLoaded = false
        draftSaveJob?.cancel()
        draftSaveJob = null
        draftEdit = null
        draftConflict = null
        draftStatus = ""
        draftConsentBlocked = false
        draftConsentMessage = ""
        consentBusy = false
        // The study suite keeps the previous player's lesson and conversation with Ellie.
        studyModule = null
        studyBusy = false
        studyAnswer = ""
        studyError = ""
        studyQuiz = null
        studyQuizResult = null
        studyHistory = emptyList()
        birthdayPreview = null
        birthdayError = ""
        birthdaySaving = false
    }

    // The server keeps a focus session alive until it expires; cancel it while the
    // credential is still valid so sign-out cannot strand the next sign-in behind a 409.
    private suspend fun releaseServerFocusSession() {
        val session = focusSessionId ?: return
        focusTickerJob?.cancel()
        focusTickerJob = null
        focusSessionId = null
        runCatching { api.action("focus/cancel", payload("sessionId" to session)) }
    }

    fun execute(
        path: String,
        payload: JSONObject = JSONObject(),
        message: String = "Saved",
        trackLevelUp: Boolean = false
    ) {
        runOperation({
            if (path == "logout") releaseServerFocusSession()
            if (path in setOf("setup", "register", "login", "logout")) invalidateSession()
            val result = api.action(path, payload)
            toast = if (path == "weekly") result.optString("prize", message) else message
            api.call("bootstrap")
        }, trackLevelUp = trackLevelUp)
    }

    fun upload(
        uri: android.net.Uri,
        course: String,
        status: String,
        grade: String
    ) {
        runOperation({
            api.uploadEvidence(uri, course, status, grade)
            api.call("bootstrap")
        }, "Evidence pending review")
    }

    fun request(
        path: String,
        payload: JSONObject = JSONObject(),
        onResult: (JSONObject) -> Unit
    ) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            try {
                onResult(api.action(path, payload))
            } catch (e: Exception) {
                error = e.message ?: "Request failed"
            } finally {
                working = false
            }
        }
    }

    private fun runOperation(
        block: suspend () -> JSONObject,
        success: String = "",
        trackLevelUp: Boolean = false
    ) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            val beforeXp = if (trackLevelUp) playerXp() else -1L
            try {
                state = block()
                if (success.isNotBlank()) toast = success
                if (trackLevelUp) maybeLevelUp(beforeXp, "study")
            } catch (e: Exception) {
                // The server dropped the session itself: the saved cookie is already gone
                // (QuestApi), so the snapshot and every player-scoped surface go with it,
                // or the shell would keep rendering the previous player as signed in.
                if (e is ApiError && e.status == 401) invalidateSession()
                error = e.message ?: "Request failed"
            } finally {
                working = false
            }
        }
    }
}

fun JSONObject?.string(
    key: String,
    fallback: String = ""
): String = this?.optString(key, fallback) ?: fallback

fun JSONObject?.int(key: String): Int = this?.optInt(key) ?: 0

fun org.json.JSONArray?.objects(): List<JSONObject> = (0 until (this?.length() ?: 0)).mapNotNull { this?.optJSONObject(it) }

fun payload(vararg args: Pair<String, Any>): JSONObject = JSONObject().apply { args.forEach { (k, v) -> put(k, v) } }

// Lazy so loading this file for its top-level helpers never touches org.json, which the
// JVM unit-test classpath does not implement.
private val EMPTY_NOTIFICATIONS by lazy { JSONObject() }

private val EMPTY_CONSENT by lazy { JSONArray() }

/** Server `action` names map onto this client's tabs; an unknown action leaves the shell put. */
internal fun notificationTab(action: String): String? =
    when (action) {
        "quests" -> "Quests"
        "import" -> "Records"
        "shop" -> "Rewards"
        "claims" -> "Master"
        "master" -> "Master"
        "dashboard" -> "Home"
        "profile" -> "Home"
        "map" -> "Worlds"
        else -> null
    }

/** The bell shows a count up to nine, then the same `9+` the web badge uses. */
internal fun notificationBadgeLabel(unread: Int): String = if (unread > 9) "9+" else unread.toString()

internal fun notificationBellLabel(unread: Int): String = if (unread > 0) "Quest notes, $unread unread" else "Quest notes"

/** A bootstrap snapshot lands only while its own session is current and nothing newer has. */
internal fun bootstrapApplies(
    request: Long,
    current: Long,
    ticket: Long,
    applied: Long
): Boolean = request == current && ticket > applied

/** Relative time for a note, in the words the web panel already uses. */
internal fun notificationAge(
    created: String,
    now: Long = System.currentTimeMillis()
): String {
    val parsed = runCatching { Instant.parse(created) }.getOrNull() ?: return ""
    val then = parsed.toEpochMilli()
    val minutes = ((now - then) / 60_000L).coerceAtLeast(0)
    if (minutes < 1) return "just now"
    if (minutes < 60) return "${minutes}m ago"
    val hours = minutes / 60
    if (hours < 24) return "${hours}h ago"
    val days = hours / 24
    if (days < 7) return if (days == 1L) "yesterday" else "${days}d ago"
    val format = DateTimeFormatter.ofPattern("MMM d", Locale.US)
    return format.withZone(ZoneId.systemDefault()).format(Instant.ofEpochMilli(then))
}
