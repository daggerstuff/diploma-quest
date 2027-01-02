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

class QuestViewModel(
    app: Application
) : AndroidViewModel(app) {
    val api = QuestApi(app)
    var state by androidx.compose.runtime.mutableStateOf(JSONObject())
        private set
    var error by androidx.compose.runtime.mutableStateOf("")

    // True only when a bootstrap refresh failed for a reason that is not the server answering
    // (a dead network, not a refusal) and there is a snapshot to keep showing (DIP-185).
    var offline by androidx.compose.runtime.mutableStateOf(false)

    // A drafts load that failed, kept apart from [error] so the coursework screen can offer a
    // Retry in place of a spinner that never resolves.
    var draftsError by androidx.compose.runtime.mutableStateOf("")
    var working by androidx.compose.runtime.mutableStateOf(false)
        private set
    var toast by androidx.compose.runtime.mutableStateOf("")
        private set
    private var sessionGeneration = 0L

    // Every inbox request carries a ticket, so a snapshot that started before a newer one
    // cannot land on top of it; a clear followed by a slow poll must stay cleared.
    private var inboxTicket = 0L
    private var inboxApplied = 0L
    private var newYearRequestTicket = 0L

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

    var workspaceError by androidx.compose.runtime.mutableStateOf("")
        private set

    private val focus =
        FocusController(
            scope = viewModelScope,
            api = api,
            store = PrefsFocusSnapshotStore(app),
            isWorking = { working },
            setWorking = { working = it },
            onError = { error = it },
            onToast = { toast = it },
            onBootstrap = { acceptSnapshot(it) },
            playerXp = { playerXp() },
            onLevelUp = { beforeXp, kind, coins -> maybeLevelUp(beforeXp, kind, coins) },
            onCelebrate = { beat, gen ->
                if (gen == sessionGeneration) {
                    celebration = beat
                    toast = ""
                }
            },
            generation = { sessionGeneration }
        )
    val focusState get() = focus.state

    fun selectFocusPreset(preset: FocusPreset) = focus.selectPreset(preset)

    fun selectFocusCourse(courseId: String) = focus.selectCourse(courseId)

    fun startFocus() = focus.start()

    fun recordOfflineFocus() = focus.recordOffline()

    fun pauseFocus() = focus.pause()

    fun resumeFocus() = focus.resume()

    fun cancelFocus() = focus.cancel()

    fun skipBreak() = focus.skipBreak()

    private suspend fun startFocusSession(): Boolean = focus.startSession()

    var lastLevelUp by androidx.compose.runtime.mutableStateOf<StudySessionOutcome?>(null)
        private set

    // The victory beat currently on screen (session complete, jackpot, world unseal, crest).
    var celebration by androidx.compose.runtime.mutableStateOf<CelebrationBeat?>(null)
        private set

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

    fun clearCelebration() {
        celebration = null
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

    fun readProofBase64(
        uri: Uri,
        onLoaded: (String) -> Unit
    ) {
        // A local read shares the `working` guard with server calls; starting one while another
        // operation runs would clear the flag early in `finally` and let requests overlap.
        if (working) return
        viewModelScope.launch {
            working = true
            error = ""
            try {
                val encoded =
                    withContext(Dispatchers.IO) {
                        getApplication<Application>().contentResolver.openInputStream(uri)?.use { input ->
                            val output = java.io.ByteArrayOutputStream()
                            val chunk = ByteArray(8192)
                            while (true) {
                                val count = input.read(chunk)
                                if (count == -1) break
                                output.write(chunk, 0, count)
                                if (output.size() > 5 * 1024 * 1024) throw IllegalArgumentException("Proof exceeds 5 MB")
                            }
                            android.util.Base64.encodeToString(output.toByteArray(), android.util.Base64.NO_WRAP)
                        } ?: throw IllegalArgumentException("Unable to read proof")
                    }
                onLoaded(encoded)
            } catch (e: Exception) {
                error = e.message ?: "Could not read proof"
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
        focus.dispose()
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

    fun claimNewYearPromise() {
        request("newyear/promise", JSONObject()) { result ->
            val reward = result.optJSONObject("reward")
            val xp = reward?.optInt("xp", 0) ?: 0
            val coins = reward?.optInt("coins", 0) ?: 0
            val bits =
                buildList {
                    if (xp > 0) add("+$xp XP")
                    if (coins > 0) add("+$coins arcade coins")
                }
            val milestone = result.optJSONObject("milestone")?.optString("label").orEmpty()
            setNotice(
                buildString {
                    append("New Year's promise: ")
                    append(if (bits.isEmpty()) "a small step forward" else bits.joinToString(" · "))
                    if (milestone.isNotBlank()) append(" · $milestone")
                }
            )
            refresh()
        }
    }

    fun checkNewYear() {
        if (working) return
        val requestSession = sessionGeneration
        val ticket = ++newYearRequestTicket
        viewModelScope.launch {
            try {
                if (authenticated) {
                    val status = api.call("newyear")
                    if (requestSession != sessionGeneration || ticket != newYearRequestTicket) return@launch
                    if (status.toString() != state.optJSONObject("newyear")?.toString()) {
                        state = JSONObject(state.toString()).put("newyear", status)
                    }
                } else {
                    val boot = api.call("bootstrap")
                    if (requestSession != sessionGeneration || ticket != newYearRequestTicket) return@launch
                    if (boot.optBoolean("authenticated")) {
                        offline = false
                        state = boot
                    } else {
                        val status = boot.optJSONObject("newyear") ?: return@launch
                        if (status.toString() != state.optJSONObject("newyear")?.toString()) {
                            state = JSONObject(state.toString()).put("newyear", status)
                        }
                    }
                }
            } catch (e: Exception) {
                if (requestSession != sessionGeneration || ticket != newYearRequestTicket) return@launch
                if (authenticated && e is ApiError && e.status == 401) invalidateSession()
            }
        }
    }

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

    // Ellie's Slots: one machine, two ways in — tickets earned by studying, or arcade coins
    // staked at the player's bet. The server owns the reels and the weekly vault.
    var lastSpin by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    val casino get() = state.optJSONObject("casino") ?: JSONObject()

    fun spinArcade(
        mode: String,
        betPerLine: Int = 1,
        lines: Int = 20
    ) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            val generation = sessionGeneration
            working = true
            error = ""
            var recorded = false
            try {
                val request =
                    if (mode == "ticket") {
                        payload("mode" to "ticket")
                    } else {
                        payload("mode" to "coins", "betPerLine" to betPerLine, "lines" to lines)
                    }
                val receipt = api.action("casino/spin", request)
                lastSpin = receipt
                recorded = true
                if (generation == sessionGeneration) {
                    val wins =
                        receipt.optJSONArray("wins")?.let { rows ->
                            (0 until rows.length()).mapNotNull { i ->
                                rows.optJSONObject(i)?.let { win ->
                                    SpinWin(win.optInt("count"), win.optString("symbol"), win.optInt("payout"))
                                }
                            }
                        } ?: emptyList()
                    val jackpotPaid = receipt.optInt("jackpotPaid")
                    val payout = receipt.optInt("payout")
                    val ticketsWon = receipt.optInt("ticketsWon")
                    val receiptBet = receipt.optInt("betPerLine", 1) * receipt.optInt("lines", 20)
                    val tier = CelebrationBeats.spinTier(jackpotPaid, wins, payout, ticketsWon, receiptBet)
                    val glyphs =
                        casino.optJSONArray("machines")?.let { rows ->
                            (0 until rows.length())
                                .mapNotNull { rows.optJSONObject(it) }
                                .firstOrNull { it.optString("id") == receipt.optString("machine") }
                                ?.optJSONObject("glyphs")
                                ?.let { g -> g.keys().asSequence().associateWith { k -> g.optString(k) } }
                        }
                    val levelUp = receipt.optJSONObject("levelUp")
                    val beat =
                        when {
                            // T3 (jackpot or 5-kind) gets ArcadeScreen's own dismissible takeover
                            // with the count-up total, so the generic beat stays quiet.
                            tier == ArcadeWinTier.T3 -> {
                                null
                            }

                            levelUp != null -> {
                                CelebrationBeats.arcadeLevel(levelUp.optInt("level"), levelUp.optInt("gift"))
                            }

                            else -> {
                                CelebrationBeats.spin(payout, wins, glyphs)
                                    ?: if (tier == ArcadeWinTier.T2) {
                                        val bet = receiptBet.coerceAtLeast(1)
                                        CelebrationBeat("BIG WIN!", listOf("+$payout arcade coins", "${payout / bet}× the $bet-coin bet"))
                                    } else {
                                        null
                                    }
                            }
                        }
                    if (beat != null) celebration = beat
                }
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
            } catch (e: Exception) {
                // The bet is on the server once the action answered 2xx; a failed bootstrap
                // must never read as a lost spin, or the player would spin the same wager twice.
                error = if (recorded) "Spin saved. Sync arcade to refresh your wallet." else e.message ?: "Spin failed"
            } finally {
                working = false
            }
        }
    }

    // Arcade Evolution M3: the machine picker posts casino/machine; the receipt
    // carries casino+wallet like a spin so applyCasinoReceipt merges it identically.
    fun selectArcadeMachine(machine: String) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            arcadeActionBusy = true
            working = true
            error = ""
            try {
                val receipt = api.action("casino/machine", payload("machine" to machine))
                applyCasinoReceipt(receipt)
                lastSpin = null
                acceptSnapshot(api.call("bootstrap"))
                toast = "Machine selected"
            } catch (e: Exception) {
                error = e.message ?: "Machine switch failed"
            } finally {
                working = false
                arcadeActionBusy = false
            }
        }
    }

    fun claimDailyQuest() = execute("daily/claim", message = "Daily quest claimed · +20 XP", trackLevelUp = true)

    fun claimTrail(
        world: Int,
        tile: Int
    ) {
        viewModelScope.launch {
            if (working) return@launch
            val generation = sessionGeneration
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("trail/claim", payload("world" to world, "tile" to tile))
                recorded = true
                applyTrailReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val tickets = receipt.optInt("tickets")
                if (receipt.optBoolean("crest")) {
                    if (generation == sessionGeneration) {
                        celebration = CelebrationBeats.crest(Worlds.names.getOrNull(world) ?: "World", tickets)
                    }
                } else {
                    toast = "Trail reward · +$tickets tickets"
                }
            } catch (e: Exception) {
                if (e is ApiError && e.status == 401) invalidateSession()
                // A 2xx means the tile is already claimed on the server; the receipt and the
                // failed refresh must read as a saved claim, not a failure to retry.
                error = if (recorded) "Claim saved. Sync to refresh the trail." else e.message ?: "Claim failed"
            } finally {
                working = false
            }
        }
    }

    private fun applyTrailReceipt(receipt: JSONObject) {
        val next = JSONObject(state.toString())
        receipt.optJSONObject("trail")?.let { next.put("trail", it) }
        receipt.optJSONObject("album")?.let { next.put("album", it) }
        state = next
    }

    // Arcade Evolution M1: the House Gift and Coin Cache settle through casino/visit;
    // Study Offers claim through casino/offer/claim. Both return the same casino+wallet
    // receipt shape as a spin, so applyCasinoReceipt merges them identically. The gift is
    // a bonus — failures stay silent rather than surfacing as arcade errors.
    var arcadeActionBusy by androidx.compose.runtime.mutableStateOf(false)
        private set

    private fun retentionPending(): Boolean {
        val gift = casino.optJSONObject("gift")
        val cacheCoins = casino.optJSONObject("cache")?.optInt("coins") ?: 0
        return gift?.optBoolean("available") == true || cacheCoins > 0
    }

    fun refreshArcadeEntry() {
        val job = refresh() ?: return
        viewModelScope.launch {
            job.join()
            maybeVisitArcade()
        }
    }

    fun maybeVisitArcade() {
        if (working || arcadeActionBusy || !retentionPending()) return
        viewModelScope.launch {
            if (working || arcadeActionBusy || !retentionPending()) return@launch
            arcadeActionBusy = true
            working = true
            error = ""
            try {
                val receipt = api.action("casino/visit", JSONObject())
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val coins = receipt.optInt("coins")
                if (coins > 0) {
                    val gift = receipt.optInt("gift")
                    val cache = receipt.optInt("cacheCoins")
                    toast =
                        listOfNotNull(
                            if (gift > 0) "House gift +$gift" else null,
                            if (cache > 0) "coin cache +$cache" else null
                        ).joinToString(" · ") + " arcade coins"
                }
            } catch (e: Exception) {
                if (e is ApiError && e.status == 401) invalidateSession()
                // Silent: the gift is a bonus and must never block the machine.
            } finally {
                working = false
                arcadeActionBusy = false
            }
        }
    }

    fun claimArcadeOffer(kind: String) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/offer/claim", payload("kind" to kind))
                recorded = true
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val reward = receipt.optJSONObject("reward")
                val parts =
                    listOfNotNull(
                        reward?.takeIf { it.has("coins") }?.let { "+${it.optInt("coins")} arcade coins" },
                        reward?.takeIf { it.has("tickets") }?.let { "+${it.optInt("tickets")} tickets" }
                    )
                toast = "Study offer complete${if (parts.isNotEmpty()) " · " + parts.joinToString(" · ") else ""}"
            } catch (e: Exception) {
                if (e is ApiError && e.status == 401) {
                    invalidateSession()
                    error = e.message ?: "Claim failed"
                } else {
                    error = if (recorded) "Claim saved. Sync arcade to refresh." else e.message ?: "Claim failed"
                }
            } finally {
                working = false
            }
        }
    }

    // Arcade Evolution M2: the bonus chest pick is cosmetic — the server decided the
    // prizes when the reels stopped. A Scholar's chest hands back one review question
    // answered through casino/bonus/answer; both return the casino+wallet receipt.
    fun pickArcadeBonus(choice: Int) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            arcadeActionBusy = true
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/bonus/pick", payload("choice" to choice))
                recorded = true
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val scholar = receipt.optJSONObject("scholar")
                if (scholar != null) {
                    toast = "Scholar's question — ${scholar.optString("module").ifEmpty { scholar.optString("course") }.ifEmpty { "review set" }}"
                } else {
                    val prize = receipt.optJSONObject("prize")
                    toast = "Chest prize — ${arcadePrizeLabel(prize)}"
                }
            } catch (e: Exception) {
                error = if (recorded) "Pick saved. Sync arcade to refresh." else e.message ?: "Pick failed"
            } finally {
                working = false
                arcadeActionBusy = false
            }
        }
    }

    fun answerArcadeScholar(choice: Int) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            arcadeActionBusy = true
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/bonus/answer", payload("choice" to choice))
                recorded = true
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val paid = receipt.optInt("paid")
                toast =
                    when {
                        receipt.optBoolean("voided") -> "That review set changed — the question is void"
                        receipt.optBoolean("capped") -> "Daily review limit reached — the chest pays its base +$paid coins"
                        receipt.optBoolean("correct") -> "Correct! +$paid arcade coins"
                        else -> "Not quite — the chest still pays +$paid coins"
                    }
            } catch (e: Exception) {
                error = if (recorded) "Answer saved. Sync arcade to refresh." else e.message ?: "Answer failed"
            } finally {
                working = false
                arcadeActionBusy = false
            }
        }
    }

    private fun arcadePrizeLabel(prize: JSONObject?): String {
        prize ?: return ""
        return when (prize.optString("kind")) {
            "coins" -> "+${prize.optInt("coins")} arcade coins"
            "tickets" -> "+${prize.optInt("spins")} ticket${if (prize.optInt("spins") == 1) "" else "s"}"
            "respins" -> "+${prize.optInt("count")} free respin${if (prize.optInt("count") == 1) "" else "s"}"
            "scholar" -> "Scholar's question · base +${prize.optInt("coins")} coins"
            else -> prize.optString("kind")
        }
    }

    fun buyArcade(item: String) {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/buy", payload("item" to item))
                recorded = true
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                toast = "Five tickets loaded"
            } catch (e: Exception) {
                // A 2xx means the coins are already spent on the server; the receipt and the
                // failed refresh must read as a saved purchase, not a failure to retry.
                error = if (recorded) "Purchase saved. Sync arcade to refresh your wallet." else e.message ?: "Purchase failed"
            } finally {
                working = false
            }
        }
    }

    fun buyGear(item: String) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("gear/buy", payload("item" to item))
                recorded = true
                applyGearReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                toast = "Cosmetic unlocked"
            } catch (e: Exception) {
                if (e is ApiError && e.status == 401) {
                    invalidateSession()
                    error = e.message ?: "Purchase failed"
                } else {
                    // A 2xx means the cosmetic is already bought on the server; the receipt and the
                    // failed refresh must read as a saved purchase, not a failure to retry.
                    error = if (recorded) "Purchase saved. Sync profile to refresh your wallet." else e.message ?: "Purchase failed"
                }
            } finally {
                working = false
            }
        }
    }

    private fun applyGearReceipt(receipt: JSONObject) {
        val next = JSONObject(state.toString())
        receipt.optJSONObject("gear")?.let { gear -> next.put("gear", gear) }
        if (receipt.has("arcadeCoins")) {
            next.optJSONObject("player")?.put("arcadeCoins", receipt.optInt("arcadeCoins"))
        }
        state = next
    }

    fun strikeBoss() {
        viewModelScope.launch {
            if (working || arcadeActionBusy) return@launch
            working = true
            error = ""
            var recorded = false
            try {
                val receipt = api.action("boss/strike")
                recorded = true
                applyCasinoReceipt(receipt)
                acceptSnapshot(api.call("bootstrap"))
                val name = receipt.optJSONObject("boss")?.optString("name") ?: "The world boss"
                toast =
                    if (receipt.optBoolean("slain")) {
                        "$name is slain! +${receipt.optInt("coins")} coins"
                    } else {
                        "Hit for ${receipt.optInt("damage")} — ${receipt.optInt("hp")} HP left. +${receipt.optInt("coins")} coins"
                    }
            } catch (e: Exception) {
                error = if (recorded) "Strike saved. Sync arcade to refresh your wallet." else e.message ?: "Strike failed"
            } finally {
                working = false
            }
        }
    }

    private fun applyCasinoReceipt(receipt: JSONObject) {
        val next = JSONObject(state.toString())
        receipt.optJSONObject("casino")?.let { casino ->
            next.put("casino", casino)
            // The spin receipt is authoritative even if the following bootstrap fails,
            // so the wallet rides along here too.
            casino.optJSONObject("wallet")?.let { wallet ->
                next.optJSONObject("player")?.let { player ->
                    player.put("studyCoins", wallet.optInt("studyCoins", player.optInt("studyCoins")))
                    player.put("arcadeCoins", wallet.optInt("arcadeCoins", player.optInt("arcadeCoins")))
                    player.put("coins", wallet.optInt("coins", player.optInt("coins")))
                }
            }
        }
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
                runCatching { api.call("bootstrap") }.onSuccess { if (generation == sessionGeneration) acceptSnapshot(it) }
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
                acceptSnapshot(api.call("bootstrap"))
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

    fun refresh(): Job? = runOperation({ api.call("bootstrap") }, offlineAware = true)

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

    // Every accepted bootstrap means the server answered, so the offline banner goes with it.
    // Mutations and background syncs replace the snapshot on their own paths, not only through
    // runOperation, and a stale banner after a successful spin reads as a broken app (DIP-185).
    private fun applySnapshot(snapshot: JSONObject) {
        noticeWorldUnseal(state, snapshot)
        state = snapshot
        offline = false
    }

    private fun acceptSnapshot(snapshot: JSONObject) {
        applySnapshot(snapshot)
    }

    private fun noticeWorldUnseal(
        previous: JSONObject,
        next: JSONObject
    ) {
        val prevPlayer = previous.optJSONObject("player") ?: return
        val nextPlayer = next.optJSONObject("player") ?: return
        if (prevPlayer.optString("id") != nextPlayer.optString("id")) return
        if (next.optJSONObject("user")?.optString("role") != "player") return
        val prev = prevPlayer.optDouble("credits", -1.0)
        val credits = nextPlayer.optDouble("credits", -1.0)
        if (prev < 0.0 || credits <= prev) return
        CelebrationBeats.worldUnseal(prev, credits)?.let { celebration = it }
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
        noticeWorldUnseal(state, fresh)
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
            draftsError = ""
            runCatching { api.drafts() }
                .onSuccess {
                    drafts = it.optJSONArray("drafts") ?: JSONArray()
                    draftsLoaded = true
                }.onFailure { draftsError = it.message ?: "Could not load drafts" }
        }
    }

    /**
     * Posts the player's choice to the consent endpoint, then re-fetches bootstrap so
     * every screen sees the change from the same snapshot. A grant also re-runs a save
     * that failed on the gate with the text it was holding, so one tap is all the editor
     * needs. A withdrawal changes nothing the player can read or discard.
     */
    fun setCourseworkConsent(granted: Boolean) = setConsent("coursework", granted)

    fun setConsent(
        category: String,
        granted: Boolean
    ) {
        if (consentBusy || working) return
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        consentBusy = true
        viewModelScope.launch {
            try {
                runCatching {
                    api.consent(category, granted)
                    api.call("bootstrap")
                }.onSuccess { fresh ->
                    applyBootstrap(generation, ticket, fresh)
                    if (category == "coursework") {
                        draftConsentBlocked = false
                        draftConsentMessage = ""
                        // A save the gate refused retries here, in this coroutine, so its request
                        // lands after the grant and before the list refresh - with the text the
                        // editor is still holding.
                        val edit = draftEdit
                        if (granted && edit != null && edit.dirty) persistDraft(edit)
                        loadDrafts()
                    }
                }.onFailure { setNotice(it.message ?: "Could not update the consent") }
            } finally {
                consentBusy = false
            }
        }
    }

    // ── privacy & data (DIP-182, DIP-238) ────────────────────────────────
    // The server owns export, deletion, consent and the policy version; these actions only
    // carry the player's choice, and every mutation re-reads bootstrap so one snapshot feeds
    // every screen. Deletion leaves through invalidateSession so no player surface survives.
    val policy get() = state.optJSONObject("policy")
    var privacyBusy by androidx.compose.runtime.mutableStateOf(false)
        private set

    fun acceptPolicy() {
        if (privacyBusy || working) return
        val generation = sessionGeneration
        val ticket = ++inboxTicket
        privacyBusy = true
        viewModelScope.launch {
            try {
                api.acceptPolicy()
                applyBootstrap(generation, ticket, api.call("bootstrap"))
                setNotice("Policy accepted")
            } catch (e: Exception) {
                setNotice(e.message ?: "Could not record the policy acceptance")
            } finally {
                privacyBusy = false
            }
        }
    }

    fun exportData(onArchive: (ByteArray) -> Unit) {
        if (privacyBusy || working) return
        privacyBusy = true
        viewModelScope.launch {
            try {
                onArchive(api.exportArchive())
            } catch (e: Exception) {
                setNotice(e.message ?: "Could not export your data")
            } finally {
                privacyBusy = false
            }
        }
    }

    fun deleteAccount(
        password: String,
        onDeleted: () -> Unit
    ) {
        if (privacyBusy || working) return
        privacyBusy = true
        viewModelScope.launch {
            try {
                api.deleteAccount(password)
                invalidateSession()
                setNotice("Your account and its data were deleted")
                onDeleted()
            } catch (e: Exception) {
                setNotice(e.message ?: "Could not delete the account")
            } finally {
                privacyBusy = false
            }
        }
    }

    fun loadWorkspace(force: Boolean = false) {
        // The workspace is the player's own school copy, checkpoints and drafts; a
        // Game Master opening the course list gets the local lesson plan only.
        if (master) return
        if (workspace != null && !force) return
        workspaceError = ""
        viewModelScope.launch {
            runCatching { api.workspace() }
                .onSuccess {
                    workspace = it
                    workspaceError = ""
                }.onFailure {
                    workspaceError = it.message ?: "Could not load the coursework workspace"
                    setNotice(workspaceError)
                }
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

    // DIP-183: the Game Master's inspection copy. The bytes are handed straight to the viewer and
    // never stored; the dialog keeps them only while it is open.
    fun loadEvidenceFile(
        id: String,
        onResult: (Result<Pair<String, ByteArray>>) -> Unit
    ) {
        viewModelScope.launch { onResult(runCatching { api.evidenceFile(id) }) }
    }

    // The Game Master's inspection copy of a schedule snapshot's proof file. Same rules as the
    // evidence path: fetched for the open dialog only, never stored.
    fun loadScheduleFile(
        id: String,
        onResult: (Result<Pair<String, ByteArray>>) -> Unit
    ) {
        viewModelScope.launch { onResult(runCatching { api.scheduleFile(id) }) }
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
                val savedId = d?.optString("id") ?: edit.id
                val revision = d?.optInt("revision", edit.revision) ?: edit.revision
                val current = draftEdit
                // The editor may have moved on while this save was in flight. Only fold the
                // server's id/revision into the draft it belongs to; text typed during the
                // request was never sent, so it stays dirty and is saved again below rather
                // than being marked clean with words the server never received.
                val sameDraft =
                    current != null && current.assignmentRef == edit.assignmentRef && current.id == edit.id
                if (sameDraft) {
                    val pending =
                        current.body != edit.body || current.title != edit.title || current.revision != edit.revision
                    val next = current.copy(id = savedId, revision = revision, dirty = pending)
                    draftEdit = next
                    draftStatus = "Saved · revision $revision"
                    draftConflict = null
                    if (pending) {
                        draftSaveJob = viewModelScope.launch { persistDraft(next) }
                    }
                }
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
        mfaChallenge = null
        mfaEnrollSecret = null
        // One-time recovery codes are credentials; they must not survive a session change.
        mfaRecoveryCodes = emptyList()
        // A cached inspection copy of school evidence is private and only exists for the length
        // of the review session that opened it (DIP-183).
        runCatching { java.io.File(getApplication<android.app.Application>().cacheDir, "evidence").deleteRecursively() }
        sessionGeneration++
        inboxTicket = 0L
        inboxApplied = 0L
        newYearRequestTicket = 0L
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
        workspace = null
        workspaceError = ""
        // Arcade receipts and the level-up banner belong to the previous player's bank.
        lastSpin = null
        lastLevelUp = null
        celebration = null
        focus.reset()
        // Learner data cached for the previous account must not survive a logout,
        // a different sign-in, or a server change.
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
    private suspend fun releaseServerFocusSession() = focus.releaseServerSession()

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

    // Two-step sign-in (DIP-175). The password may only answer a challenge, so the form keeps
    // the username step and shows a code field until the session actually starts.
    var mfaChallenge by androidx.compose.runtime.mutableStateOf<String?>(null)
        private set

    var mfaEnrollSecret by androidx.compose.runtime.mutableStateOf<String?>(null)
        private set

    var mfaRecoveryCodes by androidx.compose.runtime.mutableStateOf<List<String>>(emptyList())
        private set

    fun signIn(
        path: String,
        payload: JSONObject
    ) {
        runOperation({
            if (path in setOf("setup", "register", "login")) invalidateSession()
            val result = api.action(path, payload)
            val challenge = result.optString("challenge")
            if (result.optBoolean("mfaRequired") && challenge.isNotBlank()) {
                mfaChallenge = challenge
                toast = "One more code"
            } else {
                toast = "Signed in"
            }
            api.call("bootstrap")
        })
    }

    fun submitMfaCode(code: String) {
        val challenge = mfaChallenge ?: return
        runOperation({
            try {
                api.loginMfa(challenge, code)
                mfaChallenge = null
                toast = "Signed in"
            } catch (e: ApiError) {
                // An expired challenge is dead; a wrong code keeps it for another attempt.
                if (e.status == 401 && e.message.orEmpty().contains("expired", ignoreCase = true)) mfaChallenge = null
                throw e
            }
            api.call("bootstrap")
        }, sessionLossOn401 = false)
    }

    fun mfaEnroll(password: String) {
        runOperation({
            mfaEnrollSecret = api.mfaEnroll(password).optString("secret")
            api.call("bootstrap")
        })
    }

    fun mfaConfirm(code: String) {
        runOperation({
            val result = api.mfaConfirm(code)
            mfaEnrollSecret = null
            val codes = result.optJSONArray("recoveryCodes")
            mfaRecoveryCodes = if (codes == null) emptyList() else (0 until codes.length()).map { codes.optString(it) }
            toast = "Two-step sign-in is on"
            api.call("bootstrap")
        })
    }

    fun cancelMfaChallenge() {
        mfaChallenge = null
    }

    fun dismissMfaRecoveryCodes() {
        mfaRecoveryCodes = emptyList()
    }

    fun cancelMfaEnrollment() {
        mfaEnrollSecret = null
    }

    fun upload(
        uri: android.net.Uri,
        course: String,
        status: String,
        grade: String
    ) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            error = ""
            var receipt: JSONObject? = null
            try {
                receipt = api.uploadEvidence(uri, course, status, grade)
                applySnapshot(api.call("bootstrap"))
                // Audit transparency: when the course's previous upload was flagged, the
                // resubmission receipt names what to fix instead of ending at "pending".
                val notes = receipt.optJSONObject("priorAudit")?.optString("notes").orEmpty()
                toast = if (notes.isNotEmpty()) "Evidence pending review. Your last upload for this course needed a second look: $notes" else "Evidence pending review"
            } catch (e: Exception) {
                if (e is ApiError && e.status == 401) invalidateSession() else error = e.message ?: "Request failed"
            } finally {
                working = false
            }
        }
    }

    fun request(
        path: String,
        payload: JSONObject = JSONObject(),
        method: String = "POST",
        onResult: (JSONObject) -> Unit
    ) {
        viewModelScope.launch {
            if (working) return@launch
            working = true
            newYearRequestTicket++
            error = ""
            var outcome: JSONObject? = null
            try {
                outcome = api.call(path, method, if (method == "GET") null else payload)
            } catch (e: Exception) {
                // Same contract as runOperation: a 401 means the session is gone, so the stale
                // snapshot must not keep rendering as signed in.
                if (e is ApiError && e.status == 401) invalidateSession() else error = e.message ?: "Request failed"
            } finally {
                working = false
            }
            // onResult runs after working clears so a callback may refresh bootstrap; a
            // throwing callback still surfaces through error instead of crashing the app.
            try {
                outcome?.let(onResult)
            } catch (e: Exception) {
                error = e.message ?: "Request failed"
            }
        }
    }

    private fun runOperation(
        block: suspend () -> JSONObject,
        success: String = "",
        trackLevelUp: Boolean = false,
        offlineAware: Boolean = false,
        sessionLossOn401: Boolean = true
    ): Job? {
        if (working) return null
        return viewModelScope.launch {
            if (working) return@launch
            working = true
            newYearRequestTicket++
            error = ""
            val beforeXp = if (trackLevelUp) playerXp() else -1L
            try {
                applySnapshot(block())
                if (success.isNotBlank()) toast = success
                if (trackLevelUp) maybeLevelUp(beforeXp, "study")
            } catch (e: Exception) {
                // The server dropped the session itself: the saved cookie is already gone
                // (QuestApi), so the snapshot and every player-scoped surface go with it,
                // or the shell would keep rendering the previous player as signed in.
                if (e is ApiError && e.status == 401 && sessionLossOn401) invalidateSession()
                error = e.message ?: "Request failed"
                // An ApiError means the server answered and refused; anything else on a
                // bootstrap read is the network, and only a snapshot already on screen can
                // be labelled as the last synced state.
                if (offlineAware && e !is ApiError && state.length() > 0) offline = true
            } finally {
                working = false
            }
        }
    }
}

// Lazy so loading this file for its top-level helpers never touches org.json, which the
// JVM unit-test classpath does not implement.
private val EMPTY_NOTIFICATIONS by lazy { JSONObject() }

private val EMPTY_CONSENT by lazy { JSONArray() }
