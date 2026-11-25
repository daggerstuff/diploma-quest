package com.diplomaquest.nativeapp

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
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

        private fun render(context: Context): RemoteViews {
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
         * One inexact wake per day, right after the zone's midnight, plus one at the target itself.
         *
         * `setAndAllowWhileIdle` is a request, not a promise: the alarm can land minutes late, and
         * doze defers or drops it entirely. The wake is therefore only a hint to redraw - [render]
         * recomputes the day from `Instant.now()`, so a late wake shows the right number and a missed
         * one is repaired by the next refresh or by opening the app, which schedules again through
         * [refreshAndSchedule].
         */
        private fun scheduleNextWake(context: Context) {
            val snapshot = CountdownStore.snapshot(context)
            val next = CountdownSchedule.nextWake(snapshot.zone, snapshot.target, Instant.now())
            context
                .getSystemService(AlarmManager::class.java)
                ?.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.toEpochMilli(), tickIntent(context))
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
 */
object CountdownStore {
    private const val PREFS = "dq_countdown"
    private val DEFAULT_ZONE = ZoneId.of("America/New_York")
    private val DEFAULT_TARGET = Instant.parse("2027-05-15T13:00:00Z")

    fun snapshot(context: Context): CountdownSnapshot {
        val prefs = context.getSharedPreferences(PREFS, 0)
        val zone = prefs.getString("zone", null)?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: DEFAULT_ZONE
        val target = prefs.getString("target", null)?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: DEFAULT_TARGET
        return CountdownSnapshot(
            title = prefs.getString("title", null)?.takeIf { it.isNotBlank() } ?: "GRADUATION DAY",
            target = target,
            zone = zone,
            dateLabel = prefs.getString("date_label", null)?.takeIf { it.isNotBlank() } ?: "MAY 15, 2027 · 9:00 AM EDT"
        )
    }

    fun save(
        context: Context,
        payload: JSONObject
    ) {
        val target = runCatching { Instant.parse(payload.getString("target")) }.getOrNull() ?: return
        val zone = runCatching { ZoneId.of(payload.getString("timeZone")) }.getOrDefault(DEFAULT_ZONE)
        context
            .getSharedPreferences(PREFS, 0)
            .edit()
            .putString("title", payload.optString("title").takeIf { it.isNotBlank() })
            .putString("target", target.toString())
            .putString("zone", zone.id)
            .putString("date_label", payload.optString("dateLabel").takeIf { it.isNotBlank() })
            .apply()
    }
}

class CountdownSyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result =
        withContext(Dispatchers.IO) {
            val origin =
                applicationContext
                    .getSharedPreferences("dq_config", 0)
                    .getString("server", null)
                    ?.trimEnd('/')
                    ?: QuestApi.DEFAULT_SERVER.trimEnd('/')
            try {
                val connection = URL("$origin/api/countdown").openConnection() as HttpURLConnection
                try {
                    connection.connectTimeout = 15000
                    connection.readTimeout = 15000
                    connection.requestMethod = "GET"
                    connection.setRequestProperty("Accept", "application/json")
                    if (connection.responseCode !in 200..299) return@withContext Result.retry()
                    val body = connection.inputStream.bufferedReader().use { it.readText() }
                    CountdownStore.save(applicationContext, JSONObject(body))
                    QuestCountdownWidget.refreshAndSchedule(applicationContext)
                    Result.success()
                } finally {
                    connection.disconnect()
                }
            } catch (e: IOException) {
                Result.retry()
            } catch (e: JSONException) {
                Result.success()
            }
        }

    companion object {
        fun enqueue(context: Context) {
            val request =
                OneTimeWorkRequestBuilder<CountdownSyncWorker>()
                    .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                    .build()
            WorkManager.getInstance(context).enqueueUniqueWork("dq-countdown-sync", ExistingWorkPolicy.REPLACE, request)
        }
    }
}
