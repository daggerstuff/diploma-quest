package com.diplomaquest.nativeapp

import android.content.Context

/**
 * The focus receipt is the only handle on a server-owned session: no endpoint reports the
 * active one, so a process kill that forgets this token orphans the row until its window
 * expires. This record is versioned and line-oriented rather than JSON so the codec and the
 * restore arithmetic run as plain JVM unit tests, where Android's org.json is only a stub.
 */
internal data class FocusSnapshot(
    val sessionId: String,
    val preset: FocusPreset,
    val phase: FocusPhase,
    val selectedCourseId: String,
    val totalPhaseMs: Long,
    val remainingMs: Long,
    val accumulatedMs: Long,
    val segmentStartElapsedMs: Long?,
    val elapsedStudyMs: Long,
    val completedPomodoros: Int,
    val savedAtWallMs: Long
)

internal object FocusPersistence {
    private const val HEADER = "dq-focus-1"
    private const val NO_SEGMENT = -1L
    const val STALE_AFTER_MS = 24L * 60L * 60L * 1000L

    fun encode(snapshot: FocusSnapshot): String =
        buildString {
            appendLine(HEADER)
            appendLine("sessionId=${snapshot.sessionId}")
            appendLine("preset=${snapshot.preset.name}")
            appendLine("phase=${snapshot.phase.name}")
            appendLine("course=${snapshot.selectedCourseId}")
            appendLine("total=${snapshot.totalPhaseMs}")
            appendLine("remaining=${snapshot.remainingMs}")
            appendLine("accumulated=${snapshot.accumulatedMs}")
            appendLine("segmentStart=${snapshot.segmentStartElapsedMs ?: NO_SEGMENT}")
            appendLine("elapsedStudy=${snapshot.elapsedStudyMs}")
            appendLine("pomodoros=${snapshot.completedPomodoros}")
            appendLine("savedAt=${snapshot.savedAtWallMs}")
        }.trimEnd()

    fun decode(raw: String): FocusSnapshot? {
        val lines = raw.lineSequence().filter { it.isNotBlank() }.toList()
        if (lines.firstOrNull() != HEADER) return null
        val values =
            lines
                .drop(1)
                .mapNotNull { line ->
                    val at = line.indexOf('=')
                    if (at <= 0) null else line.substring(0, at) to line.substring(at + 1)
                }.toMap()
        return try {
            FocusSnapshot(
                sessionId = values.getValue("sessionId").takeIf { it.isNotBlank() } ?: return null,
                preset = FocusPreset.valueOf(values.getValue("preset")),
                phase = FocusPhase.valueOf(values.getValue("phase")),
                selectedCourseId = values["course"].orEmpty(),
                totalPhaseMs = values.getValue("total").toLong().coerceAtLeast(1L),
                remainingMs = values.getValue("remaining").toLong().coerceAtLeast(0L),
                accumulatedMs = values.getValue("accumulated").toLong().coerceAtLeast(0L),
                segmentStartElapsedMs = values.getValue("segmentStart").toLong().takeIf { it != NO_SEGMENT },
                elapsedStudyMs = values.getValue("elapsedStudy").toLong().coerceAtLeast(0L),
                completedPomodoros = values.getValue("pomodoros").toInt().coerceAtLeast(0),
                savedAtWallMs = values.getValue("savedAt").toLong()
            )
        } catch (_: Exception) {
            null
        }
    }

    /**
     * Remaining time for a restored block. `elapsedRealtime` is authoritative while the boot
     * is unchanged, so a device clock change cannot move it; a stored segment start that is
     * ahead of the current reading means a reboot, and only then does the wall-clock fallback
     * apply. The server still owns the reward clock, so neither path can mint a reward: a
     * clock moved forward ends the block early, and one moved back can only lengthen it past
     * the point where /api/focus/complete refuses it as unfinished.
     */
    fun remainingAfterRestore(
        snapshot: FocusSnapshot,
        nowElapsedMs: Long,
        nowWallMs: Long
    ): Long {
        val segment = snapshot.segmentStartElapsedMs
        val delta =
            when {
                segment == null -> 0L
                nowElapsedMs >= segment -> nowElapsedMs - segment
                else -> (nowWallMs - snapshot.savedAtWallMs).coerceAtLeast(0L)
            }
        val elapsed = snapshot.accumulatedMs.coerceAtLeast(0L) + delta
        return (snapshot.totalPhaseMs - elapsed).coerceAtLeast(0L)
    }

    fun isStale(
        snapshot: FocusSnapshot,
        nowWallMs: Long
    ): Boolean = nowWallMs - snapshot.savedAtWallMs > STALE_AFTER_MS
}

internal interface FocusSnapshotStore {
    fun load(): String?

    fun save(value: String)

    fun clear()
}

internal class PrefsFocusSnapshotStore(
    context: Context
) : FocusSnapshotStore {
    private val sealed = SealedPrefs(context, "dq_focus_v1", "diploma_quest_focus_v1")

    override fun load(): String? = sealed.load()

    override fun save(value: String) = sealed.save(value)

    override fun clear() = sealed.clear()
}
