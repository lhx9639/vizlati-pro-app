package com.vizlati.pro

import android.Manifest
import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.PowerManager
import android.provider.Settings
import android.provider.MediaStore
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.Keep
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.io.File
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: StealthSnipeWebView
    private lateinit var progressBar: ProgressBar
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var lastBackPressTs: Long = 0L
    private lateinit var combinedModuleJs: String

    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { /* 使用者授權後即可顯示背景常駐倒數與得標通知 */ }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { res ->
        val cb = pendingFileCallback
        pendingFileCallback = null
        if (cb == null) return@registerForActivityResult

        if (res.resultCode != RESULT_OK || res.data == null) {
            cb.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = res.data
        val uris = mutableListOf<Uri>()
        data?.data?.let { uris.add(it) }
        val clip = data?.clipData
        if (uris.isEmpty() && clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        }
        cb.onReceiveValue(if (uris.isNotEmpty()) uris.toTypedArray() else null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        SnipeForegroundService.ensureChannels(this)
        SnipeForegroundService.startMonitorIfEnabled(applicationContext)
        requestNotificationPermissionIfNeeded()
        combinedModuleJs = buildCombinedUserscriptBundle()

        val rootLayout = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0B0F19"))
            fitsSystemWindows = true
        }

        webView = StealthSnipeWebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(Color.parseColor("#0B0F19"))
        }

        progressBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            val density = resources.displayMetrics.density
            layoutParams = FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                (2.5f * density).toInt().coerceAtLeast(4),
                Gravity.TOP
            )
            max = 100
            progressTintList = ColorStateList.valueOf(Color.parseColor("#F59E0B"))
            visibility = View.GONE
        }

        rootLayout.addView(webView)
        rootLayout.addView(progressBar)
        setContentView(rootLayout)

        checkScriptUpdateAsync()
        setupStealthWebView()
        setupSmartBackNavigation()

        val auctionId = intent?.getStringExtra(SnipeForegroundService.EXTRA_AUCTION_ID)
        if (!auctionId.isNullOrBlank()) {
            webView.loadUrl("https://cards.vizlati.com/auction/$auctionId")
        } else if (savedInstanceState == null) {
            webView.loadUrl(HOME_URL)
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val auctionId = intent.getStringExtra(SnipeForegroundService.EXTRA_AUCTION_ID)
        if (!auctionId.isNullOrBlank() && ::webView.isInitialized) {
            webView.loadUrl("https://cards.vizlati.com/auction/$auctionId")
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    /**
     * 讀取 assets 內建模組並加上單模組 try/catch 與錯誤回報，避免單一模組例外中斷整包腳本
     */
    private fun checkScriptUpdateAsync() {
        Thread {
            try {
                val names = listOf("4_coupon_unmask.js", "1_core_snipe.js", "2_market_intel.js", "3_fast_draw.js")
                val dir = java.io.File(filesDir, "vp_scripts").apply { mkdirs() }
                var updated = false
                for (name in names) {
                    val conn = URL("https://raw.githubusercontent.com/lhx9639/vizlati-pro-app/main/" + name).openConnection() as HttpURLConnection
                    conn.connectTimeout = 8000
                    conn.readTimeout = 8000
                    if (conn.responseCode != 200) continue
                    val text = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                    if (text.length < 1000) continue
                    val file = java.io.File(dir, name)
                    if (!file.exists() || file.readText(Charsets.UTF_8) != text) {
                        file.writeText(text, Charsets.UTF_8)
                        updated = true
                    }
                }
                if (updated) {
                    runOnUiThread {
                        Toast.makeText(this, "👑 PRO 腳本已自動更新，重新整理頁面後生效", Toast.LENGTH_LONG).show()
                        webView.reload()
                    }
                }
            } catch (_: Exception) {}
        }.start()
    }

    private fun buildCombinedUserscriptBundle(): String {
        val assetFiles = listOf(
            "4_coupon_unmask.js",
            "1_core_snipe.js",
            "2_market_intel.js",
            "3_fast_draw.js"
        )
        val sb = StringBuilder(280_000)
        sb.appendLine("(function(){")
        sb.appendLine("  if (window.top !== window.self) return;")
        sb.appendLine("  if (window.__vpNativeBundleInjected) return;")
        sb.appendLine("  window.__vpNativeBundleInjected = true;")
        sb.appendLine("  window.addEventListener('error', function(ev){")
        sb.appendLine("    try {")
        sb.appendLine("      if (window.VP_NATIVE && typeof window.VP_NATIVE.onJsError === 'function') {")
        sb.appendLine("        window.VP_NATIVE.onJsError('window.error', (ev && ev.message) || 'Unknown error', (ev && ev.lineno) || 0);")
        sb.appendLine("      }")
        sb.appendLine("    } catch (_) {}")
        sb.appendLine("  });")

        for (name in assetFiles) {
            try {
                val cached = java.io.File(filesDir, "vp_scripts/" + name)
                val code = if (cached.exists() && cached.length() > 1000) cached.readText(Charsets.UTF_8)
                    else assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() }
                if (code.isBlank()) continue
                sb.appendLine()
                sb.appendLine("  /* === $name === */")
                sb.appendLine("  try {")
                sb.appendLine(code)
                sb.appendLine("  } catch (vpModErr) {")
                sb.appendLine("    try {")
                sb.appendLine("      if (window.VP_NATIVE && typeof window.VP_NATIVE.onJsError === 'function') {")
                sb.appendLine("        window.VP_NATIVE.onJsError('$name', String(vpModErr && vpModErr.message ? vpModErr.message : vpModErr), 0);")
                sb.appendLine("      }")
                sb.appendLine("    } catch (_) {}")
                sb.appendLine("  }")
            } catch (_: Exception) {
                // 該模組未存在於 assets 時略過
            }
        }
        sb.appendLine("})();")
        return sb.toString()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupStealthWebView() {
        val cm = CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(false)
            loadWithOverviewMode = true
            useWideViewPort = true
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            cacheMode = WebSettings.LOAD_DEFAULT

            val rawUa = userAgentString ?: ""
            userAgentString = rawUa
                .replace("; wv)", ")")
                .replace("; wv;", ";")
                .replace(Regex("Version/\\d+\\.\\d+\\s*"), "")
                .replace(Regex("\\s+"), " ")
                .trim()
        }

        webView.addJavascriptInterface(NativeBridge(), "VP_NATIVE")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return false
                val scheme = uri.scheme?.lowercase() ?: return false
                if (scheme == "http" || scheme == "https") {
                    return false
                }
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                } catch (_: Exception) {}
                return true
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                progressBar.progress = 15
                progressBar.visibility = View.VISIBLE
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                injectProModulesIfTarget(view, url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                progressBar.visibility = View.GONE
                CookieManager.getInstance().flush()
                injectProModulesIfTarget(view, url)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                progressBar.progress = newProgress
                progressBar.visibility = if (newProgress in 1..99) View.VISIBLE else View.GONE
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback
                return try {
                    val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    fileChooserLauncher.launch(Intent.createChooser(intent, "選擇備份檔 (.json / .txt)"))
                    true
                } catch (_: Exception) {
                    pendingFileCallback = null
                    false
                }
            }

            override fun onJsAlert(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                if (result == null || isFinishing) return false
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("系統提示")
                    .setMessage(message ?: "")
                    .setPositiveButton("確定") { _, _ -> result.confirm() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsConfirm(view: WebView?, url: String?, message: String?, result: JsResult?): Boolean {
                if (result == null || isFinishing) return false
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("請確認")
                    .setMessage(message ?: "")
                    .setPositiveButton("確定") { _, _ -> result.confirm() }
                    .setNegativeButton("取消") { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsPrompt(
                view: WebView?,
                url: String?,
                message: String?,
                defaultValue: String?,
                result: JsPromptResult?
            ): Boolean {
                if (result == null || isFinishing) return false
                val pad = (16 * resources.displayMetrics.density).toInt()
                val input = EditText(this@MainActivity).apply {
                    setText(defaultValue ?: "")
                    setSingleLine(true)
                }
                val wrap = FrameLayout(this@MainActivity).apply {
                    setPadding(pad, pad / 2, pad, 0)
                    addView(input)
                }
                AlertDialog.Builder(this@MainActivity)
                    .setTitle(message ?: "請輸入內容")
                    .setView(wrap)
                    .setPositiveButton("確定") { _, _ -> result.confirm(input.text?.toString() ?: "") }
                    .setNegativeButton("取消") { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }
        }
    }

    private fun injectProModulesIfTarget(view: WebView?, url: String?) {
        if (view == null || url.isNullOrBlank()) return
        val host = Uri.parse(url).host?.lowercase() ?: return
        if (host == TARGET_HOST || host.endsWith(".$TARGET_HOST")) {
            view.evaluateJavascript(combinedModuleJs) { rawErr ->
                if (!rawErr.isNullOrBlank() && rawErr != "null") {
                    runOnUiThread {
                        Toast.makeText(this, "JS 評估回傳: $rawErr", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }
    }

    private fun setupSmartBackNavigation() {
        val backScript = listOf(
            "(function() {",
            "  var mbs = document.querySelectorAll('.vp-modal-bg');",
            "  for (var i = 0; i < mbs.length; i++) {",
            "    if (mbs[i].style.display === 'flex' || mbs[i].style.display === 'block') {",
            "      mbs[i].style.display = 'none';",
            "      return 'MODAL';",
            "    }",
            "  }",
            "  var closeFd = document.getElementById('vp-fd-close');",
            "  if (closeFd && closeFd.offsetParent !== null) {",
            "    closeFd.click();",
            "    return 'FD';",
            "  }",
            "  if (window.VP_CORE && !window.VP_CORE.isMini()) {",
            "    window.VP_CORE.setMini(true);",
            "    return 'MINI';",
            "  }",
            "  var stg = document.getElementById('vp-stage-persist');",
            "  if (stg && stg.contentWindow) {",
            "    try {",
            "      var loc = stg.contentWindow.location;",
            "      if (loc && loc.pathname && loc.pathname !== '/') {",
            "        stg.contentWindow.history.back();",
            "        return 'STAGE_BACK';",
            "      }",
            "    } catch (e) {}",
            "  }",
            "  return 'NONE';",
            "})();"
        ).joinToString("\n")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(backScript) { rawRes ->
                    val res = (rawRes ?: "").trim('"')
                    if (res == "MODAL" || res == "FD" || res == "MINI" || res == "STAGE_BACK") {
                        return@evaluateJavascript
                    }
                    if (webView.canGoBack()) {
                        webView.goBack()
                        return@evaluateJavascript
                    }
                    val now = System.currentTimeMillis()
                    if (now - lastBackPressTs < 2000L) {
                        if (webView.keepAwakeInBackground || SnipeForegroundService.isMonitorEnabled(applicationContext)) {
                            moveTaskToBack(true)
                        } else {
                            finish()
                        }
                    } else {
                        lastBackPressTs = now
                        val hint = if (webView.keepAwakeInBackground || SnipeForegroundService.isMonitorEnabled(applicationContext)) {
                            "⚡ 搶標監控中！再滑一次退回背景常駐（不斷線）"
                        } else {
                            "再按一次返回鍵退出戰情室"
                        }
                        Toast.makeText(this@MainActivity, hint, Toast.LENGTH_SHORT).show()
                    }
                }
            }
        })
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onStop() {
        CookieManager.getInstance().flush()
        super.onStop()
    }

    override fun onDestroy() {
        CookieManager.getInstance().flush()
        try {
            webView.destroy()
        } catch (_: Exception) {}
        super.onDestroy()
    }

    @Keep
    inner class NativeBridge {

        @Keep
        @JavascriptInterface
        fun onJsError(source: String?, message: String?, line: Int) {
            runOnUiThread {
                val info = "[${source ?: "JS"}:${line}] ${message ?: "錯誤"}"
                Toast.makeText(this@MainActivity, info, Toast.LENGTH_LONG).show()
            }
        }

        @Keep
        @JavascriptInterface
        fun scheduleTestAlert(delaySec: Int, title: String?, msg: String?) {
            SnipeForegroundService.scheduleDelayedTestAlert(
                applicationContext,
                delaySec,
                title ?: "⚡ 震動通知測試抵達！",
                msg ?: "後台通知與震動功能運作正常。"
            )
        }

        @Keep
        @JavascriptInterface
        fun syncWatchlistJson(jsonStr: String?) {
            if (!jsonStr.isNullOrBlank()) {
                SnipeForegroundService.saveWatchlistConfig(applicationContext, jsonStr)
            }
        }

        @Keep
        @JavascriptInterface
        fun syncBackgroundMonitorJson(jsonStr: String?) {
            if (!jsonStr.isNullOrBlank()) {
                SnipeForegroundService.saveWatchlistConfig(applicationContext, jsonStr)
            }
        }

        @Keep
        @JavascriptInterface
        fun hasNotificationPermission(): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
            } else {
                true
            }
        }

        @Keep
        @JavascriptInterface
        fun openNotificationSettings() {
            runOnUiThread {
                try {
                    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                        putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    }
                    startActivity(intent)
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                    } catch (_: Exception) {}
                }
            }
        }

        @Keep
        @JavascriptInterface
        fun getBackgroundMonitorStatusJson(): String {
            return SnipeForegroundService.getMonitorStatusJson(applicationContext)
        }

        @Keep
        @JavascriptInterface
        fun isIgnoringBatteryOptimizations(): Boolean {
            return try {
                val pm = getSystemService(POWER_SERVICE) as PowerManager
                pm.isIgnoringBatteryOptimizations(packageName)
            } catch (_: Exception) {
                false
            }
        }

        @Keep
        @JavascriptInterface
        fun openBatteryOptimizationSettings() {
            runOnUiThread {
                try {
                    val pm = getSystemService(POWER_SERVICE) as PowerManager
                    if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                        val intent = Intent(
                            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                            Uri.parse("package:$packageName")
                        )
                        startActivity(intent)
                    } else {
                        Toast.makeText(this@MainActivity, "已允許背景監控不受電池最佳化限制", Toast.LENGTH_SHORT).show()
                    }
                } catch (_: Exception) {
                    try {
                        startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                    } catch (_: Exception) {}
                }
            }
        }

        @Keep
        @JavascriptInterface
        fun updateSnipeService(activeCnt: Int, minSec: Int, statusText: String?) {
            val active = activeCnt > 0
            webView.keepAwakeInBackground = active
            SnipeForegroundService.startOrUpdate(
                applicationContext,
                activeCnt,
                minSec,
                statusText ?: "⚡ PRO 戰情室背景待命中"
            )
        }

        @Keep
        @JavascriptInterface
        fun notifyEvent(title: String?, msg: String?, highPrio: Boolean) {
            SnipeForegroundService.sendAlertNotification(
                applicationContext,
                title ?: "⚡ Vizlati PRO",
                msg ?: "",
                highPrio
            )
        }

        @Keep
        @JavascriptInterface
        fun fetchSnkrdunkPrices(query: String?): String {
            return try {
                val q = URLEncoder.encode(query ?: "", "UTF-8")
                val conn = URL("https://snkrdunk.com/search?keyword=" + q).openConnection() as HttpURLConnection
                conn.connectTimeout = 8000
                conn.readTimeout = 8000
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36")
                val html = conn.inputStream.bufferedReader(Charsets.UTF_8).readText()
                val prices = Regex("¥([0-9,]+)").findAll(html).mapNotNull {
                    it.groupValues[1].replace(",", "").toIntOrNull()
                }.filter { it in 300..5000000 }.toList()
                org.json.JSONArray(prices).toString()
            } catch (_: Exception) {
                "[]"
            }
        }

        @Keep
        @JavascriptInterface
        fun saveBackupFile(fileName: String?, jsonContent: String?) {
            val safeName = (fileName?.takeIf { it.isNotBlank() } ?: "vizlati_pro_backup.json")
                .replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val contentBytes = (jsonContent ?: "{}").toByteArray(Charsets.UTF_8)

            var savedOk = false
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                        put(MediaStore.MediaColumns.MIME_TYPE, "application/json")
                        put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    }
                    val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    if (uri != null) {
                        contentResolver.openOutputStream(uri)?.use { out ->
                            out.write(contentBytes)
                            out.flush()
                        }
                        savedOk = true
                    }
                } else {
                    @Suppress("DEPRECATION")
                    val dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                    if (!dlDir.exists()) dlDir.mkdirs()
                    val outFile = File(dlDir, safeName)
                    FileOutputStream(outFile).use { out ->
                        out.write(contentBytes)
                        out.flush()
                    }
                    savedOk = true
                }
            } catch (_: Exception) {}

            runOnUiThread {
                val msg = if (savedOk) {
                    "💾 備份已存入「下載 (Download)」：$safeName"
                } else {
                    "⚠️ 儲存檔案失敗，請改按「複製備份文字」"
                }
                Toast.makeText(this@MainActivity, msg, Toast.LENGTH_LONG).show()
            }
        }
    }

    companion object {
        private const val TARGET_HOST = "cards.vizlati.com"
        private const val HOME_URL = "https://cards.vizlati.com/"
    }
}
