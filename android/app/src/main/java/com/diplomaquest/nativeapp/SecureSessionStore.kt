package com.diplomaquest.nativeapp

import android.content.Context

/**
 * Stores only the opaque session cookie, sealed with a non-exportable Android Keystore key.
 * No USCI credentials or password is stored here. Android backups are disabled in the manifest.
 */
internal class SecureSessionStore(
    context: Context
) {
    private val sealed = SealedPrefs(context, "dq_session_v1", "diploma_quest_session_v1")

    @Synchronized
    fun save(cookie: String) {
        require(COOKIE.matches(cookie)) { "Invalid session" }
        sealed.save(cookie)
    }

    @Synchronized
    fun load(): String? {
        val cookie = sealed.load() ?: return null
        if (!COOKIE.matches(cookie)) {
            sealed.clear()
            return null
        }
        return cookie
    }

    @Synchronized
    fun clear() = sealed.clear()

    private companion object {
        val COOKIE = Regex("^dq_session=[A-Za-z0-9_-]{1,256}$")
    }
}
