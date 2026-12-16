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
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.webkit.CookieManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.max

class SnipeForegroundService : Service() {

    private data class WatchItem(val name: String, val maxBid: Int, val auto: Boolean)
    private data class MonitorConfig(
        val enabled: Boolean,
        val newListings: Boolean,
        val keywords: List<String>,
        val account: String,
        val watched: Map<String, WatchItem>
    )
    private data class AuctionItem(
        val id: String,
        val title: String,
        val price: Int,
        val leader: String,
        val endMs: Long
    )

    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val pollExecutor = Executors.newSingleThreadExecutor()
    @Volatile private var polling = false
    @Volatile private var loopsStarted = false
    @Volatile private var lastCheckMs = 0L
    @Volatile private var lastActiveCount = 0
    @Volatile private var lastError = ""
    @Volatile private var nearestWatched: AuctionItem? = null
    @Volatile private var jsStatusText = ""
    @Volatile private var jsActiveCount = 0
    @Volatile private var jsMinSec = 999999
    @Volatile private var consecutiveFailures = 0

    private val tickRunnable = object : Runnable {
        override fun run() {
            updateOngoingNotification()
            val nearest = nearestWatched
            val remSec = if (nearest != null && nearest.endMs > 0L) {
                max(0L, (nearest.endMs - System.currentTimeMillis()) / 1000L)
            } else {
                999999L
            }
            mainHandler.postDelayed(this, if (remSec <= 120L) 1000L else 15_000L)
        }
    }

    private val pollRunnable = Runnable { pollNow() }

    override fun onCreate() {
        super.onCreate()
        ensureChannels(this)
        acquireWakeLock()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_UPDATE
        if (action == ACTION_STOP) {
            stopMonitor()
            return START_NOT_STICKY
        }

        jsStatusText = intent?.getStringExtra(EXTRA_STATUS) ?: jsStatusText
        jsActiveCount = intent?.getIntExtra(EXTRA_ACTIVE_COUNT, jsActiveCount) ?: jsActiveCount
        jsMinSec = intent?.getIntExtra(EXTRA_MIN_SEC, jsMinSec) ?: jsMinSec

        acquireWakeLock()
        try {
            val notif = buildOngoingNotification()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID_ONGOING, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
            } else {
                startForeground(NOTIF_ID_ONGOING, notif)
            }
            isRunning = true
        } catch (_: Exception) {
        }

        if (!loopsStarted) {
            loopsStarted = true
            mainHandler.post(tickRunnable)
            mainHandler.post(pollRunnable)
        } else {
            mainHandler.removeCallbacks(pollRunnable)
            mainHandler.post(pollRunnable)
        }
        scheduleBackgroundCheck(this)
        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        loopsStarted = false
        mainHandler.removeCallbacksAndMessages(null)
        try { pollExecutor.shutdownNow() } catch (_: Exception) {}
        releaseLocks()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onTaskRemoved(rootIntent: Intent?) {
        // 使用者從最近任務滑掉 App 時，保留監控並安排 watchdog 喚醒。
        scheduleBackgroundCheck(this)
        if (isMonitorEnabled(this)) {
            try {
                startForegroundService(Intent(this, SnipeForegroundService::class.java).apply {
                    action = ACTION_UPDATE
                })
            } catch (_: Exception) {}
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        // Android 15 dataSync 前景服務逾時時優雅停止，避免系統強制閃退。
        scheduleBackgroundCheck(this)
        stopMonitor()
    }

    private fun stopMonitor() {
        isRunning = false
        loopsStarted = false
        mainHandler.removeCallbacksAndMessages(null)
        releaseLocks()
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        } catch (_: Exception) {}
        stopSelf()
    }

    private fun loadConfig(): MonitorConfig {
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_WATCHLIST_JSON, null)
        if (raw.isNullOrBlank()) {
            return MonitorConfig(true, true, emptyList(), "", emptyMap())
        }
        return try {
            val root = JSONObject(raw)
            val watched = linkedMapOf<String, WatchItem>()
            val arr = root.optJSONArray("items")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "").trim()
                    if (id.isNotEmpty()) {
                        watched[id] = WatchItem(
                            name = obj.optString("nm", "競標 #$id"),
                            maxBid = obj.optInt("m", 0),
                            auto = obj.optBoolean("auto", true)
                        )
                    }
                }
            }
            val keywordText = root.optString("keywords", "")
            MonitorConfig(
                enabled = root.optBoolean("enabled", true),
                newListings = root.optBoolean("newListings", true),
                keywords = keywordText.split(Regex("[,，\\s]+")).map { it.trim().lowercase() }.filter { it.isNotEmpty() },
                account = root.optString("u", "").trim(),
                watched = watched
            )
        } catch (_: Exception) {
            MonitorConfig(true, true, emptyList(), "", emptyMap())
        }
    }

    private fun pollNow() {
        if (polling) return
        val config = loadConfig()
        if (!config.enabled && jsActiveCount <= 0) {
            stopMonitor()
            return
        }
        polling = true
        pollExecutor.execute {
            var nextDelayMs = 5 * 60 * 60 * 1000L
            try {
                val items = fetchActiveAuctions()
                lastCheckMs = System.currentTimeMillis()
                lastActiveCount = items.size
                saveMonitorStatus(lastCheckMs, items.size, "")
                lastError = ""
                consecutiveFailures = 0
                processItems(config, items)
                val nearest = nearestWatched
                val remSec = if (nearest != null && nearest.endMs > 0L) {
                    max(0L, (nearest.endMs - System.currentTimeMillis()) / 1000L)
                } else {
                    999999L
                }
                nextDelayMs = when {
                    remSec <= 120L -> 5_000L
                    remSec <= 600L -> 10_000L
                    config.watched.isNotEmpty() -> 15_000L
                    else -> 5 * 60 * 60 * 1000L
                }
                updateWifiLock(remSec <= 600L || jsActiveCount > 0)
            } catch (e: Exception) {
                lastCheckMs = System.currentTimeMillis()
                lastError = e.message ?: "連線失敗"
                saveMonitorStatus(lastCheckMs, lastActiveCount, lastError)
                consecutiveFailures += 1
                nextDelayMs = when {
                    lastError.contains("401") || lastError.contains("403") -> 120_000L
                    consecutiveFailures >= 4 -> 120_000L
                    consecutiveFailures == 3 -> 60_000L
                    consecutiveFailures == 2 -> 30_000L
                    else -> 20_000L
                }
            } finally {
                polling = false
                if (config.watched.isEmpty() && jsActiveCount <= 0) {
                    // 無關注競標：檢查完就移除常駐通知，5 小時後再喚醒；有新品才發通知。
                    scheduleBackgroundCheck(this@SnipeForegroundService)
                    mainHandler.post { stopMonitor() }
                } else {
                    mainHandler.post { updateOngoingNotification() }
                    mainHandler.removeCallbacks(pollRunnable)
                    mainHandler.postDelayed(pollRunnable, nextDelayMs)
                }
            }
        }
    }

    private fun fetchActiveAuctions(): List<AuctionItem> {
        val input = URLEncoder.encode(
            "{\"0\":{\"json\":null,\"meta\":{\"values\":[\"undefined\"]}}}",
            "UTF-8"
        )
        val endpoint = "https://cards.vizlati.com/api/trpc/auction.getActive?batch=1&input=$input"
        val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 8000
            setRequestProperty("Accept", "application/json")
            setRequestProperty(
                "User-Agent",
                "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36"
            )
            try {
                val cookie = CookieManager.getInstance().getCookie("https://cards.vizlati.com")
                if (!cookie.isNullOrBlank()) setRequestProperty("Cookie", cookie)
            } catch (_: Exception) {}
        }
        val body = try {
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } else {
                throw IllegalStateException("HTTP ${conn.responseCode}")
            }
        } finally {
            conn.disconnect()
        }
        val arr = extractActiveArray(body) ?: throw IllegalStateException("API 格式無法解析")
        val result = mutableListOf<AuctionItem>()
        for (i in 0 until arr.length()) {
            val nd = arr.optJSONObject(i) ?: continue
            val id = nd.opt("id")?.toString()?.trim().orEmpty()
            if (id.isEmpty()) continue
            val nestedBidder = nd.optJSONObject("highestBidder")
            val leader = listOf(
                nd.optString("highestBidderUsername", ""),
                nd.optString("highestBidderName", ""),
                nd.optString("winnerName", ""),
                nestedBidder?.optString("username", "") ?: "",
                nestedBidder?.optString("name", "") ?: ""
            ).firstOrNull { it.isNotBlank() }?.trim().orEmpty()
            val priceRaw = when {
                nd.has("currentPrice") -> nd.optDouble("currentPrice", 0.0)
                nd.has("current_price") -> nd.optDouble("current_price", 0.0)
                nd.has("price") -> nd.optDouble("price", 0.0)
                else -> nd.optDouble("startPrice", 0.0)
            }
            val endRaw = when {
                nd.has("endTime") -> nd.opt("endTime")
                nd.has("end_time") -> nd.opt("end_time")
                nd.has("endsAt") -> nd.opt("endsAt")
                else -> nd.opt("endAt")
            }
            result.add(
                AuctionItem(
                    id = id,
                    title = nd.optString("title", nd.optString("name", "競標 #$id")).ifBlank { "競標 #$id" },
                    price = kotlin.math.ceil(priceRaw).toInt(),
                    leader = leader,
                    endMs = parseEpochMs(endRaw)
                )
            )
        }
        return result
    }

    private fun processItems(config: MonitorConfig, items: List<AuctionItem>) {
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val currentIds = items.map { it.id }.toSet()
        val knownIds = loadKnownIds(prefs.getString(KEY_KNOWN_IDS, null))
        val baselineDone = prefs.getBoolean(KEY_BASELINE_DONE, false)

        if (baselineDone && config.enabled && config.newListings) {
            val newItems = items.filter { item ->
                item.id !in knownIds &&
                    (config.keywords.isEmpty() || config.keywords.any { keyword ->
                        item.title.lowercase().contains(keyword) || item.id.contains(keyword)
                    })
            }
            newItems.take(5).forEach { item ->
                sendAlertNotification(
                    this,
                    "🆕 新商品上架開標",
                    "${item.title} · 目前 NT$ ${item.price} · ${formatRemaining(item.endMs, now)}",
                    true,
                    item.id
                )
            }
            if (newItems.size > 5) {
                sendAlertNotification(
                    this,
                    "🆕 另有 ${newItems.size - 5} 件新商品上架",
                    "點開 App 查看最新競標清單",
                    true,
                    null
                )
            }
        }

        val mergedKnown = (knownIds + currentIds).toList().takeLast(800)
        prefs.edit()
            .putString(KEY_KNOWN_IDS, JSONArray(mergedKnown).toString())
            .putBoolean(KEY_BASELINE_DONE, true)
            .apply()

        val byId = items.associateBy { it.id }
        nearestWatched = config.watched.keys
            .mapNotNull { byId[it] }
            .filter { it.endMs <= 0L || it.endMs > now - 5_000L }
            .minByOrNull { if (it.endMs > 0L) it.endMs else Long.MAX_VALUE }

        processWatchedAlerts(config, byId, now)
    }

    private fun processWatchedAlerts(
        config: MonitorConfig,
        byId: Map<String, AuctionItem>,
        now: Long
    ) {
        if (config.watched.isEmpty()) return
        val prefs = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val notified = prefs.getStringSet(KEY_NOTIFIED_TAGS, emptySet())?.toMutableSet() ?: mutableSetOf()
        val lastState = try {
            JSONObject(prefs.getString(KEY_LAST_WATCH_STATE, "{}") ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }
        var changed = false

        config.watched.forEach { (id, watch) ->
            val item = byId[id]
            val prev = lastState.optJSONObject(id)
            val prevLeader = prev?.optString("leader", "") ?: ""
            val prevEndMs = prev?.optLong("endMs", 0L) ?: 0L

            if (item == null) {
                if (prevEndMs in 1 until now - 10_000L) {
                    val tag = "ENDED_${id}_$prevEndMs"
                    if (notified.add(tag)) {
                        changed = true
                        sendAlertNotification(
                            this,
                            "🏁 關注商品已結標",
                            "${watch.name} 已不在進行中清單，點開確認結果",
                            true,
                            id
                        )
                    }
                }
                return@forEach
            }

            val remSec = if (item.endMs > 0L) max(0L, (item.endMs - now) / 1000L) else 999999L
            val threshold = listOf(10L, 30L, 60L, 120L, 300L).firstOrNull { remSec <= it }
            if (threshold != null) {
                val tag = "SOON_${id}_${item.endMs}_${threshold}"
                if (notified.add(tag)) {
                    changed = true
                    sendAlertNotification(
                        this,
                        "🔥 關注商品即將結標 (${remSec}s)",
                        "${item.title} · 目前 NT$ ${item.price} · 領先 ${item.leader.ifBlank { "尚無" }}",
                        true,
                        id
                    )
                }
            }

            val account = config.account
            if (account.isNotBlank()) {
                val wasLeading = prevLeader.contains(account, ignoreCase = true)
                val isLeading = item.leader.contains(account, ignoreCase = true)
                if (wasLeading && !isLeading && item.leader.isNotBlank()) {
                    val tag = "OUTBID_${id}_${item.price}_${item.leader}"
                    if (notified.add(tag)) {
                        changed = true
                        sendAlertNotification(
                            this,
                            "⚠️ 你已被超越",
                            "${item.title} 升至 NT$ ${item.price} · 目前領先 ${item.leader}",
                            true,
                            id
                        )
                    }
                } else if (!wasLeading && isLeading && prev != null) {
                    val tag = "LEADING_${id}_${item.price}"
                    if (notified.add(tag)) {
                        changed = true
                        sendAlertNotification(
                            this,
                            "👑 你目前領先",
                            "${item.title} · NT$ ${item.price} · ${formatRemaining(item.endMs, now)}",
                            false,
                            id
                        )
                    }
                }
            }

            lastState.put(
                id,
                JSONObject()
                    .put("leader", item.leader)
                    .put("price", item.price)
                    .put("endMs", item.endMs)
                    .put("title", item.title)
            )
        }

        val editor = prefs.edit().putString(KEY_LAST_WATCH_STATE, lastState.toString())
        if (changed) {
            val trimmed = notified.toList().takeLast(160).toMutableSet()
            editor.putStringSet(KEY_NOTIFIED_TAGS, trimmed)
        }
        editor.apply()
    }

    private fun saveMonitorStatus(checkMs: Long, activeCount: Int, error: String) {
        try {
            getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putLong(KEY_LAST_CHECK_MS, checkMs)
                .putInt(KEY_LAST_ACTIVE_COUNT, activeCount)
                .putString(KEY_LAST_ERROR, error)
                .putBoolean(KEY_SERVICE_RUNNING, true)
                .apply()
        } catch (_: Exception) {}
    }

    private fun loadKnownIds(raw: String?): Set<String> {
        if (raw.isNullOrBlank()) return emptySet()
        return try {
            val arr = JSONArray(raw)
            buildSet {
                for (i in 0 until arr.length()) {
                    val id = arr.optString(i, "").trim()
                    if (id.isNotEmpty()) add(id)
                }
            }
        } catch (_: Exception) {
            emptySet()
        }
    }

    private fun updateOngoingNotification() {
        if (!isRunning) return
        try {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(NOTIF_ID_ONGOING, buildOngoingNotification())
        } catch (_: Exception) {}
    }

    private fun buildOngoingNotification(): Notification {
        val config = loadConfig()
        val now = System.currentTimeMillis()
        val nearest = nearestWatched
        val remSec = if (nearest != null && nearest.endMs > 0L) {
            max(0L, (nearest.endMs - now) / 1000L)
        } else {
            jsMinSec.toLong()
        }
        val lastCheck = if (lastCheckMs > 0L) {
            SimpleDateFormat("HH:mm:ss", Locale.TAIWAN).format(Date(lastCheckMs))
        } else {
            "尚未檢查"
        }

        val title: String
        val body: String
        when {
            nearest != null && remSec <= 60L -> {
                title = "🔥 關注競標最後倒數 ${remSec}s"
                body = "${nearest.title} · NT$ ${nearest.price} · 領先 ${nearest.leader.ifBlank { "尚無" }}"
            }
            nearest != null -> {
                title = "⚡ 關注競標監控中 · ${config.watched.size} 張"
                body = "${nearest.title} · ${formatRemaining(nearest.endMs, now)} · NT$ ${nearest.price} · 最近檢查 $lastCheck"
            }
            config.watched.isNotEmpty() -> {
                title = "⚡ 關注競標監控中 · ${config.watched.size} 張"
                body = if (lastError.isNotBlank()) {
                    "連線重試中：$lastError · 最近檢查 $lastCheck"
                } else {
                    "等待競標資料同步 · 進行中 $lastActiveCount 件 · 最近檢查 $lastCheck"
                }
            }
            config.enabled && config.newListings -> {
                title = "🆕 新商品上架監控中"
                body = if (lastError.isNotBlank()) {
                    "連線重試中：$lastError · 最近檢查 $lastCheck"
                } else {
                    "新品每 5 小時檢查 · 無新品不通知 · 進行中 $lastActiveCount 件"
                }
            }
            jsStatusText.isNotBlank() -> {
                title = "⚡ Vizlati PRO 背景守護中"
                body = jsStatusText
            }
            else -> {
                title = "⚡ Vizlati PRO 背景守護中"
                body = "背景監控待命中 · 最近檢查 $lastCheck"
            }
        }

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            if (nearest != null) putExtra(EXTRA_AUCTION_ID, nearest.id)
        }
        val pi = PendingIntent.getActivity(
            this,
            6001,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = NotificationCompat.Builder(this, CHANNEL_ONGOING)
            .setSmallIcon(R.drawable.ic_stat_bolt)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(pi)
        if (nearest != null && nearest.endMs > now) {
            builder.setWhen(nearest.endMs)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
        }
        return builder.build()
    }

    private fun formatRemaining(endMs: Long, now: Long): String {
        if (endMs <= 0L) return "結標時間待同步"
        val sec = max(0L, (endMs - now) / 1000L)
        return when {
            sec <= 0L -> "已結標"
            sec < 60L -> "剩 ${sec} 秒"
            sec < 3600L -> "剩 ${sec / 60} 分 ${sec % 60} 秒"
            else -> "剩 ${sec / 3600} 小時 ${(sec % 3600) / 60} 分"
        }
    }

    private fun acquireWakeLock() {
        try {
            if (wakeLock == null) {
                val pm = applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "VizlatiPro::MonitorCpuLock").apply {
                    setReferenceCounted(false)
                }
            }
            if (wakeLock?.isHeld == false) wakeLock?.acquire(4 * 60 * 60 * 1000L)
        } catch (_: Exception) {}
    }

    private fun updateWifiLock(needed: Boolean) {
        try {
            if (needed) {
                if (wifiLock == null) {
                    val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
                    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    } else {
                        @Suppress("DEPRECATION")
                        WifiManager.WIFI_MODE_FULL_HIGH_PERF
                    }
                    wifiLock = wm.createWifiLock(mode, "VizlatiPro::MonitorWifiLock").apply {
                        setReferenceCounted(false)
                    }
                }
                if (wifiLock?.isHeld == false) wifiLock?.acquire()
            } else if (wifiLock?.isHeld == true) {
                wifiLock?.release()
            }
        } catch (_: Exception) {}
    }

    private fun releaseLocks() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
    }

    companion object {
        const val CHANNEL_ONGOING = "vp_snipe_ongoing"
        const val CHANNEL_ALERT = "vp_snipe_alert_vibrate"
        const val EXTRA_AUCTION_ID = "auction_id"
        private const val PREFS = "vp_bg_prefs"
        private const val KEY_WATCHLIST_JSON = "watchlist_json"
        private const val KEY_KNOWN_IDS = "known_active_ids"
        private const val KEY_BASELINE_DONE = "new_listing_baseline_done"
        private const val KEY_NOTIFIED_TAGS = "notified_tags"
        private const val KEY_LAST_WATCH_STATE = "last_watch_state"
        private const val KEY_LAST_CHECK_MS = "last_check_ms"
        private const val KEY_LAST_ACTIVE_COUNT = "last_active_count"
        private const val KEY_LAST_ERROR = "last_error"
        private const val KEY_SERVICE_RUNNING = "service_running"
        private const val NOTIF_ID_ONGOING = 6001
        private const val ACTION_UPDATE = "com.vizlati.pro.UPDATE"
        private const val ACTION_STOP = "com.vizlati.pro.STOP"
        private const val EXTRA_STATUS = "status_text"
        private const val EXTRA_MIN_SEC = "min_sec"
        private const val EXTRA_ACTIVE_COUNT = "active_count"
        private val VIBRATE_PATTERN = longArrayOf(0L, 300L, 120L, 350L, 120L, 420L)

        @Volatile var isRunning: Boolean = false
        private var alertSeq: Int = 7000

        fun ensureChannels(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val ongoingCh = NotificationChannel(
                CHANNEL_ONGOING,
                "新品與競標背景監控",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "關閉 App 後持續顯示新品與關注競標監控狀態"
                setShowBadge(false)
            }
            val alertCh = NotificationChannel(
                CHANNEL_ALERT,
                "新品、結標與戰況震動通知",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "新商品上架、即將結標、被超越與得標通知"
                enableVibration(true)
                vibrationPattern = VIBRATE_PATTERN
            }
            nm.createNotificationChannel(ongoingCh)
            nm.createNotificationChannel(alertCh)
        }

        fun isMonitorEnabled(context: Context): Boolean {
            val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .getString(KEY_WATCHLIST_JSON, null)
            if (raw.isNullOrBlank()) return true
            return try {
                JSONObject(raw).optBoolean("enabled", true)
            } catch (_: Exception) {
                true
            }
        }

        fun saveWatchlistConfig(context: Context, jsonStr: String) {
            try {
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit()
                    .putString(KEY_WATCHLIST_JSON, jsonStr)
                    .apply()
                if (isMonitorEnabled(context)) {
                    startMonitor(context)
                } else {
                    stop(context)
                }
            } catch (_: Exception) {}
        }

        fun getMonitorStatusJson(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            return JSONObject()
                .put("running", isRunning || prefs.getBoolean(KEY_SERVICE_RUNNING, false))
                .put("lastCheckMs", prefs.getLong(KEY_LAST_CHECK_MS, 0L))
                .put("activeCount", prefs.getInt(KEY_LAST_ACTIVE_COUNT, 0))
                .put("error", prefs.getString(KEY_LAST_ERROR, "") ?: "")
                .toString()
        }

        fun startMonitorIfEnabled(context: Context) {
            if (isMonitorEnabled(context)) startMonitor(context)
        }

        fun startMonitor(context: Context) {
            ensureChannels(context)
            scheduleBackgroundCheck(context)
            val intent = Intent(context, SnipeForegroundService::class.java).apply {
                action = ACTION_UPDATE
            }
            try {
                context.startForegroundService(intent)
            } catch (_: Exception) {
                // Android 背景啟動限制下，由下一次開 App 或 watchdog alarm 再嘗試。
            }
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
                val triggerAt = System.currentTimeMillis() + 5 * 60 * 60 * 1000L
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {}
        }

        fun startOrUpdate(context: Context, activeCnt: Int, minSec: Int, statusText: String) {
            if (activeCnt <= 0 && !isMonitorEnabled(context)) {
                if (isRunning) stop(context)
                return
            }
            scheduleBackgroundCheck(context)
            val intent = Intent(context, SnipeForegroundService::class.java).apply {
                action = ACTION_UPDATE
                putExtra(EXTRA_ACTIVE_COUNT, activeCnt)
                putExtra(EXTRA_MIN_SEC, minSec)
                putExtra(EXTRA_STATUS, statusText)
            }
            try {
                context.startForegroundService(intent)
            } catch (_: Exception) {}
        }

        fun stop(context: Context) {
            val intent = Intent(context, SnipeForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            try {
                context.startService(intent)
            } catch (_: Exception) {
                try { context.stopService(Intent(context, SnipeForegroundService::class.java)) } catch (_: Exception) {}
            }
        }

        fun sendAlertNotification(
            context: Context,
            title: String,
            message: String,
            highPrio: Boolean,
            auctionId: String? = null
        ) {
            try {
                ensureChannels(context)
                val openIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    if (!auctionId.isNullOrBlank()) putExtra(EXTRA_AUCTION_ID, auctionId)
                }
                val requestCode = if (!auctionId.isNullOrBlank()) {
                    10_000 + (auctionId.hashCode() and 0x3fffffff)
                } else {
                    ++alertSeq
                }
                val pi = PendingIntent.getActivity(
                    context,
                    requestCode,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                val builder = NotificationCompat.Builder(
                    context,
                    if (highPrio) CHANNEL_ALERT else CHANNEL_ONGOING
                )
                    .setSmallIcon(R.drawable.ic_stat_bolt)
                    .setContentTitle(title.ifBlank { "⚡ Vizlati PRO 通知" })
                    .setContentText(message)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(message))
                    .setAutoCancel(true)
                    .setGroup("vp_alerts")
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
                nm.notify(requestCode, builder.build())
                if (highPrio) vibrateAlert(context)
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

        private fun extractActiveArray(rawJson: String): JSONArray? {
            return try {
                val topArr = JSONArray(rawJson)
                val first = topArr.optJSONObject(0) ?: return null
                val dataObj = first.optJSONObject("result")?.optJSONObject("data") ?: return null
                when (val jsonField = dataObj.opt("json")) {
                    is JSONArray -> jsonField
                    is JSONObject -> jsonField.optJSONArray("data")
                        ?: jsonField.optJSONArray("items")
                        ?: jsonField.optJSONArray("results")
                    else -> dataObj.optJSONArray("data")
                }
            } catch (_: Exception) {
                null
            }
        }

        private fun parseEpochMs(raw: Any?): Long {
            return when (raw) {
                is Number -> {
                    val v = raw.toLong()
                    if (v in 1..9_999_999_999L) v * 1000L else v
                }
                is String -> {
                    if (raw.isBlank()) return 0L
                    val num = raw.toLongOrNull()
                    if (num != null) {
                        if (num in 1..9_999_999_999L) num * 1000L else num
                    } else {
                        try {
                            java.time.Instant.parse(raw).toEpochMilli()
                        } catch (_: Exception) {
                            0L
                        }
                    }
                }
                else -> 0L
            }
        }
    }
}
