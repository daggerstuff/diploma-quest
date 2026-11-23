package com.diplomaquest.nativeapp

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

data class AppRelease(
    val versionCode: Int,
    val versionName: String,
    val downloadUrl: String
)

object AppUpdates {
    fun enabled(context: Context): Boolean = context.getSharedPreferences("dq_updates", 0).getBoolean("enabled", true)

    fun schedule(context: Context) {
        if (!enabled(context)) return
        val work =
            PeriodicWorkRequestBuilder<AppUpdateWorker>(1, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("dq-app-updates", ExistingPeriodicWorkPolicy.KEEP, work)
    }

    suspend fun latest(context: Context): AppRelease? =
        withContext(Dispatchers.IO) {
            val origin =
                context
                    .getSharedPreferences("dq_config", 0)
                    .getString("server", null)
                    ?.trimEnd('/') ?: QuestApi.DEFAULT_SERVER.trimEnd('/')
            val url = URL(origin)
            require(url.protocol == "https" && url.host.isNotEmpty() && url.path.isEmpty() && url.userInfo == null && url.query == null && url.ref == null)
            val connection = URL("$origin/api/app-release").openConnection() as HttpURLConnection
            try {
                connection.connectTimeout = 10_000
                connection.readTimeout = 10_000
                connection.instanceFollowRedirects = false
                connection.setRequestProperty("Accept", "application/json")
                if (connection.responseCode != 200) throw IOException("Update check unavailable")
                val bytes =
                    connection.inputStream.use { input ->
                        val output = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(4096)
                        while (true) {
                            val count = input.read(buffer)
                            if (count == -1) break
                            output.write(buffer, 0, count)
                            if (output.size() > 16_384) throw IOException("Update response too large")
                        }
                        output.toByteArray()
                    }
                val data = JSONObject(bytes.toString(Charsets.UTF_8))
                if (!data.optBoolean("available")) return@withContext null
                val code = data.getInt("versionCode")
                val name = data.getString("versionName")
                val path = data.getString("downloadPath")
                require(
                    code > 0 && name.matches(Regex("[A-Za-z0-9_.+-]{1,40}")) &&
                        path.matches(Regex("/apk/diploma-quest-signed-[a-f0-9]{12}\\.apk"))
                )
                if (code > BuildConfig.VERSION_CODE) AppRelease(code, name, origin + path) else null
            } finally {
                connection.disconnect()
            }
        }
}

class AppUpdateWorker(
    context: Context,
    parameters: WorkerParameters
) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        if (!AppUpdates.enabled(applicationContext)) return Result.success()
        if (Build.VERSION.SDK_INT >= 33 && applicationContext.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return Result.success()
        val release =
            try {
                AppUpdates.latest(applicationContext)
            } catch (_: IOException) {
                return Result.retry()
            } catch (_: JSONException) {
                return Result.failure()
            } catch (_: IllegalArgumentException) {
                return Result.failure()
            }
        if (release == null) return Result.success()
        val prefs = applicationContext.getSharedPreferences("dq_updates", 0)
        if (prefs.getInt("last_notified_version", 0) >= release.versionCode) return Result.success()
        val manager = applicationContext.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return Result.success()
        manager.createNotificationChannel(NotificationChannel("app-updates", "App updates", NotificationManager.IMPORTANCE_DEFAULT))
        val intent = Intent(Intent.ACTION_VIEW, release.downloadUrl.toUri())
        val pending = PendingIntent.getActivity(applicationContext, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification =
            Notification
                .Builder(applicationContext, "app-updates")
                .setSmallIcon(android.R.drawable.stat_sys_download_done)
                .setContentTitle("A new adventure update is ready")
                .setContentText("Diploma Quest ${release.versionName} is ready to download and install.")
                .setContentIntent(pending)
                .setAutoCancel(true)
                .build()
        manager.notify(16011, notification)
        prefs.edit { putInt("last_notified_version", release.versionCode) }
        return Result.success()
    }
}
