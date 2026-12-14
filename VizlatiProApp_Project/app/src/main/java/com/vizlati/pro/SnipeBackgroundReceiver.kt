package com.vizlati.pro

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SnipeBackgroundReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val appCtx = context.applicationContext
        when (intent?.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                SnipeForegroundService.ensureChannels(appCtx)
                SnipeForegroundService.startMonitorIfEnabled(appCtx)
                SnipeForegroundService.scheduleBackgroundCheck(appCtx)
            }

            ACTION_TEST_ALERT -> {
                val title = intent.getStringExtra(EXTRA_TEST_TITLE) ?: "⚡ 震動通知測試抵達！"
                val msg = intent.getStringExtra(EXTRA_TEST_MSG) ?: "後台通知與震動功能運作正常。"
                SnipeForegroundService.sendAlertNotification(appCtx, title, msg, true)
            }

            ACTION_BG_CHECK -> {
                // Watchdog：若前景服務被系統回收，嘗試重新啟動；下一次檢查永遠重新排程。
                SnipeForegroundService.startMonitorIfEnabled(appCtx)
                SnipeForegroundService.scheduleBackgroundCheck(appCtx)
            }
        }
    }

    companion object {
        const val ACTION_BG_CHECK = "com.vizlati.pro.BG_CHECK"
        const val ACTION_TEST_ALERT = "com.vizlati.pro.TEST_ALERT"
        const val EXTRA_TEST_TITLE = "test_title"
        const val EXTRA_TEST_MSG = "test_msg"
    }
}
