package com.diplomaquest.nativeapp

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

fun JSONObject?.string(
    key: String,
    fallback: String = ""
): String = this?.optString(key, fallback) ?: fallback

fun JSONObject?.int(key: String): Int = this?.optInt(key) ?: 0

fun org.json.JSONArray?.objects(): List<JSONObject> = (0 until (this?.length() ?: 0)).mapNotNull { this?.optJSONObject(it) }

fun payload(vararg args: Pair<String, Any>): JSONObject = JSONObject().apply { args.forEach { (k, v) -> put(k, v) } }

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
        "arcade" -> "Arcade"
        else -> null
    }

/** Claim rows carry server reward ids; people see the catalog name when we have one. */
internal fun rewardClaimLabel(
    claim: JSONObject?,
    vararg catalogs: JSONArray?
): String {
    val id = claim?.optString("reward_id").orEmpty()
    if (id == "birthday-wish-2026") return "Birthday wish voucher"
    // Milestone claims are stored with a "milestone:" prefix around the catalog id.
    val bare = id.removePrefix("milestone:").takeIf { it.isNotEmpty() } ?: id
    for (catalog in catalogs) {
        catalog
            ?.objects()
            ?.firstOrNull { it.optString("id") == id || it.optString("id") == bare }
            ?.let { entry ->
                val name = entry.optString("name").ifBlank { entry.optString("title") }
                if (name.isNotBlank()) return name
            }
    }
    if (id.isBlank()) return "Reward"
    return id
        .split('-', '_')
        .filter { it.isNotBlank() }
        .joinToString(" ") { part -> part.replaceFirstChar { ch -> ch.uppercase() } }
}

/** The bell shows a count up to nine, then the same `9+` the web badge uses. */
internal fun notificationBadgeLabel(unread: Int): String = if (unread > 9) "9+" else unread.toString()

internal fun notificationBellLabel(unread: Int): String = if (unread > 0) "Quest notes, $unread unread" else "Quest notes"

/** Power expiries arrive as ISO instants; render them in the device's own zone and locale. */
fun powerExpiryLabel(expiresAt: String): String =
    runCatching {
        Instant
            .parse(expiresAt)
            .atZone(ZoneId.systemDefault())
            .format(DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM))
    }.getOrDefault(expiresAt)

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

/** One-line summary of an Ellie event's effects, shared by the player card and the master panel. */
internal fun eventEffectText(event: JSONObject): String {
    val parts = mutableListOf<String>()
    parts += "Casino ×${event.optInt("casinoMult", 1)}"
    parts += "daily quest +${event.optInt("questBonus", 0)} XP"
    if (event.optInt("vaultMult", 1) > 1) parts += "vault ×${event.optInt("vaultMult")}"
    if (event.optInt("jackpotFloor", 0) > 0) parts += "jackpot floor ${event.optInt("jackpotFloor")}"
    val machine = event.optString("spotlightMachine")
    if (machine.isNotEmpty()) {
        val machineName = event.optString("spotlightMachineName").ifEmpty { machine }
        parts += "spotlight $machineName" +
            if (event.optInt("spotlightXp", 0) > 0) " +${event.optInt("spotlightXp")} XP" else ""
    }
    if (event.optInt("cacheMult", 1) > 1) parts += "coin cache ×${event.optInt("cacheMult")}"
    if (event.optString("cosmetic").isNotEmpty()) parts += "limited cosmetic"
    return parts.joinToString(" · ")
}

/** The Home header subtitle follows the server's greeting so the celebration phase stops saying eve. */
internal fun newYearHomeSubtitle(greeting: String?): String {
    val resolved = greeting?.takeIf { it.isNotBlank() } ?: "New Year's Eve, Tay!"
    return "$resolved One small promise for the year ahead."
}

/** Countdown label for the New Year card; the server's targetAt carries fractional seconds. */
internal fun newYearCountdownText(
    targetAt: String,
    nowMs: Long
): String {
    val targetMs = runCatching { Instant.parse(targetAt).toEpochMilli() }.getOrNull() ?: return "The new year is here"
    val remaining = (targetMs - nowMs).coerceAtLeast(0L)
    if (remaining <= 0) return "The new year is here"
    val days = remaining / 86_400_000L
    val hours = (remaining / 3_600_000L) % 24
    val minutes = (remaining / 60_000L) % 60
    val seconds = (remaining / 1_000L) % 60
    return "${days}d ${String.format(Locale.US, "%02d:%02d:%02d", hours, minutes, seconds)}"
}
