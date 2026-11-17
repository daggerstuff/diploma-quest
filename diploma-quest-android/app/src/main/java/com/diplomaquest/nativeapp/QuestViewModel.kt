package com.diplomaquest.nativeapp

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.os.SystemClock
import android.net.Uri
import org.json.JSONObject
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue

class QuestViewModel(app: Application) : AndroidViewModel(app) {
    val api = QuestApi(app)
    var state by androidx.compose.runtime.mutableStateOf(JSONObject())
        private set
    var error by androidx.compose.runtime.mutableStateOf("")
    var working by androidx.compose.runtime.mutableStateOf(false)
        private set
    var toast by androidx.compose.runtime.mutableStateOf("")
        private set
    // Elapsed realtime cannot be advanced by adjusting the device wall clock.
    // This is UX-level validation only: server-side attestations will be required for anti-abuse.
    var focusStartElapsedMs by androidx.compose.runtime.mutableStateOf<Long?>(null)
        private set
    var focusReady by androidx.compose.runtime.mutableStateOf(false)
        private set
    fun startFocus() { focusStartElapsedMs = SystemClock.elapsedRealtime(); focusReady = false }
    fun cancelFocus() { focusStartElapsedMs = null; focusReady = false }
    fun focusRemainingMs(): Long {
        val start = focusStartElapsedMs ?: return 25L * 60 * 1000
        return (25L * 60 * 1000 - (SystemClock.elapsedRealtime() - start)).coerceAtLeast(0L)
    }
    fun updateFocus() { focusReady = focusStartElapsedMs != null && focusRemainingMs() == 0L }
    fun finishFocus() {
        if (!focusReady || working) return
        runOperation({
            api.action("focus").also { cancelFocus() }
            api.call("bootstrap")
        }, "Focus session recorded")
    }
    fun setNotice(message: String) { toast = message }
    fun showError(message: String) { error = message }
    fun importCsv(uri: Uri, onLoaded: (String) -> Unit) {
        viewModelScope.launch {
            working = true; error = ""
            try {
                val csv = withContext(Dispatchers.IO) {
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
            } catch (e: Exception) { error = e.message ?: "Could not read CSV" }
            finally { working = false }
        }
    }
    val configured get() = api.baseUrl.isNotEmpty()
    val authenticated get() = state.optBoolean("authenticated")
    val initialized get() = state.optBoolean("initialized")
    val master get() = state.optJSONObject("user")?.optString("role") == "master"

    init { if (configured) refresh() }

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
            try { appRelease = AppUpdates.latest(getApplication()) }
            catch (_: java.io.IOException) { appRelease = null }
            catch (_: org.json.JSONException) { appRelease = null }
            catch (_: IllegalArgumentException) { appRelease = null }
        }
    }
    fun claimBirthdayPresent() = execute("birthday/present", message = "Your birthday wish voucher is saved in the Reward Vault. The wish is your choice, Tay. Choose it now or whenever you are ready.")
    fun saveBirthdayWish(wish: String) = execute("birthday/wish", payload("wish" to wish), "Your birthday wish is saved. Your Game Master can see your choice.")
    fun previewBirthday() {
        viewModelScope.launch {
            try { birthdayPreview = api.call("admin/birthday-preview") }
            catch (e: Exception) { showError(e.message ?: "Preview unavailable") }
        }
    }
    fun closeBirthdayPreview() { birthdayPreview = null }
    fun checkBirthday() {
        if (!authenticated || working || birthdaySaving) return
        viewModelScope.launch {
            try {
                val event = api.call("birthday")
                state = JSONObject(state.toString()).put("birthday", event)
            } catch (_: Exception) {
                val notes = birthday.optJSONArray("hints")
                state = JSONObject(state.toString()).put("birthday", JSONObject().put("eligible", false).apply {
                    if (notes != null) put("hints", notes)
                })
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
        val eventId = birthday.optString("eventId")
        birthdaySaving = true; birthdayError = ""
        viewModelScope.launch {
            try {
                val event = api.action("birthday/dismiss", payload("eventId" to eventId))
                state = JSONObject(state.toString()).put("birthday", event)
            } catch (_: Exception) { birthdayError = "Could not save. Reconnect and try again; your progress is safe." }
            finally { birthdaySaving = false }
        }
    }
    fun clearToast() { toast = "" }
    // Ellie's fortune machine: spins, reel results and raid digs all stay server-owned.
    var lastSpin by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var lastDig by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    val casino get() = state.optJSONObject("casino") ?: JSONObject()
    fun spinSlots() {
        viewModelScope.launch {
            if (working) return@launch
            working = true; error = ""
            var recorded = false
            try {
                lastDig = null
                val receipt = api.action("casino/spin")
                lastSpin = receipt; recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
            }
            catch (e: Exception) { error = if (recorded) "Turn saved. Sync arcade to refresh your wallet." else e.message ?: "Spin failed" }
            finally { working = false }
        }
    }
    fun digSpot(hole: Int) {
        viewModelScope.launch {
            if (working) return@launch
            working = true; error = ""
            var recorded = false
            try {
                val receipt = api.action("casino/dig", payload("hole" to hole))
                lastDig = receipt; recorded = true
                applyCasinoReceipt(receipt)
                state = api.call("bootstrap")
            }
            catch (e: Exception) { error = if (recorded) "Dig saved. Sync arcade to refresh your wallet." else e.message ?: "Dig failed" }
            finally { working = false }
        }
    }
    private fun applyCasinoReceipt(receipt: JSONObject) {
        receipt.optJSONObject("casino")?.let { state = JSONObject(state.toString()).put("casino", it) }
    }
    // Ellie's how-to plays once per app session when the Quest Board opens the machine.
    var slotsHowToSeen by androidx.compose.runtime.mutableStateOf(false)
        private set
    fun markSlotsHowToSeen() { slotsHowToSeen = true }
    var studyModule by androidx.compose.runtime.mutableStateOf<JSONObject?>(null)
        private set
    var studyBusy by androidx.compose.runtime.mutableStateOf(false)
        private set
    var studyAnswer by androidx.compose.runtime.mutableStateOf("")
        private set
    var studyError by androidx.compose.runtime.mutableStateOf("")
        private set
    fun openStudy(course: JSONObject, module: JSONObject) {
        studyModule = JSONObject()
            .put("course", course.optString("name"))
            .put("module", module.optString("name"))
            .put("learn", module.optString("learn"))
            .put("mastery", module.optString("mastery"))
        studyAnswer = ""; studyError = ""; studyBusy = false
    }
    fun closeStudy() { studyModule = null; studyBusy = false }
    fun askEllie(question: String) {
        val lesson = studyModule ?: return
        if (studyBusy || question.isBlank()) return
        studyBusy = true; studyError = ""; studyAnswer = ""
        viewModelScope.launch {
            try {
                val reply = api.action("study/ask", JSONObject()
                    .put("question", question.trim())
                    .put("course", lesson.optString("course"))
                    .put("module", lesson.optString("module"))
                    .put("learn", lesson.optString("learn"))
                    .put("mastery", lesson.optString("mastery")))
                studyAnswer = reply.optString("answer")
            } catch (e: Exception) {
                studyError = e.message ?: "Ellie could not answer"
            } finally { studyBusy = false }
        }
    }
    fun changeServer(url: String) { runOperation({ api.configure(url); api.call("bootstrap") }, "Server connected") }
    fun refresh() = runOperation({ api.call("bootstrap") })
    fun execute(path: String, payload: JSONObject = JSONObject(), message: String = "Saved") {
        runOperation({ val result = api.action(path, payload); toast = if (path == "weekly") result.optString("prize", message) else message; api.call("bootstrap") })
    }
    fun upload(uri: android.net.Uri, course: String, status: String, grade: String) {
        runOperation({ api.uploadEvidence(uri, course, status, grade); api.call("bootstrap") }, "Evidence pending review")
    }
    fun request(path: String, payload: JSONObject = JSONObject(), onResult: (JSONObject) -> Unit) {
        viewModelScope.launch {
            if (working) return@launch
            working = true; error = ""
            try { onResult(api.action(path, payload)) }
            catch(e: Exception) { error = e.message ?: "Request failed" }
            finally { working = false }
        }
    }
    private fun runOperation(block: suspend () -> JSONObject, success: String = "") {
        viewModelScope.launch {
            if (working) return@launch
            working = true; error = ""
            try { state = block(); if (success.isNotBlank()) toast = success }
            catch(e: Exception) { error = e.message ?: "Request failed" }
            finally { working = false }
        }
    }
}

fun JSONObject?.string(key: String, fallback: String = ""): String = this?.optString(key, fallback) ?: fallback
fun JSONObject?.int(key: String): Int = this?.optInt(key) ?: 0
fun org.json.JSONArray?.objects(): List<JSONObject> = (0 until (this?.length() ?: 0)).mapNotNull { this?.optJSONObject(it) }
fun payload(vararg args: Pair<String, Any>): JSONObject = JSONObject().apply { args.forEach { (k,v) -> put(k,v) } }

