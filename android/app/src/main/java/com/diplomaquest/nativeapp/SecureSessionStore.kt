package com.diplomaquest.nativeapp

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.content.edit
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Stores only the opaque session cookie, encrypted with a non-exportable Android Keystore key.
 * No USCI credentials or password is stored here. Android backups are disabled in the manifest.
 */
internal class SecureSessionStore(
    context: Context
) {
    private val prefs = context.getSharedPreferences("dq_session_v1", Context.MODE_PRIVATE)
    private val alias = "diploma_quest_session_v1"
    private val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    private fun key(): SecretKey {
        (keyStore.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec
                .Builder(
                    alias,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
                ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    @Synchronized fun save(cookie: String) {
        require(Regex("^dq_session=[A-Za-z0-9_-]+$").matches(cookie)) { "Invalid session" }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val ciphertext = cipher.doFinal(cookie.toByteArray(Charsets.UTF_8))
        val packed = cipher.iv + ciphertext
        prefs.edit { putString("sealed", Base64.encodeToString(packed, Base64.NO_WRAP)) }
    }

    @Synchronized fun load(): String? {
        val encoded = prefs.getString("sealed", null) ?: return null
        return try {
            val packed = Base64.decode(encoded, Base64.NO_WRAP)
            require(packed.size > 12 + 16)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, packed.copyOfRange(0, 12)))
            val cookie = String(cipher.doFinal(packed.copyOfRange(12, packed.size)), Charsets.UTF_8)
            cookie.takeIf { Regex("^dq_session=[A-Za-z0-9_-]+$").matches(it) }
                ?: error("Invalid stored session")
        } catch (_: Exception) {
            clear()
            null
        }
    }

    @Synchronized fun clear() {
        prefs.edit(commit = true) { remove("sealed") }
    }
}
