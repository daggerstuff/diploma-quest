package com.diplomaquest.nativeapp

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.Build
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.Locale

/**
 * Home screen countdown. The wallpaper PNG the old lock page handed out could only ever show the
 * number for the second it was exported; this widget re-renders itself at local midnight and
 * re-syncs the server's target, so the day count stays correct without any user action.
 */
class QuestCountdownWidget : AppWidgetProvider() {
    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        refreshAndSchedule(context)
        CountdownSyncWorker.enqueue(context)
    }

    override fun onReceive(
        context: Context,
        intent: Intent
    ) {
        super.onReceive(context, intent)
        if (intent.action == ACTION_TICK) {
            refreshAndSchedule(context)
            CountdownSyncWorker.enqueue(context)
        }
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelWake(context)
    }

    companion object {
        private const val ACTION_TICK = "com.diplomaquest.nativeapp.COUNTDOWN_TICK"

        fun refreshAndSchedule(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, QuestCountdownWidget::class.java))
            if (ids.isEmpty()) {
                cancelWake(context)
                return
            }
            ids.forEach { id -> manager.updateAppWidget(id, render(context)) }
            scheduleNextWake(context)
        }

        /** Visible to the instrumented test, which draws the widget at the size the provider declares. */
        internal fun render(context: Context): RemoteViews {
            val snapshot = CountdownStore.snapshot(context)
            val now = Instant.now()
            val reached = !now.isBefore(snapshot.target)
            val views = RemoteViews(context.packageName, R.layout.widget_countdown)
            views.setTextViewText(R.id.widget_title, snapshot.title.uppercase(Locale.US))
            views.setTextViewText(R.id.widget_days, if (reached) "000" else snapshot.daysLeft(now).toString().padStart(3, '0'))
            views.setTextViewText(R.id.widget_label, if (reached) "THE DAY IS HERE" else "DAYS TO GO")
            views.setTextViewText(R.id.widget_date, snapshot.dateLabel.uppercase(Locale.US))
            views.setOnClickPendingIntent(R.id.widget_root, launchIntent(context))
            return views
        }

        private fun launchIntent(context: Context): PendingIntent {
            val intent =
                Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            return PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        }

        /**
         * One wake per day, right after the zone's midnight, plus an exact one at the target.
         *
         * The target wake is the instant the number flips, so it is armed with
         * `setExactAndAllowWhileIdle` wherever the platform permits it: `canScheduleExactAlarms()` is
         * false when the user revoked the alarm permission (API 31+), and the call itself can still
         * throw if it went away in between, so both cases fall back to the inexact arm below.
         *
         * Either way a wake is a request, not a promise: `setAndAllowWhileIdle` can land minutes
         * late and doze defers or drops it entirely. The wake is therefore only a hint to redraw -
         * [render] recomputes the day from `Instant.now()`, so a late wake shows the right number,
         * and a missed one is repaired by the next refresh or by opening the app, which schedules
         * again through [refreshAndSchedule].
         */
        private fun scheduleNextWake(context: Context) {
            val snapshot = CountdownStore.snapshot(context)
            val next = CountdownSchedule.nextWake(snapshot.zone, snapshot.target, Instant.now())
            val alarmManager = context.getSystemService(AlarmManager::class.java) ?: return
            val pending = tickIntent(context)
            if (next == snapshot.target &&
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                alarmManager.canScheduleExactAlarms()
            ) {
                try {
                    alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toEpochMilli(), pending)
                    return
                } catch (e: SecurityException) {
                    // Revoked between the check and the call; the inexact arm below still fires.
                }
            }
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toEpochMilli(), pending)
        }

        private fun cancelWake(context: Context) {
            context.getSystemService(AlarmManager::class.java)?.cancel(tickIntent(context))
        }

        private fun tickIntent(context: Context): PendingIntent {
            val intent = Intent(context, QuestCountdownWidget::class.java).setAction(ACTION_TICK)
            return PendingIntent.getBroadcast(
                context,
                0,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
        }
    }
}

internal object CountdownSchedule {
    fun nextMidnight(
        zone: ZoneId,
        now: Instant
    ): Instant =
        now
            .atZone(zone)
            .toLocalDate()
            .plusDays(1)
            .atStartOfDay(zone)
            .toInstant()

    fun nextWake(
        zone: ZoneId,
        target: Instant,
        now: Instant
    ): Instant {
        val midnight = nextMidnight(zone, now)
        return if (target.isAfter(now) && target.isBefore(midnight)) target else midnight
    }
}

data class CountdownSnapshot(
    val title: String,
    val target: Instant,
    val zone: ZoneId,
    val dateLabel: String
) {
    fun daysLeft(now: Instant): Long = ChronoUnit.DAYS.between(now.atZone(zone).toLocalDate(), target.atZone(zone).toLocalDate()).coerceAtLeast(0)
}

/**
 * The server owns the target date. The widget mirrors the last payload it saw and falls back to
 * the compiled defaults so a cold, offline install still counts down instead of showing dashes.
 *
 * A snapshot belongs to the origin that served it, keyed by [canonicalOrigin]. One flat key used to
 * be replayed whenever the next fetch failed, so pointing the app at another server kept showing the
 * countdown it was supposed to leave behind; a read now returns the active origin's payload or the
 * compiled defaults, never another origin's.
 */
object CountdownStore {
    private const val PREFS = "dq_countdown"
    private const val FIELD_SEPARATOR = "|"
    private const val DEFAULT_TITLE = "GRADUATION DAY"
    private const val DEFAULT_DATE_LABEL = "MAY 15, 2027 · 9:00 AM EDT"
    private val LEGACY_FIELDS = listOf("title", "target", "zone", "date_label")
    private val DEFAULT_ZONE = ZoneId.of("America/New_York")
    private val DEFAULT_TARGET = Instant.parse("2027-05-15T13:00:00Z")

    /**
     * The identity of an origin, for anything filed under one: scheme and host lowercased, a default
     * port and any path dropped, so `https://Quest.Pixelthis.App/` and `https://quest.pixelthis.app`
     * name the same server. Text that does not parse keeps its trimmed value, so a key is never bare.
     */
    fun canonicalOrigin(raw: String): String {
        val trimmed = raw.trim()
        val uri = runCatching { URI(trimmed) }.getOrNull() ?: return trimmed
        val scheme = uri.scheme?.lowercase(Locale.US)?.takeIf { it.isNotEmpty() } ?: return trimmed
        val host = uri.host?.lowercase(Locale.US)?.takeIf { it.isNotEmpty() } ?: return trimmed
        val defaultPort = (scheme == "https" && uri.port == 443) || (scheme == "http" && uri.port == 80)
        return if (uri.port == -1 || defaultPort) "$scheme://$host" else "$scheme://$host:${uri.port}"
    }

    /** The origin the app is configured to talk to, which is the only snapshot the widget draws. */
    fun activeOrigin(context: Context): String =
        canonicalOrigin(
            context
                .getSharedPreferences("dq_config", 0)
                .getString("server", null)
                ?: QuestApi.DEFAULT_SERVER
        )

    fun snapshot(context: Context): CountdownSnapshot = snapshot(context, activeOrigin(context))

    fun snapshot(
        context: Context,
        origin: String
    ): CountdownSnapshot {
        val prefs = context.getSharedPreferences(PREFS, 0)
        val key = canonicalOrigin(origin)
        adoptLegacySnapshot(prefs, key)
        val zone =
            prefs
                .getString(field(key, "zone"), null)
                ?.let { runCatching { ZoneId.of(it) }.getOrNull() }
                ?: DEFAULT_ZONE
        val target =
            prefs
                .getString(field(key, "target"), null)
                ?.let { runCatching { Instant.parse(it) }.getOrNull() }
                ?: DEFAULT_TARGET
        return CountdownSnapshot(
            title = prefs.getString(field(key, "title"), null)?.takeIf { it.isNotBlank() } ?: DEFAULT_TITLE,
            target = target,
            zone = zone,
            dateLabel =
                prefs.getString(field(key, "date_label"), null)?.takeIf { it.isNotBlank() }
                    ?: DEFAULT_DATE_LABEL
        )
    }

    fun save(
        context: Context,
        origin: String,
        payload: JSONObject
    ) {
        val target = runCatching { Instant.parse(payload.getString("target")) }.getOrNull() ?: return
        val zone = runCatching { ZoneId.of(payload.getString("timeZone")) }.getOrDefault(DEFAULT_ZONE)
        val key = canonicalOrigin(origin)
        context
            .getSharedPreferences(PREFS, 0)
            .edit()
            .putString(field(key, "title"), payload.optString("title").takeIf { it.isNotBlank() })
            .putString(field(key, "target"), target.toString())
            .putString(field(key, "zone"), zone.id)
            .putString(field(key, "date_label"), payload.optString("dateLabel").takeIf { it.isNotBlank() })
            .apply()
    }

    private fun field(
        key: String,
        name: String
    ) = key + FIELD_SEPARATOR + name

    /**
     * A build before per-origin snapshots wrote one unprefixed snapshot. It is filed under the origin
     * that reads it and its flat keys are dropped, so it cannot resurface after a server switch.
     */
    private fun adoptLegacySnapshot(
        prefs: SharedPreferences,
        key: String
    ) {
        if (prefs.contains(field(key, "target")) || !prefs.contains("target")) return
        val editor = prefs.edit()
        LEGACY_FIELDS.forEach { name ->
            prefs.getString(name, null)?.let { editor.putString(field(key, name), it) }
        }
        LEGACY_FIELDS.forEach { name -> editor.remove(name) }
        editor.apply()
    }

    /**
     * The dashboard's own read. The card needs the server's target whether or not a widget is
     * installed, so it cannot lean on [CountdownSyncWorker], which only runs for a widget. A
     * failed read keeps whatever is already stored.
     */
    suspend fun refresh(context: Context): CountdownSnapshot {
        val origin = activeOrigin(context)
        val body = readPayload(origin) ?: return snapshot(context, origin)
        runCatching { save(context, origin, JSONObject(body)) }
        return snapshot(context, origin)
    }

    /** GET /api/countdown: the body on 2xx, null on any other answer or no connection. */
    private suspend fun readPayload(origin: String): String? =
        withContext(Dispatchers.IO) {
            try {
                val connection = URL("$origin/api/countdown").openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = 15000
                    connection.readTimeout = 15000
                    connection.requestMethod = "GET"
                    connection.setRequestProperty("Accept", "application/json")
                    if (connection.responseCode !in 200..299) return@withContext null
                    connection.inputStream.bufferedReader().use { it.readText() }
                } finally {
                    connection.disconnect()
                }
            } catch (e: IOException) {
                null
            }
        }

    /** Snapshot writes are the one signal both the widget worker and the card follow. */
    fun addListener(
        context: Context,
        listener: SharedPreferences.OnSharedPreferenceChangeListener
    ) {
        context.getSharedPreferences(PREFS, 0).registerOnSharedPreferenceChangeListener(listener)
    }

    fun removeListener(
        context: Context,
        listener: SharedPreferences.OnSharedPreferenceChangeListener
    ) {
        context.getSharedPreferences(PREFS, 0).unregisterOnSharedPreferenceChangeListener(listener)
    }
}

class CountdownSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            val origin = CountdownStore.activeOrigin(applicationContext)
            try {
                val connection = URL("$origin/api/countdown").openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = 15000
                    connection.readTimeout = 15000
                    connection.requestMethod = "GET"
                    connection.setRequestProperty("Accept", "application/json")
                    val code = connection.responseCode
                    if (code !in 200..299) return@withContext failed(code)
                    val body = connection.inputStream.bufferedReader().use { it.readText() }
                    CountdownStore.save(applicationContext, origin, JSONObject(body))
                    QuestCountdownWidget.refreshAndSchedule(applicationContext)
                    Result.success()
                } finally {
                    connection.disconnect()
                }
            } catch (e: IOException) {
                retry()
            } catch (e: JSONException) {
                Result.success()
            }
        }

    /**
     * A server that does not serve the endpoint answers 404 on every attempt, and no 4xx becomes a
     * success by waiting, so only a transient answer earns another try.
     */
    private fun failed(code: Int): Result = if (code == 408 || code == 429 || code in 500..599) retry() else Result.failure()

    /** Retries are capped: an unreachable server must not wake the device indefinitely. */
    private fun retry(): Result = if (runAttemptCount < MAX_ATTEMPTS) Result.retry() else Result.failure()

    companion object {
        private const val MAX_ATTEMPTS = 5

        fun hasWidgets(context: Context): Boolean =
            AppWidgetManager
                .getInstance(context)
                .getAppWidgetIds(ComponentName(context, QuestCountdownWidget::class.java))
                .isNotEmpty()

        fun enqueue(context: Context) {
            // A launcher with no widget has nothing to refresh: scheduling anyway spent a wake per
            // cold start, and on a server without the endpoint that turned into a 404 retry loop.
            if (!hasWidgets(context)) return
            val request =
                OneTimeWorkRequestBuilder<CountdownSyncWorker>()
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
            WorkManager.getInstance(context).enqueueUniqueWork("dq-countdown-sync", ExistingWorkPolicy.REPLACE, request)
        }
    }
}
