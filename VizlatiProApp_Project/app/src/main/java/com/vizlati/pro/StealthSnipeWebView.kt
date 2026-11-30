package com.vizlati.pro

import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.webkit.WebView

/**
 * 專為壓秒搶標設計的防休眠 WebView：
 * 當有進行中的搶標任務時，即使切換去滑 LINE 或鎖定螢幕，仍維持渲染器與 JS 計時器處於活躍態，
 * 避免 Chromium 背景分頁自動將 setTimeout 降頻至 1 秒。閒置無標時則正常進入省電狀態。
 */
class StealthSnipeWebView : WebView {
    constructor(context: Context) : super(context)
    constructor(context: Context, attrs: AttributeSet?) : super(context, attrs)
    constructor(context: Context, attrs: AttributeSet?, defStyleAttr: Int) : super(context, attrs, defStyleAttr)

    @Volatile
    var keepAwakeInBackground: Boolean = false

    override fun onWindowVisibilityChanged(visibility: Int) {
        if (keepAwakeInBackground && visibility != View.VISIBLE) {
            super.onWindowVisibilityChanged(View.VISIBLE)
        } else {
            super.onWindowVisibilityChanged(visibility)
        }
    }
}
