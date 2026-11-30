package com.vizlati.pro

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

class SnipeBackgroundReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED) {
            SnipeForegroundService.ensureChannels(context)
            SnipeForegroundService.scheduleBackgroundCheck(context)
            return
        }
        
        if (action == ACTION_TEST_ALERT) {
            val title = intent.getStringExtra(EXTRA_TEST_TITLE) ?: "⚡ 震動通知測試抵達！"
            val msg = intent.getStringExtra(EXTRA_TEST_MSG) ?: "後台通知與震動功能運作正常。"
            SnipeForegroundService.sendAlertNotification(context.applicationContext, title, msg, true)
            return
        }

        if (action != ACTION_BG_CHECK) return

        val appCtx = context.applicationContext
        val prefs = appCtx.getSharedPreferences("vp_bg_prefs", Context.MODE_PRIVATE)
        val rawJson = prefs.getString("watchlist_json", null) ?: return

        val watchedIds = mutableMapOf<String, String>()
        var accountName = ""
        try {
            val root = JSONObject(rawJson)
            accountName = root.optString("u", "").trim()
            val arr: JSONArray? = root.optJSONArray("items")
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val id = obj.optString("id", "").trim()
                    if (id.isNotEmpty()) {
                        watchedIds[id] = obj.optString("nm", "競標 #$id")
                    }
                }
            }
        } catch (_: Exception) {
            return
        }

        if (watchedIds.isEmpty()) return

        val pending = goAsync()
        val pm = appCtx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val lock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "VizlatiPro::BgCheckLock").apply {
            setReferenceCounted(false)
            acquire(15_000L)
        }

        bgExecutor.execute {
            try {
                checkWatchedAuctions(appCtx, prefs, watchedIds, accountName)
            } catch (_: Exception) {
            } finally {
                SnipeForegroundService.scheduleBackgroundCheck(appCtx)
                try { if (lock.isHeld) lock.release() } catch (_: Exception) {}
                pending.finish()
            }
        }
    }

    private fun checkWatchedAuctions(
        context: Context,
        prefs: android.content.SharedPreferences,
        watchedIds: Map<String, String>,
        accountName: String
    ) {
        val inputParam = URLEncoder.encode("{\"0\":{\"json\":null,\"meta\":{\"values\":[\"undefined\"]}}}", "UTF-8")
        val endpoint = "https://cards.vizlati.com/api/trpc/auction.getActive?batch=1&input=$inputParam"
        val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 8000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36")
        }

        val body = try {
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } else {
                ""
            }
        } finally {
            conn.disconnect()
        }

        if (body.isBlank()) return

        val itemsArray = extractActiveArray(body) ?: return
        val nowMs = System.currentTimeMillis()
        val notifiedKeySet = prefs.getStringSet("notified_tags", emptySet())?.toMutableSet() ?: mutableSetOf()
        var changedPrefs = false

        for (i in 0 until itemsArray.length()) {
            val nd = itemsArray.optJSONObject(i) ?: continue
            val id = nd.opt("id")?.toString()?.trim() ?: continue
            val fallbackNm = watchedIds[id] ?: continue
            val title = nd.optString("title", nd.optString("name", fallbackNm)).ifBlank { fallbackNm }
            val price = nd.optDouble("currentPrice", nd.optDouble("startPrice", 0.0))
            val leader = nd.optString("highestBidderUsername", nd.optString("highestBidderName", "")).trim()
            val endTimeRaw = nd.opt("endTime")
            val endMs = parseEpochMs(endTimeRaw)
            val remSec = if (endMs > 0L) ((endMs - nowMs) / 1000L) else 999999L

            if (remSec in 1..120) {
                val tag = "SOON_${id}_${endMs / 60000L}"
                if (notifiedKeySet.add(tag)) {
                    changedPrefs = true
                    SnipeForegroundService.sendAlertNotification(
                        context,
                        "🔥 關注商品即將結標 (${remSec}s)！",
                        "$title · 目前 NT$ ${price.toInt()}（最高: ${leader.ifBlank { "尚無" }}）",
                        true
                    )
                }
            }

            if (accountName.isNotBlank() && leader.isNotEmpty() && !leader.contains(accountName, ignoreCase = true)) {
                val outbidTag = "OUTBID_${id}_${price.toInt()}_$leader"
                if (notifiedKeySet.add(outbidTag)) {
                    changedPrefs = true
                    SnipeForegroundService.sendAlertNotification(
                        context,
                        "⚠️ 關注商品價格更新！",
                        "$title 升至 NT$ ${price.toInt()}（目前領先: $leader）",
                        true
                    )
                }
            }
        }

        if (changedPrefs) {
            if (notifiedKeySet.size > 120) {
                val trimmed = notifiedKeySet.toList().takeLast(80).toMutableSet()
                prefs.edit().putStringSet("notified_tags", trimmed).apply()
            } else {
                prefs.edit().putStringSet("notified_tags", notifiedKeySet).apply()
            }
        }
    }

    private fun extractActiveArray(rawJson: String): JSONArray? {
        return try {
            val topArr = JSONArray(rawJson)
            val first = topArr.optJSONObject(0) ?: return null
            val dataObj = first.optJSONObject("result")?.optJSONObject("data") ?: return null
            val jsonField = dataObj.opt("json")
            if (jsonField is JSONArray) jsonField else null
        } catch (_: Exception) {
            null
        }
    }

    private fun parseEpochMs(raw: Any?): Long {
        return when (raw) {
            is Number -> {
                val v = raw.toLong()
                if (v in 1..9999999999L) v * 1000L else v
            }
            is String -> {
                if (raw.isBlank()) return 0L
                val num = raw.toLongOrNull()
                if (num != null) return if (num in 1..9999999999L) num * 1000L else num
                try {
                    java.time.Instant.parse(raw).toEpochMilli()
                } catch (_: Exception) {
                    0L
                }
            }
            else -> 0L
        }
    }

    companion object {
        const val ACTION_BG_CHECK = "com.vizlati.pro.BG_CHECK"
        const val ACTION_TEST_ALERT = "com.vizlati.pro.TEST_ALERT"
        const val EXTRA_TEST_TITLE = "test_title"
        const val EXTRA_TEST_MSG = "test_msg"
        private val bgExecutor = Executors.newSingleThreadExecutor()
    }
}
