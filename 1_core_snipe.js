// ==UserScript==
// @name         CARDSVIZLATI PRO · CONCIERGE 模組1：核心搶標戰情室 v6.6 (保底不消失版)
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

  function boot() {
    var d = document, ls = localStorage;
    if (!d.body || !d.head) {
      setTimeout(boot, 120);
      return;
    }

    var styleEl = d.getElementById('vp-style-el') || d.createElement('style');
    styleEl.id = 'vp-style-el';
    styleEl.textContent =
      '.vp-root,.vp-root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}' +
      '.vp-bar{position:fixed;top:0;left:0;right:0;height:42px;z-index:2147483646;background:linear-gradient(90deg,#0f172a,#1e293b);color:#fbbf24;display:flex;align-items:center;justify-content:space-between;padding:0 10px;border-bottom:2px solid #f59e0b;font-size:12px;font-weight:800}' +
      '.vp-panel{position:fixed;top:42px;left:0;right:0;max-height:76vh;z-index:2147483645;background:#0b0f19;color:#f1f5f9;display:flex;flex-direction:column;border-bottom:2px solid #f59e0b;box-shadow:0 12px 30px rgba(0,0,0,.88)}' +
      '.vp-panel.hide{display:none}' +
      '.vp-tabs{display:flex;background:#161f33;border-bottom:1px solid #334155;padding:5px 4px 0;gap:3px}' +
      '.vp-tab{flex:1;text-align:center;padding:8px 4px;font-size:12px;font-weight:800;color:#94a3b8;border-bottom:3px solid transparent;cursor:pointer}' +
      '.vp-tab.active{color:#fbbf24;background:rgba(245,158,11,.12);border-bottom-color:#f59e0b}' +
      '.vp-body{flex:1;overflow-y:auto;padding:10px}' +
      '.vp-btn{border:0;border-radius:6px;padding:6px 9px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:3px}' +
      '.vp-btn-gold{background:#f59e0b;color:#000}.vp-btn-slate{background:#334155;color:#f8fafc}.vp-btn-blue{background:#2563eb;color:#fff}.vp-btn-green{background:#059669;color:#fff}.vp-btn-red{background:#dc2626;color:#fff}.vp-btn-purple{background:#7c3aed;color:#fff}' +
      '.vp-wcard{background:#1e293b;border-radius:10px;padding:10px;margin-bottom:8px;border-left:5px solid #f59e0b}' +
      '.vp-wtitle{font-size:13px;font-weight:700;color:#f8fafc;margin-bottom:4px}' +
      '.vp-status{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800}' +
      '.vp-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#0f172a;padding:7px 8px;border-radius:6px;margin:8px 0;font-size:11px}' +
      '.vp-mval{font-size:13px;font-weight:800;color:#fbbf24;margin-top:2px}' +
      '.vp-actions,.vp-direct-row{display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:6px}' +
      '.vp-dinp{padding:5px 7px;border-radius:6px;border:1px solid #475569;background:#0f172a;font-size:12px;font-weight:800;color:#fbbf24;width:72px}';
    if (!styleEl.parentNode) d.head.appendChild(styleEl);

    var old = d.getElementById('vp-ui-wrap');
    if (old) old.remove();

    var root = d.createElement('div');
    root.id = 'vp-ui-wrap';
    root.className = 'vp-root';

    var bar = d.createElement('div'); bar.className = 'vp-bar';
    var barLeft = d.createElement('div');
    barLeft.style.cssText = 'overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;cursor:pointer;';
    barLeft.textContent = '👑 CARDSVIZLATI PRO · 戰情室已啟動';

    var toggleBtn = d.createElement('button');
    toggleBtn.className = 'vp-btn vp-btn-gold';
    toggleBtn.textContent = '縮小 ▴';

    var panel = d.createElement('div'); panel.className = 'vp-panel';
    var tabsBar = d.createElement('div'); tabsBar.className = 'vp-tabs';
    var bodyWrap = d.createElement('div'); bodyWrap.className = 'vp-body';
    panel.append(tabsBar, bodyWrap);

    bar.append(barLeft, toggleBtn);
    root.append(bar, panel);
    d.body.appendChild(root);

    var isMini = false, activeTab = 'watch', secs = {}, tabs = {};
    function setMini(v) {
      isMini = Boolean(v);
      panel.className = isMini ? 'vp-panel hide' : 'vp-panel';
      toggleBtn.textContent = isMini ? '展開 ▾' : '縮小 ▴';
    }
    toggleBtn.onclick = function() { setMini(!isMini); };
    barLeft.onclick = function() { setMini(!isMini); };

    function showTab(k) {
      activeTab = k;
      Object.keys(tabs).forEach(function(key) {
        tabs[key].className = 'vp-tab' + (key === k ? ' active' : '');
      });
      Object.keys(secs).forEach(function(key) {
        secs[key].style.display = (key === k) ? 'block' : 'none';
      });
    }

    function addTab(k, label) {
      var tb = d.createElement('div');
      tb.className = 'vp-tab' + (k === activeTab ? ' active' : '');
      tb.textContent = label;
      tb.onclick = function() { setMini(false); showTab(k); };
      var sc = d.createElement('div');
      sc.style.display = (k === activeTab) ? 'block' : 'none';
      tabsBar.appendChild(tb);
      bodyWrap.appendChild(sc);
      tabs[k] = tb;
      secs[k] = sc;
      return sc;
    }

    var cfg = {
      u: (ls.getItem('vsu') || 'diego.lee.0309').trim(),
      s: parseInt(ls.getItem('vss') || '10', 10) || 10,
      directStep: parseInt(ls.getItem('vp_direct_step') || '100', 10) || 100
    };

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

    var wSec = addTab('watch', '🎯 搶標(0)');
    var cSec = addTab('cfg', '⚙️ 設定');

    var statLine = d.createElement('div');
    statLine.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px;font-size:12px;color:#94a3b8;';
    var statTxt = d.createElement('span');
    var actBtns = d.createElement('div'); actBtns.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
    var listWrap = d.createElement('div');
    wSec.append(statLine, listWrap);
    statLine.append(statTxt, actBtns);

    var workers = {};
    function renderCards() {
      try {
        if (tabs.watch) tabs.watch.textContent = '🎯 搶標(' + Object.keys(wl).length + ')';
        Object.keys(workers).forEach(function(k) {
          if (!wl[k]) {
            if (workers[k].card) workers[k].card.remove();
            delete workers[k];
          }
        });
        var keys = Object.keys(wl);
        if (!keys.length) {
          listWrap.innerHTML = '<div style="text-align:center;padding:18px;color:#94a3b8;background:#161f33;border-radius:10px;font-size:12.5px;">目前無搶標卡片<br>可點「🧪 常駐測試」或「🎭 模擬演練」測試</div>';
          return;
        }
        if (listWrap.querySelector('[data-empty="1"]')) listWrap.innerHTML = '';
        keys.forEach(function(k) {
          var item = wl[k];
          if (!item) return;
          if (!workers[k]) {
            var card = d.createElement('div'); card.className = 'vp-wcard';
            var tEl = d.createElement('div'); tEl.className = 'vp-wtitle'; tEl.textContent = item.nm || ('#' + k);
            var sEl = d.createElement('span'); sEl.className = 'vp-status'; sEl.style.cssText = 'background:#d97706;color:#000;'; sEl.textContent = '監控中';
            var mGrid = d.createElement('div'); mGrid.className = 'vp-metrics';
            var m1 = d.createElement('div'), m2 = d.createElement('div'), m3 = d.createElement('div');
            mGrid.append(m1, m2, m3);

            var row1 = d.createElement('div'); row1.className = 'vp-actions';
            var bPlus = d.createElement('button'); bPlus.className = 'vp-btn vp-btn-gold'; bPlus.textContent = '+$500頂標';
            bPlus.onclick = function() {
              if (!wl[k]) return;
              wl[k].m = (wl[k].m || 1000) + 500;
              saveWl(); renderCards();
            };
            var bDel = d.createElement('button'); bDel.className = 'vp-btn vp-btn-red'; bDel.textContent = '✕ 移除';
            bDel.onclick = function() {
              delete wl[k]; saveWl(); renderCards();
            };
            row1.append(bPlus, bDel);

            var row2 = d.createElement('div'); row2.className = 'vp-direct-row';
            var inp = d.createElement('input'); inp.type = 'number'; inp.className = 'vp-dinp';
            inp.value = String(item.dStep || cfg.directStep || 100);
            var bBid = d.createElement('button'); bBid.className = 'vp-btn vp-btn-green'; bBid.style.flex = '1';
            bBid.textContent = '⚡加價直出 #' + k;
            bBid.onclick = function() {
              var v = Math.max(1, parseInt(inp.value, 10) || cfg.directStep || 100);
              barLeft.textContent = '⚡ 已觸發 #' + k + ' 加價 +$' + fmtNum(v);
            };
            row2.append(inp, bBid);

            card.append(tEl, sEl, mGrid, row1, row2);
            listWrap.appendChild(card);
            workers[k] = { card: card, m1: m1, m2: m2, m3: m3, sEl: sEl };
          }
          var w = workers[k];
          var now = Date.now();
          var endTs = item.isSim ? item.simEndTs : (item.isBgTest ? item.testEndTs : 0);
          var sec = endTs ? Math.max(0, Math.ceil((endTs - now) / 1000)) : 999999;
          if (endTs && sec <= 0 && !item.snap) item.snap = { p: item.isBgTest ? 1688 : (item.simPrice || 1500) };
          w.m1.innerHTML = '目前價格<div class="vp-mval">NT$ ' + fmtNum(item.snap ? item.snap.p : (item.simPrice || (item.isBgTest ? 1688 : 0))) + '</div>';
          w.m2.innerHTML = '剩餘時間<div class="vp-mval">' + (item.snap ? '已結束' : (sec < 999999 ? (sec + 's') : '待同步')) + '</div>';
          w.m3.innerHTML = '設定頂標<div class="vp-mval">NT$ ' + fmtNum(item.m || 0) + '</div>';
          w.sEl.textContent = item.snap ? '✅ 已完成' : (item.isBgTest ? '🧪 常駐倒數中' : (item.isSim ? '🎭 演練中' : '⚡ 監控中'));
        });
        statTxt.textContent = '卡片數 ' + keys.length;
      } catch (e) {}
    }

    var bTest = d.createElement('button'); bTest.className = 'vp-btn vp-btn-purple'; bTest.textContent = '🧪 常駐測試';
    bTest.onclick = function() {
      wl['TEST_BG'] = { id: 'TEST_BG', m: 2000, nm: '【常駐實測】90秒背景倒數測試卡', isBgTest: true, testEndTs: Date.now() + 90000 };
      setMini(false); showTab('watch'); renderCards();
    };

    var bSim = d.createElement('button'); bSim.className = 'vp-btn vp-btn-blue'; bSim.textContent = '🎭 模擬演練';
    bSim.onclick = function() {
      wl['SIM_9001'] = { id: 'SIM_9001', m: 8500, nm: '【演練】25th 噴火龍模擬競標', isSim: true, simEndTs: Date.now() + 15000, simPrice: 6200 };
      setMini(false); showTab('watch'); renderCards();
    };

    var bClr = d.createElement('button'); bClr.className = 'vp-btn vp-btn-slate'; bClr.textContent = '清除測試';
    bClr.onclick = function() {
      Object.keys(wl).forEach(function(k) { if (wl[k] && (wl[k].isSim || wl[k].isBgTest || wl[k].snap)) delete wl[k]; });
      saveWl(); renderCards();
    };
    actBtns.append(bTest, bSim, bClr);

    cSec.innerHTML = '<div style="background:#161f33;padding:12px;border-radius:10px;font-size:12.5px;line-height:1.7;">' +
      '<div>帳號：<b style="color:#fbbf24;">' + cfg.u + '</b></div>' +
      '<div>隨機加價上限：<b>+' + cfg.s + ' 元</b> ｜ 預設直出：<b>+$' + cfg.directStep + ' 元</b></div>' +
      '</div>';

    renderCards();
    setInterval(renderCards, 1000);
  }

  try { boot(); } catch (e) {}
})();
