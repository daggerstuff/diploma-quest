package com.diplomaquest.nativeapp

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.IOException
import java.net.CookieHandler
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpURLConnection
import java.net.URL
import java.util.Base64

/** Authenticated v3 client. Cookies remain in memory and die when the app process exits. */
class QuestApi(private val context: Context) {
    private val prefs = context.getSharedPreferences("dq_config", Context.MODE_PRIVATE)
    var baseUrl: String = prefs.getString("server", "") ?: ""
        private set

    init {
        CookieHandler.setDefault(CookieManager(null, CookiePolicy.ACCEPT_ORIGINAL_SERVER))
    }

    fun configure(origin: String) {
        val url = URL(origin.trim().trimEnd('/'))
        require(url.protocol == "https" && url.host.isNotBlank() && url.path.isEmpty() && url.query == null && url.ref == null && url.userInfo == null) {
            "Use a HTTPS server origin, such as https://quest.example.com"
        }
        baseUrl = url.toString()
        prefs.edit().putString("server", baseUrl).apply()
        (CookieHandler.getDefault() as? CookieManager)?.cookieStore?.removeAll()
    }

    suspend fun call(path: String, method: String = "GET", json: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
        if (baseUrl.isEmpty()) throw IOException("Configure your HTTPS server first")
        require(path.matches(Regex("[a-zA-Z0-9_/-]+"))) { "Invalid API route" }
        val connection = (URL("$baseUrl/api/$path").openConnection() as HttpURLConnection)
        try {
            connection.connectTimeout = 15000
            connection.readTimeout = 30000
            connection.instanceFollowRedirects = false
            connection.requestMethod = method
            connection.setRequestProperty("Accept", "application/json")
            if (json != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(json.toString().toByteArray(Charsets.UTF_8)) }
            }
            connection.setRequestProperty("X-Diploma-Quest-Client", "android-native")
            val status = connection.responseCode
            val body = (if (status in 200..299) connection.inputStream else connection.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: "{}"
            if (status !in 200..299) {
                val reason = runCatching { JSONObject(body).optString("error", "HTTP $status") }.getOrDefault("HTTP $status")
                throw IOException(reason)
            }
            JSONObject(body)
        } finally { connection.disconnect() }
    }

    suspend fun action(path: String, json: JSONObject = JSONObject()): JSONObject = call(path, "POST", json)
    suspend fun uploadEvidence(uri: Uri, course: String, status: String, grade: String): JSONObject {
        val data = withContext(Dispatchers.IO) {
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
        return action("evidence", JSONObject().put("course_id", course).put("status", status)
            .put("grade", grade).put("source", "portal_screenshot").put("file", base64))
    }
}
