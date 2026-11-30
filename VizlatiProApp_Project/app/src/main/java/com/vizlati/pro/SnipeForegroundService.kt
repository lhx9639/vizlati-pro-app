package com.vizlati.pro

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class SnipeForegroundService : Service() {

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null

    override fun onCreate() {
        super.onCreate()
        ensureChannels(this)
        acquireLocks()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_UPDATE
        if (action == ACTION_STOP) {
            releaseLocks()
            try {
                ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
            } catch (_: Exception) {}
            stopSelf()
            isRunning = false
            return START_NOT_STICKY
        }

        val statusText = intent?.getStringExtra(EXTRA_STATUS) ?: "⚡ PRO 戰情室背景待命中"
        val minSec = intent?.getIntExtra(EXTRA_MIN_SEC, 999999) ?: 999999
        val title = if (minSec in 1..60) "🔥 搶標進入最後倒數 (${minSec}s)！" else "⚡ Vizlati PRO 背景防休眠守護中"

        acquireLocks()
        val notif = buildOngoingNotification(title, statusText)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID_ONGOING, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIF_ID_ONGOING, notif)
            }
            isRunning = true
        } catch (_: Exception) {}
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        releaseLocks()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun acquireLocks() {
        try {
            if (wakeLock == null) {
                val pm = applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "VizlatiPro::SnipeCpuLock").apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld == false) {
                wakeLock?.acquire(4 * 60 * 60 * 1000L)
            }
        } catch (_: Exception) {}

        try {
            if (wifiLock == null) {
                val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                } else {
                    @Suppress("DEPRECATION")
                    WifiManager.WIFI_MODE_FULL_HIGH_PERF
                }
                wifiLock = wm.createWifiLock(mode, "VizlatiPro::SnipeWifiLock").apply {
                    setReferenceCounted(false)
                }
            }
            if (wifiLock?.isHeld == false) {
                wifiLock?.acquire()
            }
        } catch (_: Exception) {}
    }

    private fun releaseLocks() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
        try {
            if (wifiLock?.isHeld == true) wifiLock?.release()
        } catch (_: Exception) {}
    }

    private fun buildOngoingNotification(title: String, body: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_stat_bolt)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build()
    }

    companion object {
        const val CHANNEL_ONGOING = "vp_snipe_ongoing"
        const val CHANNEL_ALERT = "vp_snipe_alert_vibrate"
        private const val NOTIF_ID_ONGOING = 6001
        private const val ACTION_UPDATE = "com.vizlati.pro.UPDATE"
        private const val ACTION_STOP = "com.vizlati.pro.STOP"
        private const val EXTRA_STATUS = "status_text"
        private const val EXTRA_MIN_SEC = "min_sec"
        private val VIBRATE_PATTERN = longArrayOf(0L, 300L, 120L, 350L, 120L, 420L)

        @Volatile
        var isRunning: Boolean = false
        private var alertSeq: Int = 7000

        fun ensureChannels(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ongoingCh = NotificationChannel(
                CHANNEL_ONGOING,
                "搶標背景常駐守護",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "維持背景壓秒計時與網路連線不休眠"
                setShowBadge(false)
            }
            val alertCh = NotificationChannel(
                CHANNEL_ALERT,
                "得標與重要戰況震動通知",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "即使在背景或未開啟畫面也能跳出通知並震動"
                enableVibration(true)
                vibrationPattern = VIBRATE_PATTERN
            }
            nm.createNotificationChannel(ongoingCh)
            nm.createNotificationChannel(alertCh)
        }

        fun saveWatchlistConfig(context: Context, jsonStr: String) {
            try {
                context.getSharedPreferences("vp_bg_prefs", Context.MODE_PRIVATE)
                    .edit()
                    .putString("watchlist_json", jsonStr)
                    .apply()
                scheduleBackgroundCheck(context)
            } catch (_: Exception) {}
        }

        
        fun scheduleDelayedTestAlert(context: Context, delaySec: Int, title: String, msg: String) {
            try {
                ensureChannels(context)
                val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val intent = Intent(context, SnipeBackgroundReceiver::class.java).apply {
                    action = SnipeBackgroundReceiver.ACTION_TEST_ALERT
                    putExtra(SnipeBackgroundReceiver.EXTRA_TEST_TITLE, title)
                    putExtra(SnipeBackgroundReceiver.EXTRA_TEST_MSG, msg)
                }
                val pi = PendingIntent.getBroadcast(
                    context,
                    9501,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val triggerAt = System.currentTimeMillis() + (delaySec.coerceIn(1, 300) * 1000L)
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {}
        }

        fun scheduleBackgroundCheck(context: Context) {
            try {
                val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val intent = Intent(context, SnipeBackgroundReceiver::class.java).apply {
                    action = SnipeBackgroundReceiver.ACTION_BG_CHECK
                }
                val pi = PendingIntent.getBroadcast(
                    context,
                    9001,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val triggerAt = System.currentTimeMillis() + 30_000L
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {}
        }

        fun startOrUpdate(context: Context, activeCnt: Int, minSec: Int, statusText: String) {
            if (activeCnt <= 0) {
                if (isRunning) stop(context)
                return
            }
            scheduleBackgroundCheck(context)
            val intent = Intent(context, SnipeForegroundService::class.java).apply {
                action = ACTION_UPDATE
                putExtra(EXTRA_MIN_SEC, minSec)
                putExtra(EXTRA_STATUS, statusText)
            }
            try {
                context.startForegroundService(intent)
            } catch (_: Exception) {}
        }

        fun stop(context: Context) {
            if (!isRunning) return
            val intent = Intent(context, SnipeForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                try { context.stopService(Intent(context, SnipeForegroundService::class.java)) } catch (_: Exception) {}
            }
        }

        fun sendAlertNotification(context: Context, title: String, message: String, highPrio: Boolean) {
            try {
                ensureChannels(context)
                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val pi = PendingIntent.getActivity(
                    context,
                    ++alertSeq,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val builder = NotificationCompat.Builder(context, if (highPrio) CHANNEL_ALERT else CHANNEL_ONGOING)
                    .setSmallIcon(R.drawable.ic_stat_bolt)
                    .setContentTitle(title.ifBlank { "⚡ Vizlati PRO 通知" })
                    .setContentText(message)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                    .setAutoCancel(true)
                    .setContentIntent(pi)

                if (highPrio) {
                    builder.setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setCategory(NotificationCompat.CATEGORY_ALARM)
                        .setVibrate(VIBRATE_PATTERN)
                        .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_VIBRATE)
                } else {
                    builder.setPriority(NotificationCompat.PRIORITY_DEFAULT)
                }

                val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                nm.notify(++alertSeq, builder.build())

                if (highPrio) {
                    vibrateAlert(context)
                }
            } catch (_: Exception) {}
        }

        private fun vibrateAlert(context: Context) {
            try {
                val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val vm = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                    vm?.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
                }
                if (vibrator != null && vibrator.hasVibrator()) {
                    vibrator.vibrate(VibrationEffect.createWaveform(VIBRATE_PATTERN, -1))
                }
            } catch (_: Exception) {}
        }
    }
}
