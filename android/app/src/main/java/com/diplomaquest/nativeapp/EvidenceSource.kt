package com.diplomaquest.nativeapp

// The server records how a row arrived (portal_export, portal_screenshot, manual) and the
// review trail depends on it being true. The picker accepts PNG, JPEG and PDF, so the
// provenance follows the file the learner actually chose rather than a constant (DIP-184).
internal object EvidenceSource {
    const val PORTAL_EXPORT = "portal_export"
    const val PORTAL_SCREENSHOT = "portal_screenshot"
    const val MANUAL = "manual"

    fun forMimeType(mimeType: String?): String {
        val type = mimeType?.trim()?.lowercase() ?: return MANUAL
        return when {
            type == "application/pdf" -> PORTAL_EXPORT
            type.startsWith("image/") -> PORTAL_SCREENSHOT
            else -> MANUAL
        }
    }
}
