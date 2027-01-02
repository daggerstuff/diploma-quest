package com.diplomaquest.nativeapp

import android.content.Context
import android.net.Uri
import androidx.core.content.edit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64

/**
 * A non-2xx API reply. It carries the HTTP status on top of the server's own
 * message, so a caller can react to the code itself - a 403 consent gate is not
 * the same problem as a 403 role check - without re-reading the copy.
 */
class ApiError(
    val status: Int,
    message: String,
    val code: String? = null
) : IOException(message)

/** Native HTTPS client with encrypted session restoration across process restarts. */
class QuestApi(
    private val context: Context
) {
    private val prefs = context.getSharedPreferences("dq_config", Context.MODE_PRIVATE)
    var baseUrl: String = prefs.getString("server", null)?.trimEnd('/')?.takeIf { it.isNotEmpty() } ?: DEFAULT_SERVER.trimEnd('/')
        private set

    private val sessions = SecureSessionStore(context)

    companion object {
        /** Production server. Pre-configured so the app works on first launch. */
        const val DEFAULT_SERVER = "https://quest.pixelthis.app/"

        // Bootstrap and every JSON reply are far under 1 MB; the cap only stops a runaway body.
        private const val MAX_JSON_BYTES = 16 * 1024 * 1024

        // Evidence uploads are capped at 5 MB server-side, so a served file never needs more.
        private const val MAX_FILE_BYTES = 8 * 1024 * 1024

        // The export zip carries every evidence file the learner owns (quota is 100 MB).
        private const val MAX_EXPORT_BYTES = 160 * 1024 * 1024
    }

    /** Validates a server origin without touching any state; returns the normalized origin. */
    fun validatedOrigin(origin: String): String {
        val url = URL(origin.trim().trimEnd('/'))
        require(url.protocol == "https" && url.host.isNotBlank() && url.path.isEmpty() && url.query == null && url.ref == null && url.userInfo == null) {
            "Use a HTTPS server origin, such as https://quest.example.com"
        }
        return url.toString()
    }

    fun configure(origin: String) {
        baseUrl = validatedOrigin(origin)
        prefs.edit { putString("server", baseUrl) }
        sessions.clear()
    }

    private fun rememberSession(setCookie: String) {
        if (setCookie.contains("Max-Age=0", ignoreCase = true)) {
            sessions.clear()
            return
        }
        Regex("(?:^|\\s)(dq_session=[A-Za-z0-9_-]+)")
            .find(setCookie)
            ?.groupValues
            ?.get(1)
            ?.let(sessions::save)
    }

    suspend fun call(
        path: String,
        method: String = "GET",
        json: JSONObject? = null
    ): JSONObject =
        withContext(Dispatchers.IO) {
            if (baseUrl.isEmpty()) throw IOException("Configure your HTTPS server first")
            // A discard carries its revision as a query parameter, so the route allows `?=` and
            // a numeric value; the ids it is built from are server-generated.
            require(path.matches(Regex("[a-zA-Z0-9_/?=&.-]+"))) { "Invalid API route" }
            val connection = (URL("$baseUrl/api/$path").openConnection() as HttpURLConnection)
            try {
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                connection.instanceFollowRedirects = false
                connection.requestMethod = method
                connection.setRequestProperty("Accept", "application/json")
                sessions.load()?.let { connection.setRequestProperty("Cookie", it) }
                connection.setRequestProperty("X-Diploma-Quest-Client", "android-native")
                if (json != null) {
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.outputStream.use { it.write(json.toString().toByteArray(Charsets.UTF_8)) }
                }
                val status = connection.responseCode
                connection.getHeaderField("Set-Cookie")?.let(::rememberSession)
                // A wrong second factor is a 401 that must not discard the cookie another
                // session on this device already holds, so login/mfa is exempt like login.
                if (status == 401 && path != "login" && path != "login/mfa") sessions.clear()
                val body = connection.readBody(MAX_JSON_BYTES)
                if (status !in 200..299) {
                    val parsed = runCatching { JSONObject(body) }.getOrNull()
                    val reason = parsed?.optString("error")?.ifBlank { null } ?: "HTTP $status"
                    throw ApiError(status, reason, parsed?.optString("code")?.ifBlank { null })
                }
                JSONObject(body)
            } finally {
                connection.disconnect()
            }
        }

    /** Reads a response body with a hard cap, so a misbehaving endpoint cannot exhaust memory. */
    private fun HttpURLConnection.readBody(limit: Int): String {
        val stream = if (responseCode in 200..299) inputStream else errorStream ?: return "{}"
        return stream.use { input ->
            val out = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                total += n
                if (total > limit) throw IOException("Response exceeds $limit bytes")
                out.write(buffer, 0, n)
            }
            out.toString(Charsets.UTF_8)
        }
    }

    /** Reads a binary response body with a hard cap. */
    private fun HttpURLConnection.readBytes(limit: Int): ByteArray =
        inputStream.use { input ->
            val out = java.io.ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                total += n
                if (total > limit) throw IOException("Response exceeds $limit bytes")
                out.write(buffer, 0, n)
            }
            out.toByteArray()
        }

    suspend fun action(
        path: String,
        json: JSONObject = JSONObject()
    ): JSONObject = call(path, "POST", json)

    // Two-step sign-in (DIP-175). The password answers a challenge token and only the code
    // starts the session, so signing in is two calls; enrollment returns the secret and its
    // otpauth URI once, and confirmation returns the recovery codes once.
    suspend fun loginMfa(
        challenge: String,
        code: String
    ): JSONObject = action("login/mfa", JSONObject().put("challenge", challenge).put("code", code))

    suspend fun mfaEnroll(password: String): JSONObject = action("mfa/enroll", JSONObject().put("password", password))

    suspend fun mfaConfirm(code: String): JSONObject = action("mfa/confirm", JSONObject().put("code", code))

    // Quest notes travel as one payload on every surface. The server owns the copy and the
    // read/dismiss/clear state, so these four calls are all this client needs to stay in
    // step with a browser that cleared the same inbox a moment ago.
    suspend fun notifications(): JSONObject = call("notifications")

    suspend fun readNotifications(ids: List<String> = emptyList()): JSONObject {
        val payload = JSONObject()
        if (ids.isNotEmpty()) payload.put("ids", JSONArray(ids))
        return action("notifications/read", payload)
    }

    suspend fun dismissNotification(id: String): JSONObject = action("notifications/dismiss", JSONObject().put("id", id))

    suspend fun clearNotifications(): JSONObject = action("notifications/clear")

    // Coursework drafts (DIP-53). The server owns the revision, so a save always carries the
    // one this screen last saw and a discard carries the one it is about to remove.
    suspend fun drafts(): JSONObject = call("drafts")

    suspend fun draft(id: String): JSONObject = call("drafts/$id")

    suspend fun saveDraft(payload: JSONObject): JSONObject = action("drafts", payload)

    suspend fun discardDraft(
        id: String,
        revision: Int
    ): JSONObject = call("drafts/$id?revision=$revision", "DELETE")

    // Coursework consent (DIP-57): POST api/consent {category, granted}. The endpoint
    // stores one choice per category; the caller re-fetches bootstrap so every screen
    // sees the change from one snapshot.
    suspend fun consent(
        category: String,
        granted: Boolean
    ): JSONObject = action("consent", JSONObject().put("category", category).put("granted", granted))

    // Self-service data rights (DIP-182, DIP-238). The export route answers a zip, so it
    // cannot go through call(), which decodes JSON; deletion carries its own confirmation
    // and the server refuses a wrong word or password on its own.
    suspend fun exportArchive(): ByteArray =
        withContext(Dispatchers.IO) {
            if (baseUrl.isEmpty()) throw IOException("Configure your HTTPS server first")
            val connection = (URL("$baseUrl/api/export").openConnection() as HttpURLConnection)
            try {
                connection.connectTimeout = 15000
                connection.readTimeout = 60000
                connection.instanceFollowRedirects = false
                connection.requestMethod = "GET"
                connection.setRequestProperty("Accept", "application/zip")
                sessions.load()?.let { connection.setRequestProperty("Cookie", it) }
                connection.setRequestProperty("X-Diploma-Quest-Client", "android-native")
                val status = connection.responseCode
                if (status == 401) sessions.clear()
                if (status !in 200..299) {
                    val body = connection.readBody(MAX_JSON_BYTES)
                    val parsed = runCatching { JSONObject(body) }.getOrNull()
                    val reason = parsed?.optString("error")?.ifBlank { null } ?: "HTTP $status"
                    throw ApiError(status, reason, parsed?.optString("code")?.ifBlank { null })
                }
                connection.readBytes(MAX_EXPORT_BYTES)
            } finally {
                connection.disconnect()
            }
        }

    // The Game Master's inspection copy of one evidence file (DIP-183). The route is master-only,
    // answers the stored bytes with their own content type, and verifies a PDF before serving it;
    // a refusal keeps the server's message so the queue can show why.
    suspend fun evidenceFile(id: String): Pair<String, ByteArray> = downloadFile("evidence/$id/file", id)

    // The same inspection path for a pasted schedule's proof attachment: master-only, bytes
    // verified against the snapshot hash before they are served.
    suspend fun scheduleFile(id: String): Pair<String, ByteArray> = downloadFile("import/schedule/$id/file", id)

    private suspend fun downloadFile(
        route: String,
        id: String
    ): Pair<String, ByteArray> =
        withContext(Dispatchers.IO) {
            if (baseUrl.isEmpty()) throw IOException("Configure your HTTPS server first")
            require(id.matches(Regex("[\\w-]+"))) { "Invalid file id" }
            val connection = (URL("$baseUrl/api/$route").openConnection() as HttpURLConnection)
            try {
                connection.connectTimeout = 15000
                connection.readTimeout = 60000
                connection.instanceFollowRedirects = false
                connection.requestMethod = "GET"
                sessions.load()?.let { connection.setRequestProperty("Cookie", it) }
                connection.setRequestProperty("X-Diploma-Quest-Client", "android-native")
                val status = connection.responseCode
                if (status == 401) sessions.clear()
                if (status !in 200..299) {
                    val body = connection.readBody(MAX_JSON_BYTES)
                    val parsed = runCatching { JSONObject(body) }.getOrNull()
                    val reason = parsed?.optString("error")?.ifBlank { null } ?: "HTTP $status"
                    throw ApiError(status, reason, parsed?.optString("code")?.ifBlank { null })
                }
                val type = connection.contentType?.substringBefore(';') ?: "application/octet-stream"
                type to connection.readBytes(MAX_FILE_BYTES)
            } finally {
                connection.disconnect()
            }
        }

    suspend fun deleteAccount(password: String): JSONObject = call("account", "DELETE", PrivacyActions.deletePayload(password))

    suspend fun acceptPolicy(): JSONObject = action("policy/accept")

    // USCI coursework workspace (DIP-52). The server joins the curriculum with the
    // pasted school schedule, lesson checkpoints and drafts; it is not a live school read.
    suspend fun workspace(): JSONObject = call("workspace")

    // DIP-55: a save that has seen a checkpoint carries its revision. A stale
    // one is refused with 409 and the current row, so the caller reloads the
    // workspace instead of keeping a write that lost the race.
    suspend fun checkpoint(
        scope: String,
        ref: String,
        position: String,
        baseRevision: Int? = null
    ): JSONObject {
        val payload =
            JSONObject()
                .put("source", "usci")
                .put("scope", scope)
                .put("ref", ref)
                .put("position", position)
        if (baseRevision != null) payload.put("base_revision", baseRevision)
        return call("checkpoints", "PUT", payload)
    }

    /**
     * POST a companion turn and consume its Server-Sent Events. Every event is handed to
     * [onEvent] in order so the caller can paint streamed chunks and honour a reset before
     * the final done payload is returned. A server that answers with plain JSON is returned
     * directly, so the app keeps working against an older deployment.
     */
    suspend fun streamAction(
        path: String,
        json: JSONObject,
        onEvent: suspend (JSONObject) -> Unit
    ): JSONObject =
        withContext(Dispatchers.IO) {
            if (baseUrl.isEmpty()) throw IOException("Configure your HTTPS server first")
            require(path.matches(Regex("[a-zA-Z0-9_/-]+"))) { "Invalid API route" }
            val connection = (URL("$baseUrl/api/$path").openConnection() as HttpURLConnection)
            try {
                connection.connectTimeout = 15000
                connection.readTimeout = 30000
                connection.instanceFollowRedirects = false
                connection.requestMethod = "POST"
                connection.setRequestProperty("Accept", "text/event-stream")
                sessions.load()?.let { connection.setRequestProperty("Cookie", it) }
                connection.setRequestProperty("X-Diploma-Quest-Client", "android-native")
                connection.setRequestProperty("Content-Type", "application/json")
                connection.doOutput = true
                connection.outputStream.use { it.write(json.toString().toByteArray(Charsets.UTF_8)) }
                val status = connection.responseCode
                connection.getHeaderField("Set-Cookie")?.let(::rememberSession)
                if (status == 401) sessions.clear()
                if (status !in 200..299) {
                    val body = connection.readBody(MAX_JSON_BYTES)
                    val reason = runCatching { JSONObject(body).optString("error", "HTTP $status") }.getOrDefault("HTTP $status")
                    throw IOException(reason)
                }
                if (connection.contentType?.startsWith("text/event-stream") != true) {
                    val body = connection.readBody(MAX_JSON_BYTES)
                    return@withContext JSONObject(body)
                }
                val reader = connection.inputStream.bufferedReader()
                var done: JSONObject? = null
                while (true) {
                    val line = reader.readLine() ?: break
                    if (!line.startsWith("data:")) continue
                    val event = runCatching { JSONObject(line.substring(5).trim()) }.getOrNull() ?: continue
                    onEvent(event)
                    if (event.has("error")) throw IOException(event.optString("error", "Ellie is resting right now"))
                    if (event.optBoolean("done")) done = event
                }
                done ?: throw IOException("Ellie stopped before finishing her reply")
            } finally {
                connection.disconnect()
            }
        }

    suspend fun uploadEvidence(
        uri: Uri,
        course: String,
        status: String,
        grade: String
    ): JSONObject {
        val data =
            withContext(Dispatchers.IO) {
                context.contentResolver.openInputStream(uri)?.use { stream ->
                    val buffer = java.io.ByteArrayOutputStream()
                    val part = ByteArray(8192)
                    while (true) {
                        val n = stream.read(part)
                        if (n < 0) break
                        buffer.write(part, 0, n)
                        if (buffer.size() > 5 * 1024 * 1024) throw IOException("Evidence exceeds 5 MB")
                    }
                    buffer.toByteArray()
                } ?: throw IOException("Unable to read selected file")
            }
        val base64 = Base64.getEncoder().encodeToString(data)
        val source = EvidenceSource.forMimeType(context.contentResolver.getType(uri))
        return action(
            "evidence",
            JSONObject()
                .put("course_id", course)
                .put("status", status)
                .put("grade", grade)
                .put("source", source)
                .put("file", base64)
        )
    }
}
