// ==UserScript==
// @name         CARDSVIZLATI PRO · CONCIERGE 模組1：核心搶標戰情室 v6.6 (穩定防中斷版)
// @namespace    https://cards.vizlati.com/
// @version      6.6
// @description  新增主控台卡片直接出價、金額被超越／結標倒數／新商品上架震動通知、90秒背景常駐與鎖屏震動實測器、簽到彈窗50ms瞬關
// @match        https://cards.vizlati.com/*
// @run-at       document-end
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
  'use strict';
  if (window.top !== window.self) return;

  function VP_CORE_BOOT() {
    if (!document.body || !document.head) {
      document.addEventListener('DOMContentLoaded', VP_CORE_BOOT, { once: true });
      return;
    }

    try { localStorage.removeItem('vpro_code'); } catch (e) {}

    var d = document, ls = localStorage, NL = '\n';

    function keepAwake() {
      if (navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').catch(function() {});
      }
    }
    keepAwake();
    if (!window.__vpWakeBound) {
      window.__vpWakeBound = true;
      d.addEventListener('visibilitychange', function() {
        if (d.visibilityState === 'visible') keepAwake();
      });
    }

    var cfg = {
      u: (ls.getItem('vsu') || 'diego.lee.0309').trim(),
      s: parseInt(ls.getItem('vss') || '10', 10) || 10,
      directStep: parseInt(ls.getItem('vp_direct_step') || '100', 10) || 100,
      maxSim: parseInt(ls.getItem('vp_max_sim') || '2', 10) || 2,
      lazySec: parseInt(ls.getItem('vp_lazy_sec') || '180', 10) || 180,
      maxIfr: parseInt(ls.getItem('vp_max_ifr') || '2', 10) || 2,
      humanGuard: ls.getItem('vp_human_guard') !== '0',
      quietSnipe: ls.getItem('vp_quiet_snipe') !== '0',
      autoSkipWon: ls.getItem('vp_skip_won') !== '0',
      autoSkipSign: ls.getItem('vp_skip_sign') !== '0',
      autoPatrol: ls.getItem('vp_patrol') !== '0',
      vibeStyle: ls.getItem('vp_vibe_style') || 'tactical',
      themeMode: ls.getItem('vp_theme_mode') || 'obsidian',
      snipeGlow: ls.getItem('vp_snipe_glow') !== '0',
      winCelebration: ls.getItem('vp_win_celeb') !== '0'
    };

    function saveCfg() {
      ls.setItem('vsu', cfg.u);
      ls.setItem('vss', String(cfg.s));
      ls.setItem('vp_direct_step', String(cfg.directStep));
      ls.setItem('vp_max_sim', String(cfg.maxSim));
      ls.setItem('vp_lazy_sec', String(cfg.lazySec));
      ls.setItem('vp_max_ifr', String(cfg.maxIfr));
      ls.setItem('vp_human_guard', cfg.humanGuard ? '1' : '0');
      ls.setItem('vp_quiet_snipe', cfg.quietSnipe ? '1' : '0');
      ls.setItem('vp_skip_won', cfg.autoSkipWon ? '1' : '0');
      ls.setItem('vp_skip_sign', cfg.autoSkipSign ? '1' : '0');
      ls.setItem('vp_patrol', cfg.autoPatrol ? '1' : '0');
      ls.setItem('vp_vibe_style', cfg.vibeStyle);
      ls.setItem('vp_theme_mode', cfg.themeMode);
      ls.setItem('vp_snipe_glow', cfg.snipeGlow ? '1' : '0');
      ls.setItem('vp_win_celeb', cfg.winCelebration ? '1' : '0');
    }

    var wl = {};
    try { wl = JSON.parse(ls.getItem('vwl_pro') || '{}') || {}; } catch (e) { wl = {}; }
    Object.keys(wl).forEach(function(k) {
      if (!wl[k] || wl[k].isSim || wl[k].isBgTest) delete wl[k];
    });

    function saveWl() {
      var clean = {};
      Object.keys(wl).forEach(function(k) {
        if (wl[k] && !wl[k].isSim && !wl[k].isBgTest) clean[k] = wl[k];
      });
      try { ls.setItem('vwl_pro', JSON.stringify(clean)); } catch (e) {}
    }

    function fmtNum(n) { return (Number(n) || 0).toLocaleString('en-US'); }

    function nowTimeStr() {
      var dt = new Date(), p2 = function(n) { return n < 10 ? '0' + n : String(n); };
      return p2(dt.getHours()) + ':' + p2(dt.getMinutes()) + ':' + p2(dt.getSeconds());
    }

    function cleanWho(w) {
      var s = String(w || '').replace(/^[：:\s]+/, '').trim();
      if (!s || s.length > 28) return '';
      if (/^(尚無出價|無|匿名|-|none|null|undefined|n\/a)$/i.test(s)) return '';
      if (/無人|沒有|尚無|暫無|未得標|無得標|個人得標|得標者|得標紀錄|流標|已結束|已截止|不在進行|系統|官方|未知|測試|稍後|前往|no\s*bid|unsold/i.test(s)) return '';
      return s;
    }

    var intelDB = { items: {}, bidders: {}, wonIds: {}, feed: [] };
    function reloadIntelFromStorage() {
      try {
        var saved = JSON.parse(ls.getItem('vp_intel_v5') || 'null');
        if (saved && typeof saved === 'object') {
          intelDB.items = saved.items || {};
          intelDB.bidders = saved.bidders || {};
          intelDB.wonIds = saved.wonIds || {};
          intelDB.feed = Array.isArray(saved.feed) ? saved.feed.slice(0, 50) : [];
        }
      } catch (e) {}
    }
    reloadIntelFromStorage();

    var intelSaveTimer = 0;
    function saveIntelLazy() {
      if (intelSaveTimer) return;
      intelSaveTimer = setTimeout(function() {
        intelSaveTimer = 0;
        try {
          var ids = Object.keys(intelDB.items).sort(function(a, b) { return (Number(b) || 0) - (Number(a) || 0); });
          if (ids.length > 350) {
            var trimmed = {};
            ids.slice(0, 350).forEach(function(k) { trimmed[k] = intelDB.items[k]; });
            intelDB.items = trimmed;
          }
          intelDB.feed = intelDB.feed.slice(0, 50);
          ls.setItem('vp_intel_v5', JSON.stringify(intelDB));
        } catch (e) {}
      }, 600);
    }

    var listeners = { intelChange: [], marketChange: [], wlChange: [], stageLoad: [] };
    function emit(evt, arg) {
      var arr = listeners[evt] || [];
      for (var i = 0; i < arr.length; i++) {
        try { arr[i](arg); } catch (e) {}
      }
    }

    function pushIntelFeed(type, msg, id, p) {
      intelDB.feed.unshift({ t: nowTimeStr(), type: type, msg: msg, id: id || '', p: p || 0 });
      if (intelDB.feed.length > 55) intelDB.feed.pop();
      saveIntelLazy();
      emit('intelChange', 'feed');
    }

    function recordBidderAct(who, price, cardNm, isWin, isSnipe, auctionId) {
      var w = cleanWho(who);
      if (!w || (cfg.u && w.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1)) return;
      var key = w.toLowerCase();
      var b = intelDB.bidders[key] || { name: w, wins: 0, bids: 0, snipes: 0, maxP: 0, lastNm: '', ts: 0 };
      b.name = w;
      if (price > b.maxP) b.maxP = price;
      if (cardNm) b.lastNm = cardNm.slice(0, 26);
      b.ts = Date.now();
      if (isWin && auctionId) {
        var wk = auctionId + '|' + key;
        if (!intelDB.wonIds[wk]) { intelDB.wonIds[wk] = 1; b.wins++; }
      } else if (!isWin) {
        b.bids++;
      }
      if (isSnipe) b.snipes++;
      intelDB.bidders[key] = b;
      saveIntelLazy();
      emit('intelChange', 'rival');
    }

    function isSniperWho(who) {
      var w = cleanWho(who);
      if (!w) return false;
      var b = intelDB.bidders[w.toLowerCase()];
      return Boolean(b && b.snipes > 0);
    }

    var badImgs = {}, cdnBases = {}, imgPrefixes = {};
    var marketMap = {}, workers = {};
    var marketStats = { synced: false, syncing: false, active: -1, ended: -1 };
    var intelBooted = Object.keys(intelDB.items).length > 0;
    var notifiedNewItems = {};

    function recordIntelItem(id, nm, price, who, isEnded, img) {
      if (!id || !nm || /^競標商品 #|^商品 #/.test(nm)) return;
      var sid = String(id), prev = intelDB.items[sid];
      var isNewActive = intelBooted && !isEnded && !prev && marketStats.active !== 0;
      var w = cleanWho(who) || (prev ? cleanWho(prev.who) : '');
      var bestImg = (img && !badImgs[img]) ? img : (prev ? prev.img : '');
      intelDB.items[sid] = {
        id: sid, nm: nm, p: price || (prev ? prev.p : 0),
        who: w, ended: Boolean(isEnded), img: bestImg, ts: Date.now()
      };
      if (isEnded && w && price > 0) recordBidderAct(w, price, nm, true, false, sid);
      if (isNewActive) {
        var nowTs = Date.now();
        notifiedNewItems[sid] = notifiedNewItems[sid] || 0;
        var shouldNotifyNew = cfg.autoPatrol && ((nowTs - notifiedNewItems[sid]) > 10 * 60 * 1000);
        if (shouldNotifyNew) notifiedNewItems[sid] = nowTs;
        pushIntelFeed('NEW', '🆕 新卡開標：' + nm + (price ? ' ($' + fmtNum(price) + ')' : ''), sid, price);
        showToast('🚨 發現新開標：' + nm.slice(0, 15), '#d97706');
        if (shouldNotifyNew) {
          notifyNative('🆕 新商品上架開標', nm + (price ? ' · NT$ ' + fmtNum(price) : ''), true);
        }
      }
      saveIntelLazy();
      emit('intelChange', 'item');
    }

    function calcPriceStats(rawQuery, autoFromTitle, includeUnsold) {
      var allEnded = Object.keys(intelDB.items).map(function(k) { return intelDB.items[k]; }).filter(function(x) {
        return x && x.ended && x.p > 0;
      });
      var q = String(rawQuery || '').trim().toLowerCase(), matched = [];
      if (!autoFromTitle) {
        matched = allEnded.filter(function(x) {
          if (!q) return true;
          var hay = (x.nm + ' ' + x.id + ' ' + (x.who || '')).toLowerCase();
          return q.split(/\s+/).every(function(tok) { return !tok || hay.indexOf(tok) !== -1; });
        });
      } else {
        var cleanT = String(rawQuery || '').replace(/【.*?】|\[.*?\]|\(.*?\)|（.*?）|PSA\s*\d+|CGC\s*[\d.]+|BGS\s*[\d.]+|日版|美版|繁中|韓版|特典|全圖|閃卡/gi, ' ').trim();
        var tokens = (cleanT.match(/[\u4e00-\u9fa5]{2,6}|[a-zA-Z]{3,12}|\d+\/\d+/g) || []).filter(function(t) {
          return !/^(pokemon|ptcg|card|cards|promo|ex|gx|vmax|vstar)$/i.test(t);
        });
        if (tokens.length === 0) return null;
        var keyTok = tokens[0].toLowerCase();
        matched = allEnded.filter(function(x) { return (x.nm || '').toLowerCase().indexOf(keyTok) !== -1; });
      }
      matched.sort(function(a, b) { return (Number(b.id) || 0) - (Number(a.id) || 0); });
      var soldList = matched.filter(function(x) { return Boolean(cleanWho(x.who)); });
      var unsoldList = matched.filter(function(x) { return !cleanWho(x.who); });
      var displayList = includeUnsold ? matched : soldList;
      if (soldList.length === 0) {
        return { count: 0, unsoldCount: unsoldList.length, avg: 0, min: 0, max: 0, list: displayList };
      }
      var sum = 0, minP = Infinity, maxP = 0;
      soldList.forEach(function(x) {
        sum += x.p;
        if (x.p < minP) minP = x.p;
        if (x.p > maxP) maxP = x.p;
      });
      return { count: soldList.length, unsoldCount: unsoldList.length, avg: Math.round(sum / soldList.length), min: minP, max: maxP, list: displayList };
    }

    var lastNativeSvcStr = '';
    function syncNativeService(activeCnt, minSec, statusText) {
      if (!window.VP_NATIVE || typeof window.VP_NATIVE.updateSnipeService !== 'function') return;
      var secBucket = minSec <= 90 ? minSec : Math.floor(minSec / 15);
      var sig = activeCnt + '|' + secBucket + '|' + statusText;
      if (sig === lastNativeSvcStr) return;
      lastNativeSvcStr = sig;
      try { window.VP_NATIVE.updateSnipeService(activeCnt, minSec, statusText); } catch (e) {}
    }

    function notifyNative(title, msg, highPrio) {
      var tStr = String(title || '');
      var vKind = 'newitem';
      if (tStr.indexOf('被超越') !== -1 || tStr.indexOf('頂標') !== -1) vKind = 'outbid';
      else if (tStr.indexOf('倒數') !== -1) vKind = 'countdown';
      else if (tStr.indexOf('得標') !== -1) vKind = 'win';
      try { triggerVipHapticAndTone(vKind); } catch (e) {}
      if (!window.VP_NATIVE || typeof window.VP_NATIVE.notifyEvent !== 'function') return;
      try { window.VP_NATIVE.notifyEvent(tStr, String(msg || ''), Boolean(highPrio)); } catch (e) {}
    }

    function triggerVipHapticAndTone(kind) {
      var pattern = kind === 'win' ? [100, 60, 100, 60, 240] : [110, 60, 110];
      try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
    }

    function fmtSecStr(sec) {
      if (sec >= 999999) return '待同步';
      if (sec <= 0) return '已截止';
      var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      if (h > 0) return h + 'h ' + m + 'm ' + s + 's';
      if (m > 0) return m + 'm ' + s + 's';
      return s + 's';
    }

    var styleEl = d.getElementById('vp-style-el') || d.createElement('style');
    styleEl.id = 'vp-style-el';
    styleEl.textContent =
      '.vp-root,.vp-root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
      '.vp-bar{position:fixed;top:0;left:0;right:0;height:42px;z-index:2147483640;background:linear-gradient(90deg,#0f172a,#1e293b);color:#f8fafc;display:flex;align-items:center;justify-content:space-between;padding:0 10px;border-bottom:2px solid #f59e0b;box-shadow:0 3px 12px rgba(0,0,0,.65);font-size:12px;font-weight:700}' +
      '.vp-bar-left{display:flex;align-items:center;gap:6px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer;flex:1;color:#fbbf24}' +
      '.vp-panel{position:fixed;top:42px;left:0;right:0;max-height:76vh;z-index:2147483639;background:#0b0f19;color:#f1f5f9;display:flex;flex-direction:column;border-bottom:2px solid #f59e0b;box-shadow:0 12px 30px rgba(0,0,0,.88)}' +
      '.vp-panel.vp-panel-hidden{display:none}' +
      '.vp-tabs{display:flex;background:#161f33;border-bottom:1px solid #334155;padding:5px 4px 0;gap:3px}' +
      '.vp-tab{flex:1;text-align:center;padding:8px 4px;font-size:12px;font-weight:800;color:#94a3b8;border-bottom:3px solid transparent;cursor:pointer;border-radius:6px 6px 0 0}' +
      '.vp-tab.active{color:#fbbf24;background:rgba(245,158,11,.12);border-bottom-color:#f59e0b}' +
      '.vp-body{flex:1;overflow-y:auto;padding:10px}' +
      '.vp-btn{border:0;border-radius:6px;padding:6px 9px;font-size:12px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:4px}' +
      '.vp-btn-gold{background:#f59e0b;color:#000}.vp-btn-slate{background:#334155;color:#f8fafc}.vp-btn-blue{background:#2563eb;color:#fff}.vp-btn-green{background:#059669;color:#fff}.vp-btn-purple{background:#7c3aed;color:#fff}' +
      '.vp-toast{position:fixed;bottom:74px;left:50%;transform:translateX(-50%);z-index:2147483645;background:#059669;color:#fff;padding:8px 16px;border-radius:99px;font-size:13px;font-weight:700;opacity:0;transition:opacity .22s ease;pointer-events:none}';
    if (!styleEl.parentNode) d.head.appendChild(styleEl);

    var oldUi = d.getElementById('vp-ui-wrap');
    if (oldUi) oldUi.remove();

    var root = d.createElement('div');
    root.id = 'vp-ui-wrap';
    root.className = 'vp-root';

    var bar = d.createElement('div'); bar.className = 'vp-bar';
    var barLeft = d.createElement('div'); barLeft.className = 'vp-bar-left';
    barLeft.textContent = '👑 CARDSVIZLATI PRO · 戰情室已啟動';
    var barToggleBtn = d.createElement('button');
    barToggleBtn.className = 'vp-btn vp-btn-gold';
    barToggleBtn.textContent = '縮小 ▴';
    bar.append(barLeft, barToggleBtn);

    var panel = d.createElement('div'); panel.className = 'vp-panel';
    var tabsBar = d.createElement('div'); tabsBar.className = 'vp-tabs';
    var bodyWrap = d.createElement('div'); bodyWrap.className = 'vp-body';
    panel.append(tabsBar, bodyWrap);

    var toast = d.createElement('div'); toast.className = 'vp-toast';
    root.append(bar, panel, toast);
    d.body.appendChild(root);

    var toastTimer = 0;
    function showToast(msg, bg) {
      toast.textContent = msg;
      toast.style.background = bg || '#059669';
      toast.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function() { toast.style.opacity = '0'; }, 2600);
    }

    var isMini = false, activeTab = 'watch', regTabs = {};
    function switchTab(key) {
      if (!regTabs[key]) key = 'watch';
      activeTab = key;
      Array.from(tabsBar.children).forEach(function(el) {
        el.className = 'vp-tab' + (el.dataset.tabKey === key ? ' active' : '');
      });
      Array.from(bodyWrap.children).forEach(function(sec) {
        sec.style.display = (sec.dataset.secKey === key) ? 'block' : 'none';
      });
      if (regTabs[key] && regTabs[key].onShow) {
        try { regTabs[key].onShow(regTabs[key].secEl); } catch (e) {}
      }
    }

    function registerTab(key, initLabel, order, buildFn, onShowFn) {
      var tabEl = d.createElement('div');
      tabEl.className = 'vp-tab';
      tabEl.dataset.tabKey = key;
      tabEl.textContent = initLabel;
      var secEl = d.createElement('div');
      secEl.dataset.secKey = key;
      secEl.style.display = 'none';
      tabsBar.appendChild(tabEl);
      bodyWrap.appendChild(secEl);
      tabEl.onclick = function() { setMini(false); switchTab(key); };
      regTabs[key] = { key: key, tabEl: tabEl, secEl: secEl, onShow: onShowFn };
      if (buildFn) buildFn(secEl);
      if (activeTab === key) switchTab(key);
    }

    function setMini(val) {
      isMini = Boolean(val);
      panel.className = isMini ? 'vp-panel vp-panel-hidden' : 'vp-panel';
      barToggleBtn.textContent = isMini ? '展開戰情室 ▾' : '縮小 ▴';
      if (!isMini) switchTab(activeTab);
    }
    barToggleBtn.onclick = function() { setMini(!isMini); };
    barLeft.onclick = function() { setMini(!isMini); };

    registerTab('watch', '🎯 搶標(' + Object.keys(wl).length + ')', 10, function(sec) {
      sec.innerHTML =
        '<div style="background:#161f33;border:1px solid #334155;border-radius:10px;padding:12px;font-size:12.5px;line-height:1.6;color:#e2e8f0;">' +
          '<div style="color:#fbbf24;font-weight:800;margin-bottom:6px;">✅ 核心戰情室面板已成功渲染！</div>' +
          '<div>目前鎖定搶標數：<b>' + Object.keys(wl).length + '</b> 筆 ｜ 實價庫筆數：<b>' + Object.keys(intelDB.items).length + '</b> 筆</div>' +
          '<div style="color:#94a3b8;margin-top:6px;">現在可以確認面板與分頁切換是否正常；下一步我們再把完整搶標／背景監控／行情功能接回來。</div>' +
        '</div>';
    });

    registerTab('cfg', '⚙️ 設定', 99, function(sec) {
      sec.innerHTML =
        '<div style="background:#161f33;border:1px solid #334155;border-radius:10px;padding:12px;font-size:12.5px;color:#e2e8f0;">' +
          '<div style="margin-bottom:8px;">防自頂帳號：<b style="color:#fbbf24;">' + cfg.u + '</b></div>' +
          '<div>壓秒隨機加價上限：<b>+' + cfg.s + ' 元</b> ｜ 預設直出加價：<b>+$' + cfg.directStep + ' 元</b></div>' +
        '</div>';
    });

    window.VP_SHOW = function() { setMini(false); };
    syncNativeService(Object.keys(wl).length, 9999999, '👑 戰情室已啟動');
  }

  try {
    VP_CORE_BOOT();
  } catch (err) {
    try { alert('VP_CORE_BOOT ERR: ' + (err && err.message ? err.message : err)); } catch (_) {}
  }
})();
