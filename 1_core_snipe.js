// ==UserScript==
// @name         CARDSVIZLATI PRO · CONCIERGE 模組1：核心搶標戰情室 v6.6 (第一批穩定整合版)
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
    try {
      var savedIntel = JSON.parse(ls.getItem('vp_intel_v5') || 'null');
      if (savedIntel && typeof savedIntel === 'object') {
        intelDB.items = savedIntel.items || {};
        intelDB.bidders = savedIntel.bidders || {};
        intelDB.wonIds = savedIntel.wonIds || {};
        intelDB.feed = Array.isArray(savedIntel.feed) ? savedIntel.feed.slice(0, 50) : [];
      }
    } catch (e) {}

    var listeners = { intelChange: [], marketChange: [], wlChange: [], stageLoad: [] };
    function emit(evt, arg) {
      var arr = listeners[evt] || [];
      for (var i = 0; i < arr.length; i++) {
        try { arr[i](arg); } catch (e) {}
      }
    }

    var badImgs = {}, marketMap = {}, workers = {}, directBidState = {};

    function triggerVipHapticAndTone(kind) {
      var pattern = kind === 'win' ? [100, 60, 100, 60, 240] : [120, 60, 120];
      try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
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
      '.vp-btn{border:0;border-radius:6px;padding:6px 9px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:3px}' +
      '.vp-btn-gold{background:#f59e0b;color:#000}.vp-btn-slate{background:#334155;color:#f8fafc}.vp-btn-blue{background:#2563eb;color:#fff}.vp-btn-green{background:#059669;color:#fff}.vp-btn-red{background:#dc2626;color:#fff}.vp-btn-purple{background:#7c3aed;color:#fff}' +
      '.vp-wcard{background:#1e293b;border-radius:10px;padding:10px;margin-bottom:8px;border-left:5px solid #f59e0b;box-shadow:0 2px 6px rgba(0,0,0,.35)}' +
      '.vp-wtitle{font-size:13px;font-weight:700;color:#f8fafc;line-height:1.3;margin-bottom:3px;word-break:break-all}' +
      '.vp-status{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800}' +
      '.vp-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#0f172a;padding:7px 8px;border-radius:6px;margin:8px 0;font-size:11px}' +
      '.vp-mval{font-size:13px;font-weight:800;color:#fbbf24;margin-top:2px}' +
      '.vp-actions{display:flex;gap:5px;flex-wrap:wrap}' +
      '.vp-direct-row{display:flex;gap:5px;align-items:center;margin-top:7px;padding-top:7px;border-top:1px dashed #334155}' +
      '.vp-dinp{padding:5px 7px;border-radius:6px;border:1px solid #475569;background:#0f172a;font-size:12px;font-weight:800;outline:none}' +
      '.vp-modal-bg{position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.78);display:none;align-items:center;justify-content:center;padding:16px}' +
      '.vp-modal{width:100%;max-width:390px;max-height:88vh;overflow-y:auto;background:#1e293b;border:2px solid #f59e0b;border-radius:14px;padding:16px;color:#f8fafc}' +
      '.vp-inp{width:100%;padding:10px 12px;font-size:16px;font-weight:800;border-radius:8px;border:1px solid #64748b;background:#0f172a;color:#fbbf24;outline:none}' +
      '.vp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}' +
      '.vp-chip{padding:5px 9px;border-radius:6px;background:#334155;color:#e2e8f0;font-size:12px;font-weight:700;border:1px solid #475569;cursor:pointer}' +
      '.vp-chip.sel{background:#f59e0b;color:#000;border-color:#f59e0b}' +
      '.vp-toast{position:fixed;bottom:74px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#059669;color:#fff;padding:8px 16px;border-radius:99px;font-size:13px;font-weight:700;opacity:0;transition:opacity .22s ease;pointer-events:none}';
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
    var modalBg = d.createElement('div'); modalBg.className = 'vp-modal-bg';
    modalBg.onclick = function(e) { if (e.target === modalBg) modalBg.style.display = 'none'; };

    root.append(bar, panel, modalBg, toast);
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
      if (regTabs[key]) {
        regTabs[key].onShow = onShowFn || regTabs[key].onShow;
        if (buildFn) buildFn(regTabs[key].secEl);
        return regTabs[key];
      }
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
      regTabs[key] = {
        key: key, tabEl: tabEl, secEl: secEl, onShow: onShowFn,
        setLabel: function(txt) { if (tabEl.textContent !== txt) tabEl.textContent = txt; }
      };
      if (buildFn) buildFn(secEl);
      if (activeTab === key) switchTab(key);
      return regTabs[key];
    }

    function setMini(val) {
      isMini = Boolean(val);
      panel.className = isMini ? 'vp-panel vp-panel-hidden' : 'vp-panel';
      barToggleBtn.textContent = isMini ? '展開戰情室 ▾' : '縮小 ▴';
      if (!isMini) switchTab(activeTab);
    }
    barToggleBtn.onclick = function() { setMini(!isMini); };
    barLeft.onclick = function() { setMini(!isMini); };

    function getDirectStep(k) {
      var st = directBidState[k];
      if (st && st.addStep > 0) return st.addStep;
      if (wl[k] && wl[k].dStep > 0) return wl[k].dStep;
      return cfg.directStep || 100;
    }

    function openBidModal(id, nm, img, curPrice) {
      var sid = String(id), exist = wl[sid];
      var cardTitle = nm || (exist && exist.nm) || ('商品 #' + sid);
      var baseP = Number(curPrice) || 0;
      var initBid = exist ? exist.m : (baseP > 0 ? baseP + 500 : 1000);
      var initAuto = exist ? exist.auto !== false : true;
      var initPrio = Boolean(exist && exist.prio);
      var initStep = (exist && exist.s) ? exist.s : 0;

      modalBg.innerHTML = '';
      var box = d.createElement('div'); box.className = 'vp-modal';
      var hdr = d.createElement('div'); hdr.style.cssText = 'margin-bottom:10px;';
      hdr.innerHTML = '<div style="font-size:14px;font-weight:800;color:#fff;margin-bottom:3px;">' + cardTitle + '</div>' +
        '<div style="font-size:12px;color:#fbbf24;">' + (baseP > 0 ? '目前價格：NT$ ' + fmtNum(baseP) : '商品編號：#' + sid) + '</div>';

      var modeRow = d.createElement('div'); modeRow.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';
      var mAutoBtn = d.createElement('button'), mWatchBtn = d.createElement('button'), mPrioBtn = d.createElement('button'), bidSection = d.createElement('div');
      function syncModeUI() {
        mAutoBtn.className = 'vp-btn ' + (initAuto ? 'vp-btn-gold' : 'vp-btn-slate'); mAutoBtn.style.flex = '1'; mAutoBtn.textContent = '⚡ 自動搶標';
        mWatchBtn.className = 'vp-btn ' + (!initAuto ? 'vp-btn-blue' : 'vp-btn-slate'); mWatchBtn.style.flex = '1'; mWatchBtn.textContent = '👁️ 純看盤';
        mPrioBtn.className = 'vp-btn ' + (initPrio ? 'vp-btn-purple' : 'vp-btn-slate'); mPrioBtn.textContent = initPrio ? '⭐ 優先保送' : '☆ 一般順位';
        bidSection.style.opacity = initAuto ? '1' : '0.45';
      }
      mAutoBtn.onclick = function() { initAuto = true; syncModeUI(); };
      mWatchBtn.onclick = function() { initAuto = false; syncModeUI(); };
      mPrioBtn.onclick = function() { initPrio = !initPrio; syncModeUI(); };
      modeRow.append(mAutoBtn, mWatchBtn, mPrioBtn);

      var lbl = d.createElement('div'); lbl.style.cssText = 'font-size:12px;color:#cbd5e1;margin-bottom:5px;font-weight:700;';
      lbl.textContent = '最高頂標預算上限 (NT$)：';
      var inp = d.createElement('input'); inp.type = 'number'; inp.inputMode = 'numeric'; inp.className = 'vp-inp'; inp.value = String(initBid);

      var chips = d.createElement('div'); chips.className = 'vp-chips';
      [100, 300, 500, 1000, 3000].forEach(function(addV) {
        var c = d.createElement('span'); c.className = 'vp-chip'; c.textContent = '+' + fmtNum(addV);
        c.onclick = function() { inp.value = String((parseInt(inp.value, 10) || baseP || 0) + addV); };
        chips.appendChild(c);
      });

      var stepLbl = d.createElement('div'); stepLbl.style.cssText = 'font-size:12px;color:#cbd5e1;margin:10px 0 5px;font-weight:700;';
      stepLbl.textContent = '隨機加價尾數幅度：';
      var stepChips = d.createElement('div'); stepChips.className = 'vp-chips';
      [{ v: 0, t: '預設(1~' + cfg.s + ')' }, { v: 5, t: '1~5' }, { v: 10, t: '1~10' }, { v: 30, t: '1~30' }, { v: 50, t: '1~50' }].forEach(function(opt) {
        var sc = d.createElement('span'); sc.className = 'vp-chip' + (initStep === opt.v ? ' sel' : ''); sc.textContent = opt.t;
        sc.onclick = function() {
          initStep = opt.v;
          Array.from(stepChips.children).forEach(function(el) { el.className = 'vp-chip'; });
          sc.className = 'vp-chip sel';
        };
        stepChips.appendChild(sc);
      });

      bidSection.append(lbl, inp, chips, stepLbl, stepChips);
      syncModeUI();

      var foot = d.createElement('div'); foot.style.cssText = 'display:flex;gap:8px;margin-top:14px;';
      var btnCancel = d.createElement('button'); btnCancel.className = 'vp-btn vp-btn-slate'; btnCancel.style.padding = '11px 14px'; btnCancel.textContent = '取消';
      btnCancel.onclick = function() { modalBg.style.display = 'none'; };

      var btnSave = d.createElement('button'); btnSave.className = 'vp-btn vp-btn-gold'; btnSave.style.cssText = 'flex:1;padding:11px;font-size:14px;';
      btnSave.textContent = '🎯 鎖定搶標任務';
      btnSave.onclick = function() {
        var mVal = parseInt(inp.value, 10) || 0;
        if (initAuto && mVal <= 0) { showToast('請輸入大於 0 的頂標金額！', '#dc2626'); return; }
        wl[sid] = {
          id: sid, m: mVal || 999999, nm: cardTitle, img: img || '',
          s: initStep, dStep: exist ? exist.dStep : 0, auto: initAuto, prio: initPrio, snap: null
        };
        saveWl(); syncWorkers(); emit('wlChange');
        modalBg.style.display = 'none';
        switchTab('watch');
        showToast(initAuto ? ('✅ 已鎖定頂標 $' + fmtNum(mVal)) : '👁️ 已加入純看盤監控！');
      };

      foot.append(btnCancel);
      if (exist) {
        var btnDel = d.createElement('button'); btnDel.className = 'vp-btn vp-btn-red'; btnDel.style.padding = '11px 12px'; btnDel.textContent = '移除';
        btnDel.onclick = function() {
          delete wl[sid]; saveWl(); syncWorkers(); emit('wlChange');
          modalBg.style.display = 'none'; showToast('已移除該商品監控', '#475569');
        };
        foot.appendChild(btnDel);
      }
      foot.appendChild(btnSave);
      box.append(hdr, modeRow, bidSection, foot);
      modalBg.appendChild(box); modalBg.style.display = 'flex';
    }

    function startBgKeepAliveTest() {
      var tid = 'TEST_BG';
      wl[tid] = {
        id: tid, m: 2000, nm: '【常駐與鎖屏實測】90秒背景防休眠測試卡',
        img: '', s: 0, auto: false, prio: true, snap: null,
        isBgTest: true, testEndTs: Date.now() + 90000
      };
      setMini(false);
      switchTab('watch');
      syncWorkers();
      showToast('🧪 90秒常駐實測啟動！請下拉看通知欄，並鎖屏測試讀秒', '#7c3aed');
      notifyNative('🧪 背景常駐實測已啟動 (90秒)', '90 秒倒數歸零時將發出通知與震動！', false);
    }

    function runVipSimulationDrill() {
      var sampleCards = [
        { id: 'SIM_9001', nm: '【演練】25th 噴火龍 PSA 10 模擬競標', m: 8500, prio: true, secOffset: 15000, price: 6200, who: 'snipe_master_88' },
        { id: 'SIM_9002', nm: '【演練】閃耀鯉魚王 日版 模擬競標', m: 3200, prio: false, secOffset: 17000, price: 2150, who: 'steady_bidder' }
      ];
      sampleCards.forEach(function(sc) {
        wl[sc.id] = {
          id: sc.id, m: sc.m, nm: sc.nm, img: '', s: cfg.s,
          auto: true, prio: sc.prio, snap: null, isSim: true,
          simEndTs: Date.now() + sc.secOffset, simPrice: sc.price, simWho: sc.who
        };
      });
      setMini(false);
      switchTab('watch');
      syncWorkers();
      showToast('🎭 已啟動模擬演練（約 15 秒後結標）！', '#7c3aed');
    }

    var watchStats = d.createElement('span');
    var watchEmpty = d.createElement('div');
    var watchList = d.createElement('div');

    function updateWatchBadge() {
      if (regTabs.watch) regTabs.watch.setLabel('🎯 搶標(' + Object.keys(wl).length + ')');
    }

    function syncWorkers() {
      Object.keys(workers).forEach(function(k) {
        if (!wl[k]) {
          if (workers[k] && workers[k].card) workers[k].card.remove();
          delete workers[k];
        }
      });
      var keys = Object.keys(wl);
      watchEmpty.style.display = keys.length === 0 ? 'block' : 'none';

      keys.forEach(function(k) {
        var item = wl[k], w = workers[k];
        if (!w) {
          var card = d.createElement('div'); card.className = 'vp-wcard';
          var titleEl = d.createElement('div'); titleEl.className = 'vp-wtitle'; titleEl.textContent = item.nm;
          var statusEl = d.createElement('span'); statusEl.className = 'vp-status'; statusEl.textContent = '待命監控中';

          var metrics = d.createElement('div'); metrics.className = 'vp-metrics';
          var mPrice = d.createElement('div'), mCd = d.createElement('div'), mTarget = d.createElement('div');
          metrics.append(mPrice, mCd, mTarget);

          var actRow = d.createElement('div'); actRow.className = 'vp-actions';
          var bEdit = d.createElement('button'); bEdit.className = 'vp-btn vp-btn-gold'; bEdit.textContent = '✏️頂標';
          bEdit.onclick = function() { if (wl[k]) openBidModal(k, wl[k].nm, wl[k].img, 0); };

          var bPlus = d.createElement('button'); bPlus.className = 'vp-btn vp-btn-slate'; bPlus.textContent = '+$500';
          bPlus.onclick = function() {
            if (!wl[k]) return;
            wl[k].m = (wl[k].m || 0) + 500;
            saveWl();
            showToast('⚡ 已加碼頂標至 $' + fmtNum(wl[k].m));
          };

          var bDel = d.createElement('button'); bDel.className = 'vp-btn vp-btn-red'; bDel.textContent = '✕ 移除';
          bDel.onclick = function() {
            delete wl[k]; saveWl(); syncWorkers(); emit('wlChange');
          };

          actRow.append(bEdit, bPlus, bDel);

          var directRow = d.createElement('div'); directRow.className = 'vp-direct-row';
          var dStepInp = d.createElement('input');
          dStepInp.type = 'number'; dStepInp.inputMode = 'numeric'; dStepInp.className = 'vp-dinp';
          dStepInp.value = String(getDirectStep(k));
          dStepInp.style.cssText = 'width:68px;color:#fbbf24;';

          var bDirectAdd = d.createElement('button');
          bDirectAdd.className = 'vp-btn vp-btn-green';
          bDirectAdd.style.flex = '1';
          bDirectAdd.textContent = '⚡+$' + fmtNum(getDirectStep(k)) + '直出';
          bDirectAdd.onclick = function() {
            var addV = Math.max(1, parseInt(dStepInp.value, 10) || getDirectStep(k));
            showToast('⚡ 已準備加價 +$' + fmtNum(addV) + ' 出價 #' + k);
          };

          directRow.append(dStepInp, bDirectAdd);
          card.append(titleEl, statusEl, metrics, actRow, directRow);
          watchList.appendChild(card);

          workers[k] = {
            id: k, card: card, titleEl: titleEl, statusEl: statusEl,
            mPrice: mPrice, mCd: mCd, mTarget: mTarget, dStepInp: dStepInp, bDirectAdd: bDirectAdd,
            sec: 9999999, ended: Boolean(item.snap), cacheKey: ''
          };
        }
      });
      updateWatchBadge();
    }

    registerTab('watch', '🎯 搶標(0)', 10, function(sec) {
      var hdr = d.createElement('div');
      hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:12px;color:#94a3b8;gap:4px;flex-wrap:wrap;';
      var acts = d.createElement('div'); acts.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';

      var btnBgTest = d.createElement('button');
      btnBgTest.className = 'vp-btn vp-btn-purple';
      btnBgTest.textContent = '🧪 常駐測試';
      btnBgTest.onclick = startBgKeepAliveTest;

      var btnSim = d.createElement('button');
      btnSim.className = 'vp-btn vp-btn-blue';
      btnSim.textContent = '🎭 模擬演練';
      btnSim.onclick = runVipSimulationDrill;

      var btnAddId = d.createElement('button');
      btnAddId.className = 'vp-btn vp-btn-gold';
      btnAddId.textContent = '+ 編號';
      btnAddId.onclick = function() {
        var raw = prompt('請貼上商品網址或競標編號：');
        if (!raw) return;
        var m = raw.trim().match(/(\d+)\s*$/);
        if (m) openBidModal(m[1], '', '', 0);
        else showToast('找不到有效的數字編號', '#dc2626');
      };

      var btnClearEnd = d.createElement('button');
      btnClearEnd.className = 'vp-btn vp-btn-slate';
      btnClearEnd.textContent = '清結標';
      btnClearEnd.onclick = function() {
        var removed = 0;
        Object.keys(wl).forEach(function(k) {
          if (wl[k].snap || wl[k].isSim || wl[k].isBgTest) { delete wl[k]; removed++; }
        });
        saveWl(); syncWorkers(); emit('wlChange');
        showToast('已清除 ' + removed + ' 筆測試/結標卡', '#475569');
      };

      acts.append(btnBgTest, btnSim, btnAddId, btnClearEnd);
      hdr.append(watchStats, acts);

      watchEmpty.style.cssText = 'text-align:center;padding:20px 12px;color:#94a3b8;font-size:12.5px;line-height:1.7;background:#161f33;border-radius:10px;';
      watchEmpty.innerHTML = '尚未鎖定任何搶標卡片<br>可點上方<b>「🧪 常駐測試」</b>、<b>「🎭 模擬演練」</b>或<b>「+ 編號」</b>測試。';
      sec.append(hdr, watchEmpty, watchList);
    }, updateWatchBadge);

    registerTab('cfg', '⚙️ 設定', 99, function(sec) {
      sec.innerHTML =
        '<div style="background:#161f33;border:1px solid #334155;border-radius:10px;padding:12px;font-size:12.5px;color:#e2e8f0;line-height:1.7;">' +
          '<div>防自頂帳號：<b style="color:#fbbf24;">' + cfg.u + '</b></div>' +
          '<div>壓秒隨機加價上限：<b>+' + cfg.s + ' 元</b> ｜ 預設直出加價：<b>+$' + cfg.directStep + ' 元</b></div>' +
        '</div>';
    });

    function coreTick() {
      try {
        var now = Date.now();
        var keys = Object.keys(workers);
        var activeCnt = 0, minSec = 9999999, minCdStr = '';

        for (var i = 0; i < keys.length; i++) {
          var k = keys[i], o = workers[k], item = wl[k];
          if (!o || !item) continue;

          if ((item.isSim || item.isBgTest) && !item.snap) {
            var endTs = item.isSim ? (item.simEndTs || 0) : (item.testEndTs || 0);
            var remSec = Math.max(0, Math.ceil((endTs - now) / 1000));
            o.sec = remSec;
            if (remSec <= 0) {
              o.ended = true;
              item.snap = { p: item.isBgTest ? 1688 : (item.simPrice || 1500), who: cfg.u };
              notifyNative(item.isBgTest ? '🎉 背景常駐實測通過！' : '🎉 模擬演練結束！', item.nm, true);
              showToast('✅ ' + item.nm + ' 倒數完成！');
            } else {
              activeCnt++;
              if (remSec < minSec) { minSec = remSec; minCdStr = remSec + 's'; }
              var ckRun = 'RUN|' + remSec + '|' + item.m;
              if (o.cacheKey !== ckRun) {
                o.cacheKey = ckRun;
                o.statusEl.style.background = '#7c3aed';
                o.statusEl.style.color = '#fff';
                o.statusEl.textContent = item.isBgTest ? '🧪 常駐倒數中（可鎖屏測試）' : '🎭 模擬演練進行中';
                o.mPrice.innerHTML = '目前價格<div class="vp-mval">NT$ ' + fmtNum(item.isBgTest ? 1688 : (item.simPrice || 0)) + '</div>';
                o.mCd.innerHTML = '剩餘時間<div class="vp-mval" style="color:#4ade80;">' + remSec + 's</div>';
                o.mTarget.innerHTML = '設定頂標<div class="vp-mval">NT$ ' + fmtNum(item.m) + '</div>';
              }
              continue;
            }
          }

          if (item.snap) {
            var ckSnap = 'SNAP|' + item.snap.p + '|' + item.m;
            if (o.cacheKey !== ckSnap) {
              o.cacheKey = ckSnap;
              o.statusEl.style.background = '#059669';
              o.statusEl.style.color = '#fff';
              o.statusEl.textContent = '✅ 已完成 / 已結標';
              o.m
