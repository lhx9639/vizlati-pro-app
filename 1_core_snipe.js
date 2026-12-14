// ==UserScript==
// @name CARDSVIZLATI PRO · CONCIERGE 模組1：核心搶標戰情室 v6.6.1 Step 1
// @namespace https://cards.vizlati.com/
// @version 6.6.1-step1
// @description 保底不消失版 + 單例注入保護、懸浮掛載 watchdog、模組隔離與可見錯誤回報；尚未回接實際搶標引擎
// @match https://cards.vizlati.com/*
// @run-at document-end
// @inject-into page
// @grant none
// ==/UserScript==

(function vpCoreSnipeStep1() {
'use strict';

// 背景 worker iframe 不建立第二套戰情室 UI。
if (window.top!== window.self) return;

var VERSION = '6.6.1-step1';
var BUILD = '2026-12-14-step1';
var STATE_KEY = '__VP_CORE_STATE__';
var existing = window[STATE_KEY];

// 同一版本重複注入時只確認掛載，不重建 UI、不新增 interval / observer。
if (existing && existing.version === VERSION && typeof existing.ensureMounted === 'function') {
existing.injectionCount = (existing.injectionCount || 1) + 1;
existing.ensureMounted('reinject');
if (typeof existing.refreshDiagnostics === 'function') existing.refreshDiagnostics();
return;
}

// 不同版本接手時，先清掉上一版能被追蹤的資源。
if (existing && typeof existing.cleanup === 'function') {
try { existing.cleanup();} catch (cleanupError) {}
}

var state = {
version: VERSION,
build: BUILD,
startedAt: Date.now(),
injectionCount: 1,
remountCount: 0,
bootAttempts: 0,
errors: [],
modules: {},
root: null,
styleEl: null,
observer: null,
healthTimer: null,
ensureTimer: null,
barTimer: null,
observedBody: null,
observedHead: null,
ui: {},
ensureMounted: null,
refreshDiagnostics: null,
cleanup: null
};
window[STATE_KEY] = state;

function vpNowTime() {
var d = new Date();
function pad(n) { return (n < 10? '0': '') + n;}
return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
}

function vpNormalizeError(error) {
if (!error) return 'Unknown error';
if (typeof error === 'string') return error;
if (error.message) return String(error.message);
try { return String(error);} catch (e) { return 'Unknown error';}
}

function vpReportError(moduleName, error) {
var message = vpNormalizeError(error);
var now = Date.now();
var last = state.errors.length? state.errors[state.errors.length - 1]: null;

// 同一模組、同一錯誤在 10 秒內只累計次數，避免 interval 把錯誤條洗版。
if (last && last.module === moduleName && last.message === message && now - last.at < 10000) {
last.count += 1;
last.at = now;
last.time = vpNowTime();
} else {
state.errors.push({
module: moduleName || 'unknown',
message: message,
stack: error && error.stack? String(error.stack).slice(0, 1200): '',
at: now,
time: vpNowTime(),
count: 1
});
if (state.errors.length > 30) state.errors.splice(0, state.errors.length - 30);
}

if (state.ui && typeof state.ui.renderErrors === 'function') {
try { state.ui.renderErrors();} catch (uiError) {}
}
if (typeof state.refreshDiagnostics === 'function') {
try { state.refreshDiagnostics();} catch (diagError) {}
}
return null;
}

function vpRunModule(moduleName, fn) {
var started = Date.now();
state.modules[moduleName] = { status: 'running', at: vpNowTime(), ms: 0};
try {
var result = fn();
state.modules[moduleName] = {
status: 'ok',
at: vpNowTime(),
ms: Date.now() - started
};
return result;
} catch (error) {
state.modules[moduleName] = {
status: 'error',
at: vpNowTime(),
ms: Date.now() - started,
message: vpNormalizeError(error)
};
vpReportError(moduleName, error);
return null;
}
}

function vpSafeHandler(moduleName, fn) {
return function vpSafeEventHandler(event) {
try {
return fn.call(this, event);
} catch (error) {
state.modules[moduleName] = {
status: 'error',
at: vpNowTime(),
ms: 0,
message: vpNormalizeError(error)
};
vpReportError(moduleName, error);
return null;
}
};
}

function vpLooksLikeOurError(text) {
if (!text) return false;
return /vpCoreSnipeStep1|vpBoot|vpRunModule|vpSafeEventHandler|vpRenderCards|__VP_CORE_STATE__|1_core_snipe/.test(String(text));
}

function vpOnWindowError(event) {
var error = event && event.error;
var probe = [
event && event.message,
event && event.filename,
error && error.stack
].join('\n');
if (vpLooksLikeOurError(probe)) vpReportError('global', error || (event && event.message));
}

function vpOnUnhandledRejection(event) {
var reason = event && event.reason;
var probe = [vpNormalizeError(reason), reason && reason.stack].join('\n');
if (vpLooksLikeOurError(probe)) vpReportError('global-promise', reason);
}

window.addEventListener('error', vpOnWindowError, true);
window.addEventListener('unhandledrejection', vpOnUnhandledRejection, true);

function vpStorageGet(key) {
try {
return window.localStorage? window.localStorage.getItem(key): null;
} catch (error) {
vpReportError('storage-get', error);
return null;
}
}

function vpStorageSet(key, value) {
try {
if (window.localStorage) window.localStorage.setItem(key, value);
return true;
} catch (error) {
vpReportError('storage-set', error);
return false;
}
}

function vpBoot() {
var d = document;
state.bootAttempts += 1;

// 原站尚未建立 body/head 時短暫等待；超過約 6 秒仍掛到 documentElement，
// 讓錯誤條有機會顯示，而不是靜默放棄。
if ((!d.body ||!d.head) && state.bootAttempts < 50) {
setTimeout(vpBoot, 120);
return;
}
if (!d.documentElement) {
vpReportError('boot', new Error('documentElement 不存在，無法掛載戰情室'));
setTimeout(vpBoot, 500);
return;
}
if (!d.body ||!d.head) {
vpReportError('boot', new Error('body/head 尚未就緒，改掛載至 documentElement'));
}

var root = null;
var styleEl = null;
var bar = null;
var barLeft = null;
var errorBadge = null;
var toggleBtn = null;
var errorStrip = null;
var errorText = null;
var panel = null;
var tabsBar = null;
var bodyWrap = null;
var diagBox = null;
var moduleBox = null;
var errorBox = null;

var isMini = false;
var activeTab = 'watch';
var secs = {};
var tabs = {};
var cfg = { u: '', s: 10, directStep: 100};
var wl = {};
var workers = {};
var statTxt = null;
var listWrap = null;

function setBarMessage(message, sticky) {
if (!barLeft) return;
barLeft.textContent = message;
if (state.barTimer) clearTimeout(state.barTimer);
if (!sticky) {
state.barTimer = setTimeout(function() {
if (barLeft) barLeft.textContent = '👑 CARDSVIZLATI PRO · 戰情室已啟動';
}, 3500);
}
}

function setMini(value) {
isMini = Boolean(value);
if (panel) panel.className = isMini? 'vp-panel hide': 'vp-panel';
if (toggleBtn) toggleBtn.textContent = isMini? '展開 ▾': '縮小 ▴';
}

function showTab(key) {
activeTab = key;
Object.keys(tabs).forEach(function(tabKey) {
tabs[tabKey].className = 'vp-tab' + (tabKey === key? ' active': '');
});
Object.keys(secs).forEach(function(secKey) {
secs[secKey].style.display = secKey === key? 'block': 'none';
});
if (key === 'cfg') refreshDiagnostics();
}

function addTab(key, label) {
var tab = d.createElement('div');
tab.className = 'vp-tab' + (key === activeTab? ' active': '');
tab.textContent = label;
tab.onclick = vpSafeHandler('tab-' + key, function() {
setMini(false);
showTab(key);
});

var section = d.createElement('div');
section.style.display = key === activeTab? 'block': 'none';
tabsBar.appendChild(tab);
bodyWrap.appendChild(section);
tabs[key] = tab;
secs[key] = section;
return section;
}

function renderErrors() {
var count = state.errors.length;
if (root) {
if (count) root.classList.add('has-error');
else root.classList.remove('has-error');
}
if (errorBadge) {
errorBadge.style.display = count? 'inline-flex': 'none';
errorBadge.textContent = '⚠ ' + count;
}
if (errorStrip) errorStrip.style.display = count? 'flex': 'none';
if (errorText && count) {
var latest = state.errors[count - 1];
errorText.textContent = '⚠ [' + latest.module + '] ' + latest.message +
(latest.count > 1? ' ×' + latest.count: '') + '（點此查看）';
}
if (errorBox) {
errorBox.textContent = count
? state.errors.slice().reverse().map(function(item) {
return item.time + ' [' + item.module + '] ' + item.message +
(item.count > 1? ' ×' + item.count: '');
}).join('\n')
: '目前沒有錯誤。';
}
}

function refreshDiagnostics() {
if (diagBox) {
var nativeState = '不存在';
try {
nativeState = window.VP_NATIVE? typeof window.VP_NATIVE: '不存在';
} catch (error) {
nativeState = '讀取失敗：' + vpNormalizeError(error);
}
diagBox.textContent = [
'版本：' + VERSION + '（' + BUILD + '）',
'注入次數：' + state.injectionCount + '｜自動重新掛載：' + state.remountCount,
'根節點：' + (root && root.isConnected? '已連接': '未連接'),
'樣式：' + (styleEl && styleEl.isConnected? '已連接': '未連接'),
'VP_NATIVE：' + nativeState,
'路由：' + location.pathname + location.search,
'啟動時間：' + new Date(state.startedAt).toLocaleString()
].join('\n');
}
if (moduleBox) {
var names = Object.keys(state.modules);
moduleBox.textContent = names.length
? names.map(function(name) {
var item = state.modules[name];
return name + '：' + item.status + ' @ ' + item.at +
(typeof item.ms === 'number'? '（' + item.ms + 'ms）': '') +
(item.message? ' - ' + item.message: '');
}).join('\n')
: '尚無模組狀態。';
}
renderErrors();
}

function bindObserverTargets() {
if (!state.observer) return;
var bodyChanged = state.observedBody!== d.body;
var headChanged = state.observedHead!== d.head;
if (!bodyChanged &&!headChanged) return;

state.observer.disconnect();
try { state.observer.observe(d.documentElement, { childList: true});} catch (e) {}
if (d.head) {
try { state.observer.observe(d.head, { childList: true});} catch (e2) {}
}
if (d.body) {
try { state.observer.observe(d.body, { childList: true});} catch (e3) {}
}
state.observedBody = d.body;
state.observedHead = d.head;
}

function ensureMounted(reason) {
if (!root ||!styleEl) return false;
var changed = false;

if (!styleEl.isConnected) {
(d.head || d.documentElement).appendChild(styleEl);
changed = true;
}
if (!root.isConnected) {
// 直接掛在 documentElement，不清空 body，也不依賴原站 SPA 的 body 子樹。
d.documentElement.appendChild(root);
if (reason!== 'initial') state.remountCount += 1;
changed = true;
}

bindObserverTargets();
if (changed && reason!== 'initial') refreshDiagnostics();
return root.isConnected && styleEl.isConnected;
}

function scheduleEnsureMounted() {
if (state.ensureTimer) return;
state.ensureTimer = setTimeout(function() {
state.ensureTimer = null;
vpRunModule('watchdog', function() { ensureMounted('observer');});
}, 50);
}

state.ensureMounted = ensureMounted;
state.refreshDiagnostics = refreshDiagnostics;
state.ui.renderErrors = renderErrors;

vpRunModule('ui-shell', function buildShell() {
styleEl = d.getElementById('vp-style-el') || d.createElement('style');
styleEl.id = 'vp-style-el';
styleEl.textContent =
'.vp-root{position:fixed;inset:0;z-index:2147483647;pointer-events:none}' +
'.vp-root,.vp-root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
'.vp-bar{position:fixed;top:0;left:0;right:0;height:42px;z-index:2147483647;background:linear-gradient(90deg,#0f172a,#1e293b);color:#fbbf24;display:flex;align-items:center;gap:6px;padding:0 10px;border-bottom:2px solid #f59e0b;font-size:12px;font-weight:800;pointer-events:auto}' +
'.vp-error-strip{position:fixed;top:42px;left:0;right:0;height:32px;z-index:2147483647;background:#7f1d1d;color:#fff;display:none;align-items:center;gap:6px;padding:0 8px 0 10px;font-size:11.5px;font-weight:800;pointer-events:auto}' +
'.vp-error-text{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer}' +
'.vp-panel{position:fixed;top:42px;left:0;right:0;max-height:76vh;z-index:2147483646;background:#0b0f19;color:#f1f5f9;display:flex;flex-direction:column;border-bottom:2px solid #f59e0b;box-shadow:0 12px 30px rgba(0,0,0,.88);pointer-events:auto}' +
'.vp-root.has-error.vp-panel{top:74px}' +
'.vp-panel.hide{display:none}' +
'.vp-tabs{display:flex;background:#161f33;border-bottom:1px solid #334155;padding:5px 4px 0;gap:3px}' +
'.vp-tab{flex:1;text-align:center;padding:8px 4px;font-size:12px;font-weight:800;color:#94a3b8;border-bottom:3px solid transparent;cursor:pointer}' +
'.vp-tab.active{color:#fbbf24;background:rgba(245,158,11,.12);border-bottom-color:#f59e0b}' +
'.vp-body{flex:1;overflow-y:auto;padding:10px}' +
'.vp-btn{border:0;border-radius:6px;padding:6px 9px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:3px}' +
'.vp-btn-gold{background:#f59e0b;color:#000}.vp-btn-slate{background:#334155;color:#f8fafc}.vp-btn-blue{background:#2563eb;color:#fff}.vp-btn-green{background:#059669;color:#fff}.vp-btn-red{background:#dc2626;color:#fff}.vp-btn-purple{background:#7c3aed;color:#fff}' +
'.vp-error-badge{background:#dc2626;color:#fff;display:none}' +
'.vp-wcard{background:#1e293b;border-radius:10px;padding:10px;margin-bottom:8px;border-left:5px solid #f59e0b}' +
'.vp-wtitle{font-size:13px;font-weight:700;color:#f8fafc;margin-bottom:4px}' +
'.vp-status{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800}' +
'.vp-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#0f172a;padding:7px 8px;border-radius:6px;margin:8px 0;font-size:11px}' +
'.vp-mval{font-size:13px;font-weight:800;color:#fbbf24;margin-top:2px}' +
'.vp-actions,.vp-direct-row{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:6px}' +
'.vp-dinp{padding:5px 7px;border-radius:6px;border:1px solid #475569;background:#0f172a;font-size:12px;font-weight:800;color:#fbbf24;width:72px}' +
'.vp-diag{background:#0f172a;border:1px solid #334155;border-radius:8px;padding:9px;margin-top:8px;font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;color:#cbd5e1}' +
'.vp-diag-title{font-size:12px;font-weight:900;color:#fbbf24;margin-top:12px}';

var old = d.getElementById('vp-ui-wrap');
if (old) old.remove();

root = d.createElement('div');
root.id = 'vp-ui-wrap';
root.className = 'vp-root';
root.setAttribute('data-vp-version', VERSION);

bar = d.createElement('div');
bar.className = 'vp-bar';

barLeft = d.createElement('div');
barLeft.style.cssText = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;cursor:pointer;';
barLeft.textContent = '👑 CARDSVIZLATI PRO · 戰情室已啟動';
barLeft.onclick = vpSafeHandler('toggle-panel', function() { setMini(!isMini);});

errorBadge = d.createElement('button');
errorBadge.className = 'vp-btn vp-error-badge';
errorBadge.textContent = '⚠ 0';
errorBadge.onclick = vpSafeHandler('open-errors', function() {
setMini(false);
showTab('cfg');
});

toggleBtn = d.createElement('button');
toggleBtn.className = 'vp-btn vp-btn-gold';
toggleBtn.textContent = '縮小 ▴';
toggleBtn.onclick = vpSafeHandler('toggle-panel', function() { setMini(!isMini);});

errorStrip = d.createElement('div');
errorStrip.className = 'vp-error-strip';
errorText = d.createElement('div');
errorText.className = 'vp-error-text';
errorText.onclick = vpSafeHandler('open-errors', function() {
setMini(false);
showTab('cfg');
});

var clearErrorBtn = d.createElement('button');
clearErrorBtn.className = 'vp-btn vp-btn-slate';
clearErrorBtn.textContent = '清除';
clearErrorBtn.onclick = vpSafeHandler('clear-errors', function() {
state.errors.length = 0;
renderErrors();
refreshDiagnostics();
});
errorStrip.appendChild(errorText);
errorStrip.appendChild(clearErrorBtn);

panel = d.createElement('div');
panel.className = 'vp-panel';
tabsBar = d.createElement('div');
tabsBar.className = 'vp-tabs';
bodyWrap = d.createElement('div');
bodyWrap.className = 'vp-body';
panel.appendChild(tabsBar);
panel.appendChild(bodyWrap);

bar.appendChild(barLeft);
bar.appendChild(errorBadge);
bar.appendChild(toggleBtn);
root.appendChild(bar);
root.appendChild(errorStrip);
root.appendChild(panel);

state.root = root;
state.styleEl = styleEl;
ensureMounted('initial');
renderErrors();
});

// 若 UI shell 本身失敗，後續模組沒有安全掛載點；錯誤已留在 state，
// 下一次注入會因 ensureMounted 不存在而重新嘗試完整啟動。
if (!root ||!panel) {
state.ensureMounted = null;
return;
}

vpRunModule('watchdog-init', function initWatchdog() {
if (typeof MutationObserver === 'function') {
state.observer = new MutationObserver(function() {
if (!root.isConnected ||!styleEl.isConnected || state.observedBody!== d.body || state.observedHead!== d.head) {
scheduleEnsureMounted();
}
});
bindObserverTargets();
}
});

vpRunModule('state-data', function loadStateData() {
cfg = {
u: (vpStorageGet('vsu') || 'diego.lee.0309').trim(),
s: parseInt(vpStorageGet('vss') || '10', 10) || 10,
directStep: parseInt(vpStorageGet('vp_direct_step') || '100', 10) || 100
};

try {
wl = JSON.parse(vpStorageGet('vwl_pro') || '{}') || {};
} catch (error) {
wl = {};
vpReportError('watchlist-parse', error);
}
if (!wl || typeof wl!== 'object' || Array.isArray(wl)) wl = {};
Object.keys(wl).forEach(function(key) {
if (!wl[key] || wl[key].isSim || wl[key].isBgTest) delete wl[key];
});
});

function saveWl() {
var clean = {};
Object.keys(wl).forEach(function(key) {
if (wl[key] &&!wl[key].isSim &&!wl[key].isBgTest) clean[key] = wl[key];
});
vpStorageSet('vwl_pro', JSON.stringify(clean));
}

function fmtNum(n) {
return (Number(n) || 0).toLocaleString('en-US');
}

function vpRenderCards() {
try {
if (!listWrap) return;
var keys = Object.keys(wl);
if (tabs.watch) tabs.watch.textContent = '🎯 搶標(' + keys.length + ')';
if (statTxt) statTxt.textContent = '卡片數 ' + keys.length;

Object.keys(workers).forEach(function(key) {
if (!wl[key]) {
if (workers[key].card) workers[key].card.remove();
delete workers[key];
}
});

if (!keys.length) {
if (!listWrap.querySelector('[data-empty="1"]')) {
listWrap.innerHTML = '<div data-empty="1" style="text-align:center;padding:18px;color:#94a3b8;background:#161f33;border-radius:10px;font-size:12.5px;">目前無搶標卡片<br>可點「🧪 常駐測試」或「🎭 模擬演練」測試</div>';
}
return;
}

var empty = listWrap.querySelector('[data-empty="1"]');
if (empty) empty.remove();

keys.forEach(function(key) {
var item = wl[key];
if (!item) return;

if (!workers[key]) {
var card = d.createElement('div');
card.className = 'vp-wcard';

var titleEl = d.createElement('div');
titleEl.className = 'vp-wtitle';
titleEl.textContent = item.nm || ('#' + key);

var statusEl = d.createElement('span');
statusEl.className = 'vp-status';
statusEl.style.cssText = 'background:#d97706;color:#000;';
statusEl.textContent = '監控中';

var metrics = d.createElement('div');
metrics.className = 'vp-metrics';
var m1 = d.createElement('div');
var m2 = d.createElement('div');
var m3 = d.createElement('div');
metrics.appendChild(m1);
metrics.appendChild(m2);
metrics.appendChild(m3);

var row1 = d.createElement('div');
row1.className = 'vp-actions';

var plusBtn = d.createElement('button');
plusBtn.className = 'vp-btn vp-btn-gold';
plusBtn.textContent = '+$500頂標';
plusBtn.onclick = vpSafeHandler('raise-max-local', function() {
if (!wl[key]) return;
wl[key].m = (wl[key].m || 1000) + 500;
saveWl();
vpRenderCards();
});

var deleteBtn = d.createElement('button');
deleteBtn.className = 'vp-btn vp-btn-red';
deleteBtn.textContent = '✕ 移除';
deleteBtn.onclick = vpSafeHandler('remove-card-local', function() {
delete wl[key];
saveWl();
vpRenderCards();
});
row1.appendChild(plusBtn);
row1.appendChild(deleteBtn);

var row2 = d.createElement('div');
row2.className = 'vp-direct-row';

var input = d.createElement('input');
input.type = 'number';
input.className = 'vp-dinp';
input.value = String(item.dStep || cfg.directStep || 100);

var bidBtn = d.createElement('button');
bidBtn.className = 'vp-btn vp-btn-green';
bidBtn.style.flex = '1';
bidBtn.textContent = '⚡加價直出 #' + key;
bidBtn.onclick = vpSafeHandler('direct-bid-not-connected', function() {
// Step 1 尚未回接 directBidFromConsole，必須明示未送出，避免誤判已出價。
setBarMessage('⚠️ Step 1 尚未接回直出引擎，未送出出價');
});
row2.appendChild(input);
row2.appendChild(bidBtn);

card.appendChild(titleEl);
card.appendChild(statusEl);
card.appendChild(metrics);
card.appendChild(row1);
card.appendChild(row2);
listWrap.appendChild(card);
workers[key] = { card: card, m1: m1, m2: m2, m3: m3, statusEl: statusEl};
}

var worker = workers[key];
var now = Date.now();
var endTs = item.isSim? item.simEndTs: (item.isBgTest? item.testEndTs: 0);
var sec = endTs? Math.max(0, Math.ceil((endTs - now) / 1000)): 999999;
if (endTs && sec <= 0 &&!item.snap) {
item.snap = { p: item.isBgTest? 1688: (item.simPrice || 1500)};
}

worker.m1.innerHTML = '目前價格<div class="vp-mval">NT$ ' +
fmtNum(item.snap? item.snap.p: (item.simPrice || (item.isBgTest? 1688: 0))) + '</div>';
worker.m2.innerHTML = '剩餘時間<div class="vp-mval">' +
(item.snap? '已結束': (sec < 999999? sec + 's': '待同步')) + '</div>';
worker.m3.innerHTML = '設定頂標<div class="vp-mval">NT$ ' + fmtNum(item.m || 0) + '</div>';
worker.statusEl.textContent = item.snap? '✅ 已完成':
(item.isBgTest? '🧪 常駐倒數中': (item.isSim? '🎭 演練中': '⚡ 監控中'));
});
} catch (error) {
vpReportError('render-cards', error);
}
}

vpRunModule('watch-ui', function buildWatchUi() {
var watchSection = addTab('watch', '🎯 搶標(0)');

var statLine = d.createElement('div');
statLine.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;font-size:12px;color:#94a3b8;';
statTxt = d.createElement('span');
statTxt.textContent = '卡片數 0';

var actionBtns = d.createElement('div');
actionBtns.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
listWrap = d.createElement('div');

var testBtn = d.createElement('button');
testBtn.className = 'vp-btn vp-btn-purple';
testBtn.textContent = '🧪 常駐測試';
testBtn.onclick = vpSafeHandler('background-test-card', function() {
wl.TEST_BG = {
id: 'TEST_BG',
m: 2000,
nm: '90秒背景倒數測試卡',
isBgTest: true,
testEndTs: Date.now() + 90000
};
setMini(false);
showTab('watch');
vpRenderCards();
});

var simBtn = d.createElement('button');
simBtn.className = 'vp-btn vp-btn-blue';
simBtn.textContent = '🎭 模擬演練';
simBtn.onclick = vpSafeHandler('simulation-card', function() {
wl.SIM_9001 = {
id: 'SIM_9001',
m: 8500,
nm: '25th 噴火龍模擬競標',
isSim: true,
simEndTs: Date.now() + 15000,
simPrice: 6200
};
setMini(false);
showTab('watch');
vpRenderCards();
});

var clearBtn = d.createElement('button');
clearBtn.className = 'vp-btn vp-btn-slate';
clearBtn.textContent = '清除測試';
clearBtn.onclick = vpSafeHandler('clear-test-cards', function() {
Object.keys(wl).forEach(function(key) {
if (wl[key] && (wl[key].isSim || wl[key].isBgTest || wl[key].snap)) delete wl[key];
});
saveWl();
vpRenderCards();
});

actionBtns.appendChild(testBtn);
actionBtns.appendChild(simBtn);
actionBtns.appendChild(clearBtn);
statLine.appendChild(statTxt);
statLine.appendChild(actionBtns);
watchSection.appendChild(statLine);
watchSection.appendChild(listWrap);
});

vpRunModule('settings-ui', function buildSettingsUi() {
var cfgSection = addTab('cfg', '⚙️ 設定');

var summary = d.createElement('div');
summary.style.cssText = 'background:#161f33;padding:12px;border-radius:10px;font-size:12.5px;line-height:1.7;';

var accountLine = d.createElement('div');
accountLine.textContent = '帳號：' + cfg.u;
var configLine = d.createElement('div');
configLine.textContent = '隨機加價上限：+' + cfg.s + ' 元｜預設直出：+$' + cfg.directStep + ' 元';
var stepLine = d.createElement('div');
stepLine.style.cssText = 'color:#fbbf24;font-weight:800;';
stepLine.textContent = 'Step 1：只驗證穩定掛載與錯誤回報，尚未回接實際搶標。';
summary.appendChild(accountLine);
summary.appendChild(configLine);
summary.appendChild(stepLine);
cfgSection.appendChild(summary);

var diagTitle = d.createElement('div');
diagTitle.className = 'vp-diag-title';
diagTitle.textContent = '啟動自檢';
diagBox = d.createElement('div');
diagBox.className = 'vp-diag';
cfgSection.appendChild(diagTitle);
cfgSection.appendChild(diagBox);

var moduleTitle = d.createElement('div');
moduleTitle.className = 'vp-diag-title';
moduleTitle.textContent = '模組狀態';
moduleBox = d.createElement('div');
moduleBox.className = 'vp-diag';
cfgSection.appendChild(moduleTitle);
cfgSection.appendChild(moduleBox);

var errorTitle = d.createElement('div');
errorTitle.className = 'vp-diag-title';
errorTitle.textContent = '最近錯誤';
errorBox = d.createElement('div');
errorBox.className = 'vp-diag';
cfgSection.appendChild(errorTitle);
cfgSection.appendChild(errorBox);

var diagActions = d.createElement('div');
diagActions.className = 'vp-actions';

var throwBtn = d.createElement('button');
throwBtn.className = 'vp-btn vp-btn-red';
throwBtn.textContent = '測試錯誤條';
throwBtn.onclick = vpSafeHandler('diagnostic-button', function() {
vpRunModule('diagnostic-test', function() {
throw new Error('Step 1 故意觸發的測試錯誤');
});
refreshDiagnostics();
});

var remountBtn = d.createElement('button');
remountBtn.className = 'vp-btn vp-btn-blue';
remountBtn.textContent = '測試自動掛回';
remountBtn.onclick = vpSafeHandler('diagnostic-remount', function() {
if (root) root.remove();
setTimeout(function() {
vpRunModule('watchdog', function() { ensureMounted('diagnostic');});
refreshDiagnostics();
}, 250);
});

var clearErrorsBtn = d.createElement('button');
clearErrorsBtn.className = 'vp-btn vp-btn-slate';
clearErrorsBtn.textContent = '清除錯誤';
clearErrorsBtn.onclick = vpSafeHandler('clear-errors', function() {
state.errors.length = 0;
renderErrors();
refreshDiagnostics();
});

diagActions.appendChild(throwBtn);
diagActions.appendChild(remountBtn);
diagActions.appendChild(clearErrorsBtn);
cfgSection.appendChild(diagActions);
});

vpRunModule('render-loop', function startRenderLoop() {
vpRenderCards();
if (state.healthTimer) clearInterval(state.healthTimer);
state.healthTimer = setInterval(function() {
vpRunModule('health-check', function() {
ensureMounted('health');
vpRenderCards();
// 只在設定頁開啟時更新診斷文字，避免每秒無謂重排。
if (activeTab === 'cfg' &&!isMini) refreshDiagnostics();
});
}, 1000);
});

refreshDiagnostics();
renderErrors();
}

state.cleanup = function vpCleanup() {
if (state.healthTimer) clearInterval(state.healthTimer);
if (state.ensureTimer) clearTimeout(state.ensureTimer);
if (state.barTimer) clearTimeout(state.barTimer);
if (state.observer) state.observer.disconnect();
window.removeEventListener('error', vpOnWindowError, true);
window.removeEventListener('unhandledrejection', vpOnUnhandledRejection, true);
if (state.root) state.root.remove();
if (state.styleEl) state.styleEl.remove();
if (window[STATE_KEY] === state) delete window[STATE_KEY];
};

vpRunModule('boot', vpBoot);
})();
