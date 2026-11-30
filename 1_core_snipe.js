// ==UserScript==
// @name         CARDSVIZLATI PRO · CONCIERGE 模組1：核心搶標戰情室 v6.6 (頂級會員尊榮禮賓介面＋三段式呼吸層級＋指尖熱區＋一鍵聚焦版)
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
    if ((window.__vpCoreVer || 0) >= 6.6) {
      if (window.VP_SHOW) window.VP_SHOW();
      return;
    }
    window.__vpCoreVer = 6.6;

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

    (function sanitizeIntelBoot() {
      var dirty = false;
      Object.keys(intelDB.bidders).forEach(function(k) {
        var b = intelDB.bidders[k];
        if (!b || !cleanWho(b.name) || !cleanWho(k)) { delete intelDB.bidders[k]; dirty = true; }
      });
      Object.keys(intelDB.items).forEach(function(id) {
        var it = intelDB.items[id];
        if (!it) return;
        var cw = cleanWho(it.who);
        if (it.who !== cw) { it.who = cw; dirty = true; }
      });
      if (dirty) { try { ls.setItem('vp_intel_v5', JSON.stringify(intelDB)); } catch (e) {} }
    })();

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
      try {
        var freshRaw = ls.getItem('vp_intel_v5');
        if (freshRaw) {
          var freshObj = JSON.parse(freshRaw);
          if (freshObj && freshObj.items) {
            Object.keys(freshObj.items).forEach(function(id) {
              var fi = freshObj.items[id];
              if (fi && fi.who && (!intelDB.items[id] || intelDB.items[id].who !== fi.who)) {
                intelDB.items[id] = Object.assign(intelDB.items[id] || {}, fi);
              }
            });
          }
        }
      } catch (e) {}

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

    // 原生 Android WebView 橋接器（倒數 90 秒內每秒即時更新通知列秒數）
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
      triggerVipHapticAndTone(vKind);
      if (!window.VP_NATIVE || typeof window.VP_NATIVE.notifyEvent !== 'function') return;
      try { window.VP_NATIVE.notifyEvent(tStr, String(msg || ''), Boolean(highPrio)); } catch (e) {}
    }

    function recordCdnOrigin(u) {
      if (!u || typeof u !== 'string') return;
      var m = u.match(/^(https?:\/\/[^/]+)/i);
      if (m && m[1] !== location.origin && !/google|gstatic|facebook|line/i.test(m[1])) cdnBases[m[1]] = 1;
      var pm = u.match(/^(https?:\/\/[^?#]+\/)/i);
      if (pm && !/logo|avatar|icon/i.test(u)) imgPrefixes[pm[1]] = 1;
    }

    function resolveImg(raw) {
      if (!raw) return '';
      if (Array.isArray(raw)) {
        for (var i = 0; i < raw.length; i++) { var r = resolveImg(raw[i]); if (r) return r; }
        return '';
      }
      if (typeof raw === 'object') {
        var ks = ['url', 'imageUrl', 'image_url', 'fileUrl', 'file_url', 'src', 'path', 'original', 'thumbnail', 'cover', 'publicUrl'];
        for (var j = 0; j < ks.length; j++) { if (raw[ks[j]]) { var r2 = resolveImg(raw[ks[j]]); if (r2) return r2; } }
        return '';
      }
      if (typeof raw !== 'string') return '';
      var s = raw.trim().replace(/\\+/g, '/');
      if (!s || /^(null|undefined|\[\]|\{\}|none|false)$/i.test(s)) return '';
      if (s.charAt(0) === '[' || s.charAt(0) === '{' || s.charAt(0) === '"') {
        try { return resolveImg(JSON.parse(s)); } catch (e) { return ''; }
      }
      if (/^https?:\/\//i.test(s) && s.indexOf(',http') !== -1) s = s.split(',')[0].trim();
      var gd = s.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i);
      if (gd) return 'https://lh3.googleusercontent.com/d/' + gd[1];
      if (/^(https?:\/\/|data:image\/|blob:)/i.test(s)) return s;
      if (s.indexOf('//') === 0) return 'https:' + s;
      if (s.charAt(0) === '/') return s;
      return s.indexOf('/') !== -1 ? ('/' + s) : ('/uploads/' + s);
    }

    function createThumbBox(sizePx) {
      var sz = sizePx || 44, box = d.createElement('div');
      box.className = 'vp-tbox'; box.style.width = sz + 'px'; box.style.height = sz + 'px';
      var img = d.createElement('img'); img.className = 'vp-timg';
      img.decoding = 'async'; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
      box.appendChild(img);
      return { box: box, img: img };
    }

    function setThumbSrc(imgEl, rawUrl, stateObj) {
      if (!imgEl) return;
      var url = resolveImg(rawUrl);
      if (!url || badImgs[url]) { if (!stateObj || !stateObj.imgOk) imgEl.style.opacity = '0'; return; }
      if (imgEl.dataset.vpOrig === url) return;
      imgEl.dataset.vpOrig = url; imgEl.dataset.vpStep = '0'; imgEl.style.opacity = '0';

      imgEl.onload = function() {
        if ((this.naturalWidth || 0) > 1 || url.indexOf('data:image/') === 0) {
          this.style.opacity = '1';
          recordCdnOrigin(this.currentSrc || this.src);
          if (stateObj) stateObj.imgOk = true;
        }
      };
      imgEl.onerror = function() {
        var orig = this.dataset.vpOrig || '', step = parseInt(this.dataset.vpStep || '0', 10);
        var fn = orig.split('?')[0].split('/').pop() || '';
        if (orig.charAt(0) === '/' && fn) {
          var alts = ['/api/uploads/' + fn, '/objects/uploads/' + fn, '/images/' + fn];
          var pfx = Object.keys(imgPrefixes);
          if (pfx.length > 0) alts.unshift(pfx[0] + fn);
          var bases = Object.keys(cdnBases);
          if (bases.length > 0) alts.unshift(bases[0] + orig);
          if (step < alts.length) {
            this.dataset.vpStep = String(step + 1);
            if (alts[step] !== this.src) { this.src = alts[step]; return; }
          }
        }
        if (orig) badImgs[orig] = 1;
        this.style.opacity = '0';
        if (stateObj) stateObj.imgOk = false;
      };
      imgEl.src = url;
    }

    function findProductImg(doc) {
      if (!doc) return '';
      var imgs = Array.from(doc.querySelectorAll('img')).filter(function(x) {
        if (x.closest('.vp-root') || x.closest('nav') || x.closest('header')) return false;
        var s = x.currentSrc || x.getAttribute('src') || x.src || '';
        if (!s || /^data:image\/svg/i.test(s) || /logo|avatar|icon|badge/i.test(s)) return false;
        var w = x.naturalWidth || x.width || x.clientWidth || 0;
        return w === 0 || w >= 55;
      });
      imgs.sort(function(a, b) {
        return ((b.naturalWidth || b.width || 0) * (b.naturalHeight || b.height || 0)) -
               ((a.naturalWidth || a.width || 0) * (a.naturalHeight || a.height || 0));
      });
      var best = imgs[0], res = best ? (best.currentSrc || best.getAttribute('src') || best.src || '') : '';
      if (res) recordCdnOrigin(res);
      return res;
    }

    function extractPrice(str) {
      if (!str) return 0;
      var m = String(str).match(/(?:NT\$\s*([\d,]+(?:\.\d+)?)|\$\s*([\d,]+(?:\.\d+)?)\s*NT|\$\s*([\d,]+(?:\.\d+)?))/i);
      var raw = m ? (m[1] || m[2] || m[3] || '') : '';
      var val = parseFloat(raw.replace(/,/g, ''));
      return val > 0 ? Math.ceil(val) : 0;
    }

    function extractWinnerFromTxt(txt) {
      if (!txt) return '';
      var m = String(txt).match(/(?:得標者|目前最高出價者|最高出價者)[：:\s]*([^\n\r$]+)/);
      return m ? cleanWho(m[1]) : '';
    }

    function parseSec(cd) {
      if (!cd || cd === '已截止' || !/\d+\s*[dhms]/i.test(cd)) return 9999999;
      var d0 = parseInt((cd.match(/(\d+)\s*d/i) || [0, 0])[1], 10) * 86400;
      var h = parseInt((cd.match(/(\d+)\s*h/i) || [0, 0])[1], 10) * 3600;
      var m = parseInt((cd.match(/(\d+)\s*m/i) || [0, 0])[1], 10) * 60;
      var s = parseInt((cd.match(/(\d+)\s*s/i) || [0, 0])[1], 10);
      return d0 + h + m + s;
    }

    function fmtSecStr(sec) {
      if (sec >= 999999) return '待同步';
      if (sec <= 0) return '已截止';
      var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
      if (h > 0) return h + 'h ' + m + 'm ' + s + 's';
      if (m > 0) return m + 'm ' + s + 's';
      return s + 's';
    }

    var waveShots = {}, nextAllowedShotTs = 0, snipeQuietActive = false;
    function evalWaveGuard(k, mySec) {
      if (waveShots[k]) {
        var myOrder = Object.keys(waveShots).sort(function(a, b) { return waveShots[a] - waveShots[b]; }).indexOf(k);
        return { blocked: false, slotIdx: Math.max(0, myOrder), peersCnt: 1 };
      }
      var usedCnt = Object.keys(waveShots).length;
      var peers = Object.keys(workers).filter(function(pk) {
        if (waveShots[pk]) return false;
        var pw = workers[pk], pit = wl[pk];
        if (!pw || !pit || pit.auto === false || pw.ended || !pw.needSlot) return false;
        return Math.abs((pw.sec || 9999999) - mySec) <= 2;
      });
      if (peers.indexOf(k) === -1) peers.push(k);
      peers.sort(function(a, b) {
        var ia = wl[a] || {}, ib = wl[b] || {};
        var pa = ia.prio ? 1 : 0, pb = ib.prio ? 1 : 0;
        if (pb !== pa) return pb - pa;
        if ((ib.m || 0) !== (ia.m || 0)) return (ib.m || 0) - (ia.m || 0);
        return (Number(a) || 0) - (Number(b) || 0);
      });
      var rank = peers.indexOf(k);
      var remSlots = Math.max(0, cfg.maxSim - usedCnt);
      return {
        blocked: cfg.maxSim < 99 && rank >= remSlots,
        slotIdx: usedCnt + rank,
        peersCnt: usedCnt + peers.length
      };
    }

    var styleEl = d.getElementById('vp-style-el') || d.createElement('style');
    styleEl.id = 'vp-style-el';
    styleEl.textContent =
      '.vp-root,.vp-root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}' +
      '.vp-stage{position:fixed;top:42px;left:0;right:0;bottom:0;width:100%;height:calc(100% - 42px);border:0;background:#0b0f19;z-index:999980}' +
      '.vp-bar{position:fixed;top:0;left:0;right:0;height:42px;z-index:999990;background:linear-gradient(90deg,#0f172a,#1e293b);color:#f8fafc;display:flex;align-items:center;justify-content:space-between;padding:0 10px;border-bottom:2px solid #f59e0b;box-shadow:0 3px 12px rgba(0,0,0,.65);font-size:12px;font-weight:700;user-select:none}' +
      '.vp-bar-left{display:flex;align-items:center;gap:6px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer;flex:1}' +
      '.vp-panel{position:fixed;top:42px;left:0;right:0;bottom:0;max-height:84vh;z-index:999989;background:#0b0f19;color:#f1f5f9;display:flex;flex-direction:column;border-bottom:2px solid #f59e0b;box-shadow:0 12px 30px rgba(0,0,0,.88)}' +
      '.vp-tabs{display:flex;background:#161f33;border-bottom:1px solid #334155;padding:5px 4px 0;gap:3px}' +
      '.vp-tab{flex:1;text-align:center;padding:8px 2px;font-size:11.5px;font-weight:800;color:#94a3b8;border-bottom:3px solid transparent;cursor:pointer;border-radius:6px 6px 0 0;white-space:nowrap;user-select:none}' +
      '.vp-tab.active{color:#fbbf24;background:rgba(245,158,11,.12);border-bottom-color:#f59e0b}' +
      '.vp-body{flex:1;overflow-y:auto;overscroll-behavior:contain;padding:10px;-webkit-overflow-scrolling:touch}' +
      '.vp-btn{border:0;border-radius:6px;padding:5px 8px;font-size:11.5px;font-weight:700;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:3px;flex-shrink:0;user-select:none}' +
      '.vp-btn:active{opacity:.75}.vp-btn-gold{background:#f59e0b;color:#000}.vp-btn-slate{background:#334155;color:#f8fafc}.vp-btn-blue{background:#2563eb;color:#fff}.vp-btn-green{background:#059669;color:#fff}.vp-btn-red{background:#dc2626;color:#fff}.vp-btn-purple{background:#7c3aed;color:#fff}' +
      '.vp-wcard{background:#1e293b;border-radius:10px;padding:10px;margin-bottom:8px;border-left:5px solid #f59e0b;box-shadow:0 2px 6px rgba(0,0,0,.35)}' +
      '.vp-tbox{border-radius:7px;background:#0f172a;border:1px solid #334155;flex-shrink:0;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:17px}' +
      '.vp-tbox::before{content:"🃏";opacity:.45}' +
      '.vp-timg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .15s;background:#0f172a}' +
      '.vp-wtitle{font-size:13px;font-weight:700;color:#f8fafc;line-height:1.3;margin-bottom:3px;word-break:break-all}.vp-status{display:inline-block;padding:2px 6px;border-radius:4px;font-size:11px;font-weight:800}' +
      '.vp-metrics{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#0f172a;padding:7px 8px;border-radius:6px;margin:8px 0;font-size:11px}.vp-mval{font-size:13px;font-weight:800;color:#fbbf24;margin-top:2px}' +
      '.vp-actions{display:flex;gap:5px;flex-wrap:wrap}.vp-direct-row{display:flex;gap:5px;align-items:center;margin-top:6px;padding-top:6px;border-top:1px dashed #334155}.vp-dinp{padding:5px 6px;border-radius:6px;border:1px solid #475569;background:#0f172a;font-size:12px;font-weight:800;outline:none}.vp-mcard{display:flex;align-items:center;justify-content:space-between;gap:10px;background:#1e293b;padding:8px 10px;border-radius:8px;margin-bottom:6px;border:1px solid #334155}' +
      '.vp-statbar{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:8px;margin-bottom:8px;text-align:center;font-size:11px;color:#94a3b8}' +
      '.vp-modal-bg{position:fixed;inset:0;z-index:1000000;background:rgba(0,0,0,.78);display:none;align-items:center;justify-content:center;padding:16px}' +
      '.vp-modal{width:100%;max-width:390px;max-height:88vh;overflow-y:auto;background:#1e293b;border:2px solid #f59e0b;border-radius:14px;padding:16px;color:#f8fafc;box-shadow:0 15px 35px rgba(0,0,0,.9)}' +
      '.vp-inp{width:100%;padding:10px 12px;font-size:16px;font-weight:800;border-radius:8px;border:1px solid #64748b;background:#0f172a;color:#fbbf24;outline:none}' +
      '.vp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.vp-chip{padding:5px 9px;border-radius:6px;background:#334155;color:#e2e8f0;font-size:12px;font-weight:700;border:1px solid #475569;cursor:pointer;user-select:none}.vp-chip.sel{background:#f59e0b;color:#000;border-color:#f59e0b}' +
      '.vp-tag{display:inline-block;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:800;margin-left:4px}' +
      '@keyframes vpSplashFadeOut{0%{opacity:1;transform:scale(1)}100%{opacity:0;transform:scale(1.04);visibility:hidden}}' +
      '@keyframes vpPulseGold{0%,100%{box-shadow:0 0 0 0 rgba(245,158,11,.45)}50%{box-shadow:0 0 0 6px rgba(245,158,11,0)}}' +
      '.vp-splash{position:fixed;inset:0;z-index:1000010;background:radial-gradient(circle at 50% 35%,#1e293b 0%,#090d16 75%);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;color:#f8fafc;pointer-events:none;will-change:transform,opacity}' +
      '.vp-splash.hide{animation:vpSplashFadeOut .42s cubic-bezier(.22,1,.36,1) forwards}' +
      '.vp-splash-badge{width:64px;height:64px;border-radius:18px;background:linear-gradient(135deg,#f59e0b,#ea580c);color:#090d16;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:900;animation:vpPulseGold 1.4s ease-in-out infinite}' +
      '.vp-splash-title{font-size:18px;font-weight:900;letter-spacing:1px;color:#fbbf24}' +
      '.vp-splash-sub{font-size:12px;color:#94a3b8;font-weight:700}' +
      '.vp-panel{will-change:transform,opacity;transform:translate3d(0,0,0);opacity:1;transition:transform .2s cubic-bezier(.22,1,.36,1),opacity .16s ease}' +
      '.vp-panel.vp-panel-hidden{transform:translate3d(0,-10px,0);opacity:0;pointer-events:none}' +
      '.vp-sec-anim{will-change:transform,opacity;animation:vpTabIn .16s cubic-bezier(.22,1,.36,1)}' +
      '@keyframes vpTabIn{from{opacity:.25;transform:translate3d(0,4px,0)}to{opacity:1;transform:translate3d(0,0,0)}}' +
      '.vp-wcard,.vp-mcard{contain:layout style}' +
      '.vp-mval,.vp-statbar,.vp-bar-left{font-variant-numeric:tabular-nums}' +
      '.vp-wcard{border:1px solid rgba(148,163,184,.14);border-left-width:5px;border-radius:12px;padding:11px;margin-bottom:9px;background:linear-gradient(180deg,rgba(30,41,59,.96),rgba(15,23,42,.98));box-shadow:0 6px 18px rgba(0,0,0,.38);transition:border-color .18s ease,transform .15s ease}' +
      '.vp-btn{min-height:32px;padding:6px 9px;border-radius:8px;letter-spacing:.2px;transition:transform .1s ease,filter .15s ease,background-color .15s ease}' +
      '.vp-btn:hover{filter:brightness(1.08)}' +
      '.vp-btn:active{transform:scale(.97);filter:brightness(.92)}' +
      '.vp-dinp{min-height:34px;padding:6px 8px;border-radius:8px;border:1px solid rgba(148,163,184,.28);background:rgba(2,6,23,.72);transition:border-color .15s ease,box-shadow .15s ease}' +
      '.vp-dinp:focus{border-color:#fbbf24;box-shadow:0 0 0 2px rgba(251,191,36,.2)}' +
      '.vp-direct-row{background:rgba(2,6,23,.42);border:1px solid rgba(148,163,184,.12);border-radius:9px;padding:7px;margin-top:8px}' +
      '.vp-tab{padding:9px 4px;font-size:11.5px;letter-spacing:.2px;transition:color .15s ease,background-color .15s ease}' +
      '.vp-box-card{border:1px solid rgba(148,163,184,.16);border-radius:11px;padding:11px;background:linear-gradient(180deg,rgba(15,23,42,.92),rgba(9,13,22,.96));box-shadow:0 4px 14px rgba(0,0,0,.32)}' +
      '.vp-concierge-strip{display:flex;align-items:center;justify-content:space-between;gap:8px;background:linear-gradient(90deg,rgba(245,158,11,.14),rgba(56,189,248,.10));border:1px solid rgba(251,191,36,.28);border-radius:10px;padding:7px 10px;margin-bottom:8px;font-size:11px;color:#e2e8f0}' +
      '@keyframes vpSnipeGlow{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.55),0 2px 8px rgba(0,0,0,.45)}50%{box-shadow:0 0 14px 2px rgba(245,158,11,.75),0 2px 8px rgba(0,0,0,.45)}}' +
      '.vp-snipe-glow{animation:vpSnipeGlow 1.1s ease-in-out infinite}' +
      '@keyframes vpWinSlideIn{0%{opacity:0;transform:translate3d(0,-20px,0) scale(.96)}15%{opacity:1;transform:translate3d(0,0,0) scale(1)}85%{opacity:1}100%{opacity:0;transform:translate3d(0,-12px,0) scale(.98)}}' +
      '.vp-win-banner{position:fixed;top:50px;left:12px;right:12px;z-index:1000005;background:linear-gradient(135deg,#059669,#047857);border:1px solid #34d399;border-radius:12px;padding:10px 14px;display:flex;align-items:center;gap:10px;box-shadow:0 10px 25px rgba(0,0,0,.65);pointer-events:none;animation:vpWinSlideIn 3.6s ease forwards}' +
      '.vp-vip-pill{display:inline-flex;align-items:center;gap:3px;padding:2px 7px;border-radius:99px;font-size:10.5px;font-weight:800;background:rgba(245,158,11,.16);color:#fbbf24;border:1px solid rgba(245,158,11,.35)}' +
      '.vp-box-card{background:#0f172a;border:1px solid #334155;border-radius:8px;padding:9px;margin-bottom:8px;font-size:11.5px;line-height:1.45}' +
      '.vp-toast{position:fixed;bottom:74px;left:50%;transform:translate3d(-50%,0,0);z-index:1000002;background:#059669;color:#fff;padding:8px 16px;border-radius:99px;font-size:13px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.6);pointer-events:none;opacity:0;transition:opacity .22s ease;white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis;will-change:opacity}' +
      '.vp-ifr{position:fixed;bottom:0;right:0;width:360px;height:640px;opacity:.001;pointer-events:none;z-index:-1;border:0}';
    if (!styleEl.parentNode) d.head.appendChild(styleEl);

    var oldUi = d.getElementById('vp-ui-wrap');
    if (oldUi) oldUi.remove();

    var root = d.createElement('div');
    root.id = 'vp-ui-wrap';
    root.className = 'vp-root';

    var bar = d.createElement('div'); bar.className = 'vp-bar';
    var barLeft = d.createElement('div'); barLeft.className = 'vp-bar-left';
    var barToggleBtn = d.createElement('button'); barToggleBtn.className = 'vp-btn vp-btn-gold';
    bar.append(barLeft, barToggleBtn);

    var panel = d.createElement('div'); panel.className = 'vp-panel';
    var tabsBar = d.createElement('div'); tabsBar.className = 'vp-tabs';
    var bodyWrap = d.createElement('div'); bodyWrap.className = 'vp-body';
    panel.append(tabsBar, bodyWrap);

    var toast = d.createElement('div'); toast.className = 'vp-toast';
    var modalBg = d.createElement('div'); modalBg.className = 'vp-modal-bg';
    modalBg.onclick = function(e) { if (e.target === modalBg) modalBg.style.display = 'none'; };
    var splash = d.createElement('div');
    splash.className = 'vp-splash';
    splash.innerHTML =
      '<div class="vp-splash-badge">⚡</div>' +
      '<div class="vp-splash-title">CARDSVIZLATI PRO · CONCIERGE</div>' +
      '<div class="vp-splash-sub">戰情室與背景守護啟動中...</div>';
    root.append(bar, panel, modalBg, toast, splash);
    setTimeout(function() {
      if (splash && splash.parentNode) {
        splash.classList.add('hide');
        setTimeout(function() { if (splash && splash.parentNode) splash.remove(); }, 460);
      }
    }, 650);

    var startUrl = location.href;
    var stageIfr = d.getElementById('vp-stage-persist');
    if (!stageIfr) {
      d.documentElement.style.cssText = 'margin:0;padding:0;overflow:hidden;height:100%;background:#0b0f19;overscroll-behavior:none;';
      d.body.style.cssText = 'margin:0;padding:0;overflow:hidden;height:100%;background:#0b0f19;overscroll-behavior:none;';
      Array.from(d.body.children).forEach(function(ch) {
        if (ch.id !== 'vp-fd-root') ch.remove();
      });
      stageIfr = d.createElement('iframe');
      stageIfr.id = 'vp-stage-persist';
      stageIfr.className = 'vp-stage';
      stageIfr.src = startUrl;
      d.body.appendChild(stageIfr);
    }
    d.body.appendChild(root);

    var toastTimer = 0;
    function showToast(msg, bg) {
      toast.textContent = msg;
      toast.style.background = bg || '#059669';
      toast.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function() { toast.style.opacity = '0'; }, 2800);
    }

    var isMini = false, activeTab = 'watch';
    var regTabs = {};

    function registerTab(key, initLabel, order, buildFn, onShowFn) {
      if (regTabs[key]) {
        regTabs[key].onShow = onShowFn || regTabs[key].onShow;
        if (buildFn) buildFn(regTabs[key].secEl);
        return regTabs[key];
      }
      var tabEl = d.createElement('div');
      tabEl.className = 'vp-tab';
      tabEl.dataset.tabKey = key;
      tabEl.dataset.order = String(order || 50);
      tabEl.textContent = initLabel;

      var secEl = d.createElement('div');
      secEl.dataset.secKey = key;
      secEl.style.display = 'none';

      var inserted = false;
      var existTabs = Array.from(tabsBar.children);
      for (var i = 0; i < existTabs.length; i++) {
        var exOrd = parseInt(existTabs[i].dataset.order || '50', 10);
        if ((order || 50) < exOrd) {
          tabsBar.insertBefore(tabEl, existTabs[i]);
          inserted = true;
          break;
        }
      }
      if (!inserted) tabsBar.appendChild(tabEl);
      bodyWrap.appendChild(secEl);

      var entry = regTabs[key] = {
        key: key, tabEl: tabEl, secEl: secEl, order: order || 50,
        onShow: onShowFn || null,
        setLabel: function(txt) { if (tabEl.textContent !== txt) tabEl.textContent = txt; }
      };

      tabEl.onclick = function() { switchTab(key); };
      if (buildFn) buildFn(secEl);
      if (activeTab === key) switchTab(key);
      return entry;
    }

    var panelHideTimer = 0;
    function switchTab(key) {
      if (!regTabs[key]) key = 'watch';
      var prevTab = activeTab;
      activeTab = key;
      Array.from(tabsBar.children).forEach(function(el) {
        var isTarget = el.dataset.tabKey === key;
        var nextCls = 'vp-tab' + (isTarget ? ' active' : '');
        if (el.className !== nextCls) el.className = nextCls;
      });
      Array.from(bodyWrap.children).forEach(function(sec) {
        var showSec = (sec.dataset.secKey === key);
        var nextDisp = showSec ? 'block' : 'none';
        if (sec.style.display !== nextDisp) sec.style.display = nextDisp;
        if (showSec && prevTab !== key && !isMini) {
          sec.classList.remove('vp-sec-anim');
          void sec.offsetWidth;
          sec.classList.add('vp-sec-anim');
        }
      });
      if (regTabs[key] && regTabs[key].onShow && !isMini) {
        try { regTabs[key].onShow(regTabs[key].secEl); } catch (e) {}
      }
    }

    function setMini(val) {
      isMini = Boolean(val);
      clearTimeout(panelHideTimer);
      if (isMini) {
        panel.classList.add('vp-panel-hidden');
        panelHideTimer = setTimeout(function() {
          if (isMini) panel.style.display = 'none';
        }, 170);
      } else {
        panel.style.display = 'flex';
        void panel.offsetWidth;
        panel.classList.remove('vp-panel-hidden');
      }
      barToggleBtn.textContent = isMini ? '展開戰情室 ▾' : '縮小逛網站 ▴';
      if (!isMini) switchTab(activeTab);
    }
    barToggleBtn.onclick = function() { setMini(!isMini); };
    barLeft.onclick = function() { setMini(!isMini); };

    function stageNavigate(path) {
      setMini(true);
      stageIfr.src = path;
    }

    // 啟動 90 秒背景常駐與鎖屏震動測試卡（零網路請求、不污染資料庫，半夜 0 標也能實測）
    function startBgKeepAliveTest() {
      var tid = 'TEST_BG';
      wl[tid] = {
        id: tid,
        m: 2000,
        nm: '【常駐與鎖屏實測】90秒背景防休眠測試卡',
        img: '',
        s: 0,
        auto: false,
        prio: true,
        snap: null,
        isBgTest: true,
        testEndTs: Date.now() + 90000
      };
      if (workers[tid]) {
        unmountWorkerIframe(workers[tid]);
        if (workers[tid].card) workers[tid].card.remove();
        delete workers[tid];
      }
      setMini(false);
      applyVipTheme();
    switchTab('watch');
      syncWorkers();
      if (workers[tid] && watchList.firstChild) {
        watchList.insertBefore(workers[tid].card, watchList.firstChild);
      }
      showToast('🧪 90秒常駐實測啟動！請下拉看通知欄，並鎖屏40秒測試讀秒', '#7c3aed');
      notifyNative('🧪 背景常駐實測已啟動 (90秒)', '現在可切去滑 LINE 或鎖定螢幕 40 秒，倒數歸零時將發出得標震動通知！', false);
    }

    // 內建分頁 1：🎯 搶標清單
    var watchStats = d.createElement('span');
    var watchEmpty = d.createElement('div');
    var watchList = d.createElement('div');

    registerTab('watch', '🎯 搶標(0)', 10, function(sec) {
      var cStrip = d.createElement('div');
      cStrip.className = 'vp-concierge-strip';
      cStrip.innerHTML =
        '<div style="display:flex;align-items:center;gap:6px;min-width:0;">' +
          '<span class="vp-vip-pill">CONCIERGE</span>' +
          '<span id="vp-focus-hint" style="color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">尊榮禮賓戰情室就緒 · 零干擾純前端優化</span>' +
        '</div>' +
        '<div style="display:flex;gap:5px;flex-shrink:0;">' +
          '<button type="button" id="vp-btn-focus-soon" class="vp-btn vp-btn-gold" style="min-height:26px;padding:3px 8px;font-size:11px;">🎯 聚焦最近</button>' +
          '<button type="button" id="vp-btn-go-vip" class="vp-btn vp-btn-slate" style="min-height:26px;padding:3px 8px;font-size:11px;">👑 策略</button>' +
        '</div>';
      sec.appendChild(cStrip);
      setTimeout(function() {
        var fBtn = d.getElementById('vp-btn-focus-soon');
        var vBtn = d.getElementById('vp-btn-go-vip');
        if (fBtn) {
          fBtn.onclick = function() {
            var bestKey = null, bestSec = 9999999;
            Object.keys(workers).forEach(function(wk) {
              var ww = workers[wk], wi = wl[wk];
              if (!ww || !wi || wi.snap || ww.ended) return;
              var sVal = (ww.sec !== undefined && ww.sec > 0) ? ww.sec : 9999999;
              if (sVal < bestSec) { bestSec = sVal; bestKey = wk; }
            });
            if (bestKey && workers[bestKey] && workers[bestKey].card) {
              var targetCard = workers[bestKey].card;
              if (watchList.firstChild && watchList.firstChild !== targetCard) {
                watchList.insertBefore(targetCard, watchList.firstChild);
              }
              bodyWrap.scrollTo({ top: 0, behavior: 'smooth' });
              targetCard.style.outline = '2px solid #fbbf24';
              setTimeout(function() { if (targetCard) targetCard.style.outline = ''; }, 1400);
              showToast('🎯 已聚焦最近倒數卡片：' + (wl[bestKey].nm || ('#' + bestKey)).slice(0, 14));
            } else {
              showToast('目前沒有進行中的倒數卡片', '#475569');
            }
          };
        }
        if (vBtn) {
          vBtn.onclick = function() { switchTab('vip'); };
        }
      }, 0);

      var hdr = d.createElement('div');
      hdr.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-size:12px;color:#94a3b8;gap:4px;flex-wrap:wrap;';
      var acts = d.createElement('div'); acts.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';

      var btnBgTest = d.createElement('button');
      btnBgTest.className = 'vp-btn vp-btn-purple';
      btnBgTest.textContent = '🧪 常駐測試';
      btnBgTest.onclick = startBgKeepAliveTest;

      var btnWakeAll = d.createElement('button');
      btnWakeAll.className = 'vp-btn vp-btn-blue';
      btnWakeAll.textContent = '🔥 立即熱機';
      btnWakeAll.onclick = function() {
        var woke = 0, reloaded = 0;
        Object.keys(workers).forEach(function(k) {
          var w = workers[k], it = wl[k];
          if (!w || !it || it.snap || w.ended || it.isBgTest) return;
          w.forceWake = true;
          if (!w.ifr) {
            mountWorkerIframe(k, w);
            woke++;
          } else {
            w.mountedAt = Date.now();
            w.cacheKey = '';
            try { w.ifr.src = '/auction/' + k; } catch (e) {}
            reloaded++;
          }
        });
        if (woke > 0) showToast('🔥 已手動喚醒 ' + woke + ' 張背景連線！', '#2563eb');
        else if (reloaded > 0) showToast('🔄 已重新整理 ' + reloaded + ' 張背景熱機連線！', '#2563eb');
        else showToast('⚠️ 目前無進行中真標！半夜可點左側「🧪 常駐測試」驗證背景守護', '#d97706');
      };

      var btnAddId = d.createElement('button');
      btnAddId.className = 'vp-btn vp-btn-gold';
      btnAddId.textContent = '+ 編號';
      btnAddId.onclick = promptAddById;

      var btnClearEnd = d.createElement('button');
      btnClearEnd.className = 'vp-btn vp-btn-slate';
      btnClearEnd.textContent = '清結標';
      btnClearEnd.onclick = function() {
        var removed = 0;
        Object.keys(wl).forEach(function(k) {
          if (wl[k].snap || (workers[k] && workers[k].ended)) { delete wl[k]; removed++; }
        });
        saveWl(); syncWorkers(); emit('wlChange');
        showToast('已清除 ' + removed + ' 筆已結標/無效紀錄', '#475569');
      };

      acts.append(btnBgTest, btnWakeAll, btnAddId, btnClearEnd);
      hdr.append(watchStats, acts);

      watchEmpty.style.cssText = 'text-align:center;padding:24px 12px;color:#94a3b8;font-size:13px;line-height:1.7;background:#161f33;border-radius:10px;';
      watchEmpty.innerHTML = '尚未鎖定任何自動搶標卡片<br>半夜無標時可點右上角紫色<b>「🧪 常駐測試」</b>實測背景防休眠與鎖屏震動，或至<b>「🔥 市場 / 📡 情報」</b>選卡設頂標！';
      sec.append(hdr, watchEmpty, watchList);
    }, function() {
      updateCoreBadges();
    });


    // 內建分頁 3：👑 頂級戰情中心（模擬演練・對手畫像・策略群組・戰報損益・快照回滾）
    function runVipSimulationDrill() {
      var drillIds = ['SIM_9001', 'SIM_9002', 'SIM_9003'];
      var sampleCards = [
        { id: 'SIM_9001', nm: '【演練】25th 噴火龍 PSA 10 模擬競標', m: 8500, prio: true, secOffset: 12000, price: 6200, who: 'snipe_master_88' },
        { id: 'SIM_9002', nm: '【演練】閃耀鯉魚王 日版 模擬競標', m: 3200, prio: false, secOffset: 13000, price: 2150, who: 'steady_bidder' },
        { id: 'SIM_9003', nm: '【演練】三神鳥 GX 繁中 模擬競標', m: 2400, prio: false, secOffset: 14000, price: 1500, who: 'whale_card' }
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
      showToast('🎭 已啟動 3 卡同秒模擬演練（約 12 秒後觸發壓秒與結標）！', '#7c3aed');
      notifyNative('🎭 VIP 模擬演練啟動', '已建立 3 張模擬競標卡，測試倒數提醒、同秒錯位與結標震動！', false);
    }

    registerTab('vip', '👑 頂級', 50, function(sec) {
      renderVipTab(sec);
    }, function(sec) {
      renderVipTab(sec);
    });

    function renderVipTab(sec) {
      sec.innerHTML = '';
      var box = d.createElement('div');
      box.style.cssText = 'display:flex;flex-direction:column;gap:10px;';

      // 1. 模擬演練與視覺風格
      var simCard = d.createElement('div');
      simCard.className = 'vp-box-card';
      simCard.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
          '<b style="color:#fbbf24;font-size:12.5px;">🎭 一鍵模擬演練 & 尊榮視覺</b>' +
          '<span class="vp-vip-pill">VIP PRO</span>' +
        '</div>' +
        '<div style="color:#94a3b8;margin-bottom:8px;">不需等待真實競標，一鍵模擬多卡同秒結標、倒數震動與對手偷襲情境。</div>';
      var simBtnRow = d.createElement('div'); simBtnRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;';
      var bSim = d.createElement('button'); bSim.className = 'vp-btn vp-btn-purple'; bSim.textContent = '▶ 啟動 3 卡模擬演練';
      bSim.onclick = runVipSimulationDrill;
      var bClearSim = d.createElement('button'); bClearSim.className = 'vp-btn vp-btn-slate'; bClearSim.textContent = '清除演練卡';
      bClearSim.onclick = function() {
        Object.keys(wl).forEach(function(k) { if (wl[k] && wl[k].isSim) delete wl[k]; });
        saveWl(); syncWorkers(); renderVipTab(sec);
        showToast('已清除所有模擬演練卡', '#475569');
      };
      simBtnRow.append(bSim, bClearSim);

      var styleLbl = d.createElement('div'); styleLbl.style.cssText = 'margin-top:8px;color:#cbd5e1;font-weight:700;';
      styleLbl.textContent = '震動節奏風格：';
      var vibeChips = d.createElement('div'); vibeChips.className = 'vp-chips';
      [
        { k: 'tactical', t: '戰術精準' },
        { k: 'pulse', t: '雙重脈動' },
        { k: 'ultra', t: '尊榮強震' }
      ].forEach(function(opt) {
        var ch = d.createElement('span');
        ch.className = 'vp-chip' + (cfg.vibeStyle === opt.k ? ' sel' : '');
        ch.textContent = opt.t;
        ch.onclick = function() {
          cfg.vibeStyle = opt.k; saveCfg();
          triggerVipHapticAndTone('outbid');
          renderVipTab(sec);
          showToast('已切換震動節奏：' + opt.t);
        };
        vibeChips.appendChild(ch);
      });

      var themeLbl = d.createElement('div'); themeLbl.style.cssText = 'margin-top:8px;color:#cbd5e1;font-weight:700;';
      themeLbl.textContent = '戰情室主題色票：';
      var themeChips = d.createElement('div'); themeChips.className = 'vp-chips';
      [
        { k: 'obsidian', t: '曜石黑' },
        { k: 'carbon', t: '碳纖維' },
        { k: 'midnight', t: '深海夜' }
      ].forEach(function(opt) {
        var ch = d.createElement('span');
        ch.className = 'vp-chip' + (cfg.themeMode === opt.k ? ' sel' : '');
        ch.textContent = opt.t;
        ch.onclick = function() {
          cfg.themeMode = opt.k; saveCfg(); applyVipTheme(); renderVipTab(sec);
          showToast('已套用主題：' + opt.t);
        };
        themeChips.appendChild(ch);
      });

      var fxRow = d.createElement('div'); fxRow.style.cssText = 'display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;';
      var bGlow = d.createElement('button');
      bGlow.className = 'vp-btn ' + (cfg.snipeGlow ? 'vp-btn-green' : 'vp-btn-slate');
      bGlow.textContent = cfg.snipeGlow ? '✨ 最後10秒邊框微光：開' : '✨ 最後10秒邊框微光：關';
      bGlow.onclick = function() { cfg.snipeGlow = !cfg.snipeGlow; saveCfg(); renderVipTab(sec); };
      var bCeleb = d.createElement('button');
      bCeleb.className = 'vp-btn ' + (cfg.winCelebration ? 'vp-btn-green' : 'vp-btn-slate');
      bCeleb.textContent = cfg.winCelebration ? '🏆 得標慶祝橫幅：開' : '🏆 得標慶祝橫幅：關';
      bCeleb.onclick = function() { cfg.winCelebration = !cfg.winCelebration; saveCfg(); renderVipTab(sec); };
      fxRow.append(bGlow, bCeleb);

      simCard.append(simBtnRow, styleLbl, vibeChips, themeLbl, themeChips, fxRow);

      // 2. 多商品策略群組
      var grpCard = d.createElement('div');
      grpCard.className = 'vp-box-card';
      grpCard.innerHTML = '<b style="color:#38bdf8;font-size:12.5px;">🧩 多商品連動策略群組</b><div style="color:#94a3b8;margin:3px 0 6px;">同組任一張得標或同組累計支出達上限，自動將同組其餘搶標卡轉為純看盤。</div>';
      var grpNameInp = d.createElement('input');
      grpNameInp.className = 'vp-dinp'; grpNameInp.placeholder = '群組名稱（如：噴火龍同款組）';
      grpNameInp.style.cssText = 'width:100%;margin-bottom:5px;color:#f8fafc;';
      var grpIdsInp = d.createElement('input');
      grpIdsInp.className = 'vp-dinp'; grpIdsInp.placeholder = '綁定編號（以逗號分隔，如：101, 102, 103）';
      grpIdsInp.style.cssText = 'width:100%;margin-bottom:5px;color:#fbbf24;';
      var grpCapInp = d.createElement('input');
      grpCapInp.type = 'number'; grpCapInp.className = 'vp-dinp'; grpCapInp.placeholder = '群組總預算上限 (NT$，可填 0 代表不限)';
      grpCapInp.style.cssText = 'width:100%;margin-bottom:6px;color:#4ade80;';
      var bAddGrp = d.createElement('button');
      bAddGrp.className = 'vp-btn vp-btn-blue'; bAddGrp.style.width = '100%'; bAddGrp.textContent = '+ 建立連動策略群組';
      bAddGrp.onclick = function() {
        var gName = (grpNameInp.value || '').trim() || ('策略群組 #' + (strategyGroups.length + 1));
        var ids = (grpIdsInp.value || '').split(/[\s,，]+/).map(function(x) { return x.trim(); }).filter(Boolean);
        var maxB = Math.max(0, parseInt(grpCapInp.value, 10) || 0);
        if (ids.length < 2) { showToast('請至少輸入 2 個商品編號以建立群組', '#d97706'); return; }
        strategyGroups.push({ id: 'GRP_' + Date.now(), name: gName, ids: ids, stopOnWin: true, maxGroupBudget: maxB });
        saveStrategyGroups();
        renderVipTab(sec);
        showToast('✅ 已建立策略群組「' + gName + '」');
      };
      grpCard.append(grpNameInp, grpIdsInp, grpCapInp, bAddGrp);

      strategyGroups.forEach(function(g, gIdx) {
        var row = d.createElement('div');
        row.style.cssText = 'margin-top:6px;padding:6px 8px;background:#1e293b;border-radius:6px;display:flex;justify-content:space-between;align-items:center;gap:6px;';
        row.innerHTML = '<div><b>' + g.name + '</b> <span style="color:#94a3b8;">[' + g.ids.join(', ') + ']</span>' + (g.maxGroupBudget ? (' · 總上限 $' + fmtNum(g.maxGroupBudget)) : ' · 得標即停火') + '</div>';
        var bRm = d.createElement('button'); bRm.className = 'vp-btn vp-btn-red'; bRm.textContent = '✕';
        bRm.onclick = function() { strategyGroups.splice(gIdx, 1); saveStrategyGroups(); renderVipTab(sec); };
        row.appendChild(bRm);
        grpCard.appendChild(row);
      });

      // 3. 對手行為畫像
      var rivalCard = d.createElement('div');
      rivalCard.className = 'vp-box-card';
      var rivals = Object.keys(intelDB.bidders).map(function(k) { return getBidderProfile(k); }).filter(Boolean);
      rivals.sort(function(a, b) { return (b.snipes + b.wins) - (a.snipes + a.wins); });
      rivalCard.innerHTML = '<b style="color:#c084fc;font-size:12.5px;">🕵️ 對手行為畫像（前 6 名活躍出價者）</b>';
      if (!rivals.length) {
        rivalCard.innerHTML += '<div style="color:#94a3b8;margin-top:4px;">尚無足夠出價對手紀錄，監控競標進行時會自動建檔。</div>';
      } else {
        rivals.slice(0, 6).forEach(function(rv) {
          var rDiv = d.createElement('div');
          rDiv.style.cssText = 'margin-top:5px;padding-top:5px;border-top:1px dashed #334155;display:flex;justify-content:space-between;gap:6px;';
          rDiv.innerHTML =
            '<div><b style="color:#f8fafc;">' + rv.name + '</b> <span style="color:#fbbf24;">' + rv.archetype + '</span><div style="color:#94a3b8;">出價 ' + rv.bids + ' 次 · 得標 ' + rv.wins + ' 次 · 尾盤偷襲率 ' + rv.snipeRate + '%</div></div>' +
            '<div style="text-align:right;color:#38bdf8;font-weight:800;">最高 $' + fmtNum(rv.maxP) + '</div>';
          rivalCard.appendChild(rDiv);
        });
      }

      // 4. 戰報與損益彙整
      var logCard = d.createElement('div');
      logCard.className = 'vp-box-card';
      var wins = tradeLog.filter(function(x) { return x.type === 'WIN'; });
      var misses = tradeLog.filter(function(x) { return x.type === 'MISS'; });
      var savedSum = wins.reduce(function(acc, x) { return acc + Math.max(0, x.diff || 0); }, 0);
      var spentSum = wins.reduce(function(acc, x) { return acc + (x.price || 0); }, 0);
      logCard.innerHTML =
        '<b style="color:#4ade80;font-size:12.5px;">📊 戰報與損益自動彙整</b>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;margin:6px 0;text-align:center;background:#1e293b;padding:6px;border-radius:6px;">' +
          '<div>得標<div style="color:#4ade80;font-weight:800;">' + wins.length + ' 筆</div></div>' +
          '<div>錯失<div style="color:#f87171;font-weight:800;">' + misses.length + ' 筆</div></div>' +
          '<div>累計省下<div style="color:#fbbf24;font-weight:800;">$' + fmtNum(savedSum) + '</div></div>' +
        '</div>' +
        '<div style="color:#94a3b8;margin-bottom:6px;">已得標總成交額：NT$ ' + fmtNum(spentSum) + '</div>';

      tradeLog.slice(0, 8).forEach(function(tl) {
        var row = d.createElement('div');
        var badgeCol = tl.type === 'WIN' ? '#4ade80' : (tl.type === 'MISS' ? '#f87171' : '#38bdf8');
        row.style.cssText = 'padding:4px 0;border-top:1px dashed #334155;display:flex;justify-content:space-between;gap:6px;';
        row.innerHTML =
          '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b style="color:' + badgeCol + ';">[' + tl.type + ']</b> ' + tl.nm + '</span>' +
          '<span style="color:#fbbf24;font-weight:800;flex-shrink:0;">$' + fmtNum(tl.price) + '</span>';
        logCard.appendChild(row);
      });

      var logBtnRow = d.createElement('div'); logBtnRow.style.cssText = 'display:flex;gap:6px;margin-top:8px;';
      var bExpCsv = d.createElement('button'); bExpCsv.className = 'vp-btn vp-btn-gold'; bExpCsv.style.flex = '1'; bExpCsv.textContent = '📄 匯出戰報 CSV';
      bExpCsv.onclick = function() {
        var csv = '日期,時間,編號,商品,類型,金額,頂標,價差,備註
' + tradeLog.map(function(r) {
          return [r.date, r.ts, r.id, '"' + String(r.nm || '').replace(/"/g, '""') + '"', r.type, r.price, r.cap, r.diff, '"' + String(r.note || '').replace(/"/g, '""') + '"'].join(',');
        }).join('
');
        try {
          var blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
          var url = URL.createObjectURL(blob);
          var a = d.createElement('a'); a.href = url; a.download = 'vizlati_vip_report_' + new Date().toISOString().slice(0, 10) + '.csv';
          d.body.appendChild(a); a.click(); a.remove();
          setTimeout(function() { URL.revokeObjectURL(url); }, 1200);
          showToast('✅ 已匯出戰報 CSV！');
        } catch (e) { showToast('⚠️ 匯出失敗', '#dc2626'); }
      };
      var bClrLog = d.createElement('button'); bClrLog.className = 'vp-btn vp-btn-slate'; bClrLog.textContent = '清空戰報';
      bClrLog.onclick = function() {
        tradeLog = []; ls.setItem('vp_vip_tradelog_v1', '[]'); renderVipTab(sec);
      };
      logBtnRow.append(bExpCsv, bClrLog);
      logCard.appendChild(logBtnRow);

      // 5. 設定快照與一鍵回滾
      var snapCard = d.createElement('div');
      snapCard.className = 'vp-box-card';
      snapCard.innerHTML = '<b style="color:#fbbf24;font-size:12.5px;">⏪ 設定快照與一鍵回滾</b><div style="color:#94a3b8;margin:3px 0 6px;">修改參數或搶標單前可存快照，異常時一鍵還原。</div>';
      var bSaveSnap = d.createElement('button'); bSaveSnap.className = 'vp-btn vp-btn-gold'; bSaveSnap.style.width = '100%'; bSaveSnap.textContent = '+ 立即建立目前設定快照';
      bSaveSnap.onclick = function() {
        createSnapshot('手動快照 (' + nowTimeStr() + ')');
        renderVipTab(sec);
        showToast('✅ 已建立設定快照！');
      };
      snapCard.appendChild(bSaveSnap);

      snapshots.slice(0, 5).forEach(function(sp, sIdx) {
        var sRow = d.createElement('div');
        sRow.style.cssText = 'margin-top:6px;padding:6px 8px;background:#1e293b;border-radius:6px;display:flex;justify-content:space-between;align-items:center;gap:6px;';
        sRow.innerHTML = '<div><b>' + sp.label + '</b><div style="color:#94a3b8;font-size:10.5px;">' + sp.time + '</div></div>';
        var bRest = d.createElement('button'); bRest.className = 'vp-btn vp-btn-green'; bRest.textContent = '回滾';
        bRest.onclick = function() {
          if (restoreSnapshot(sIdx)) {
            renderVipTab(sec);
            showToast('⏪ 已回滾至快照：' + sp.label);
          }
        };
        sRow.appendChild(bRest);
        snapCard.appendChild(sRow);
      });

      box.append(simCard, grpCard, rivalCard, logCard, snapCard);
      sec.appendChild(box);
    }

    // 內建分頁 2：⚙️ 設定與跨 App 備份系統
    registerTab('cfg', '⚙️ 設定', 99, null, function(sec) {
      renderCfgTab(sec);
    });

    function promptAddById() {
      var raw = prompt('請貼上真實進行中的商品網址或競標編號：');
      if (!raw) return;
      var m = raw.trim().match(/(\d+)\s*$/);
      if (m) openBidModal(m[1], '', '', 0);
      else showToast('找不到有效的數字編號', '#dc2626');
    }

    function collectBackupPayload() {
      var data = {};
      var targetPrefixes = ['vwl_pro', 'vp_intel_v5', 'vp_coupons_mod_', 'vp_fd_', 'vsu', 'vss', 'vp_direct_step', 'vp_max_', 'vp_lazy_', 'vp_human_', 'vp_quiet_', 'vp_skip_', 'vp_patrol'];
      for (var i = 0; i < ls.length; i++) {
        var k = ls.key(i);
        if (!k || k === 'vpro_code') continue;
        if (targetPrefixes.some(function(p) { return k === p || k.indexOf(p) === 0; })) {
          data[k] = ls.getItem(k);
        }
      }
      return {
        app: 'CARDSVIZLATI_PRO_BACKUP',
        ver: 6.6,
        exportedAt: new Date().toISOString(),
        keysCount: Object.keys(data).length,
        storage: data
      };
    }

    function openBackupModal() {
      modalBg.innerHTML = '';
      var box = d.createElement('div'); box.className = 'vp-modal';
      var payload = collectBackupPayload();
      var jsonStr = JSON.stringify(payload);
      var intelCnt = Object.keys(intelDB.items).length;
      var wlCnt = Object.keys(wl).filter(function(k) { return !wl[k].isBgTest; }).length;
      var cpnCnt = 0;
      try {
        var cObj = JSON.parse(ls.getItem('vp_coupons_mod_v21') || 'null');
        if (cObj && Array.isArray(cObj.gachaList)) cpnCnt = cObj.gachaList.length;
      } catch (e) {}

      box.innerHTML =
        '<div style="font-size:15px;font-weight:800;color:#fbbf24;margin-bottom:6px;">📦 全站資料搬家備份（Firefox ⇄ App）</div>' +
        '<div style="font-size:12px;color:#cbd5e1;line-height:1.5;margin-bottom:10px;">目前包含：實價庫 <b style="color:#4ade80;">' + intelCnt + '</b> 筆 ｜ 搶標單 <b style="color:#38bdf8;">' + wlCnt + '</b> 筆 ｜ 簽到抽卡 <b style="color:#fbbf24;">' + cpnCnt + '</b> 張與所有折價券紀錄。</div>';

      var expRow = d.createElement('div'); expRow.style.cssText = 'display:flex;gap:8px;margin-bottom:12px;';
      var bDl = d.createElement('button'); bDl.className = 'vp-btn vp-btn-gold'; bDl.style.cssText = 'flex:1;padding:10px;font-size:12.5px;';
      bDl.textContent = '📤 下載備份檔 (.json)';
      bDl.onclick = function() {
        var fn = 'vizlati_pro_backup_' + new Date().toISOString().slice(0, 10) + '.json';
        if (window.VP_NATIVE && typeof window.VP_NATIVE.saveBackupFile === 'function') {
          try { window.VP_NATIVE.saveBackupFile(fn, jsonStr); showToast('✅ 已透過原生 App 匯出備份檔！'); return; } catch (e) {}
        }
        try {
          var blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
          var url = URL.createObjectURL(blob);
          var a = d.createElement('a'); a.href = url; a.download = fn;
          d.body.appendChild(a); a.click(); a.remove();
          setTimeout(function() { URL.revokeObjectURL(url); }, 1500);
          showToast('✅ 已開始下載備份檔！');
        } catch (e) {
          showToast('⚠️ 瀏覽器阻擋下載，請點右側「複製備份碼」', '#d97706');
        }
      };

      var bCopy = d.createElement('button'); bCopy.className = 'vp-btn vp-btn-blue'; bCopy.style.cssText = 'flex:1;padding:10px;font-size:12.5px;';
      bCopy.textContent = '📋 複製備份文字';
      bCopy.onclick = function() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(jsonStr).then(function() {
            showToast('✅ 已複製完整備份文字！可直接貼入新 App 還原');
          }).catch(function() {
            ta.value = jsonStr; ta.select();
            showToast('請長按下方文字框全選複製', '#2563eb');
          });
        } else {
          ta.value = jsonStr; ta.select();
        }
      };
      expRow.append(bDl, bCopy);

      var impTitle = d.createElement('div');
      impTitle.style.cssText = 'font-size:12px;font-weight:800;color:#38bdf8;margin-bottom:6px;padding-top:10px;border-top:1px solid #334155;';
      impTitle.textContent = '📥 還原備份（選擇 .json 檔案，或在下方貼上備份文字）：';

      var fileInp = d.createElement('input');
      fileInp.type = 'file'; fileInp.accept = '.json,.txt,application/json,text/plain';
      fileInp.style.cssText = 'width:100%;margin-bottom:8px;font-size:12px;color:#cbd5e1;';

      var ta = d.createElement('textarea');
      ta.style.cssText = 'width:100%;height:90px;background:#0f172a;color:#e2e8f0;border:1px solid #475569;border-radius:8px;padding:8px;font-size:11px;';
      ta.placeholder = '在此貼上從 Firefox 匯出的備份 JSON 文字...';

      function applyImportText(rawTxt) {
        try {
          var parsed = JSON.parse(String(rawTxt || '').trim());
          var store = (parsed && parsed.storage && typeof parsed.storage === 'object') ? parsed.storage : parsed;
          if (!store || typeof store !== 'object') throw new Error('格式無效');
          var restored = 0;
          Object.keys(store).forEach(function(k) {
            if (k && k !== 'vpro_code' && typeof store[k] === 'string') {
              ls.setItem(k, store[k]);
              restored++;
            }
          });
          if (restored === 0) throw new Error('無有效欄位');
          modalBg.style.display = 'none';
          showToast('🎉 成功還原 ' + restored + ' 項資料庫！正在重新載入...');
          setTimeout(function() { location.reload(); }, 600);
        } catch (err) {
          showToast('❌ 備份格式錯誤：' + (err.message || '無法解析'), '#dc2626');
        }
      }

      fileInp.onchange = function() {
        var f = fileInp.files && fileInp.files[0];
        if (!f) return;
        var reader = new FileReader();
        reader.onload = function() { applyImportText(reader.result); };
        reader.readAsText(f, 'utf-8');
      };

      var foot = d.createElement('div'); foot.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
      var bClose = d.createElement('button'); bClose.className = 'vp-btn vp-btn-slate'; bClose.style.padding = '10px 14px'; bClose.textContent = '關閉';
      bClose.onclick = function() { modalBg.style.display = 'none'; };
      var bImp = d.createElement('button'); bImp.className = 'vp-btn vp-btn-green'; bImp.style.cssText = 'flex:1;padding:10px;font-size:13px;';
      bImp.textContent = '📥 套用貼上的備份並重整';
      bImp.onclick = function() { applyImportText(ta.value); };

      foot.append(bClose, bImp);
      box.append(expRow, impTitle, fileInp, ta, foot);
      modalBg.appendChild(box);
      modalBg.style.display = 'flex';
    }

    function renderCfgTab(sec) {
      sec.innerHTML = '';
      var wrap = d.createElement('div');
      wrap.style.cssText = 'background:#1e293b;padding:14px;border-radius:10px;display:flex;flex-direction:column;gap:10px;';

      var bBackup = d.createElement('button');
      bBackup.className = 'vp-btn vp-btn-gold';
      bBackup.style.cssText = 'padding:12px;font-size:13px;';
      bBackup.textContent = '📦 全站資料搬家備份 / 還原（實價庫・搶標・抽卡券）';
      bBackup.onclick = openBackupModal;

      var bTestBg = d.createElement('button');
      bTestBg.className = 'vp-btn vp-btn-purple';
      bTestBg.style.cssText = 'padding:11px;font-size:12.5px;';
      bTestBg.textContent = '🧪 啟動 90 秒「背景常駐＋鎖屏震動」實測卡';
      bTestBg.onclick = startBgKeepAliveTest;

      var basicDiv = d.createElement('div');
      basicDiv.innerHTML =
        '<div style="margin-bottom:10px;"><div style="font-size:12px;color:#cbd5e1;margin-bottom:4px;font-weight:700;">1. 你的防自頂帳號名稱（最高價為你時自動停火）：</div><input id="vp-cfg-u" class="vp-inp" style="font-size:15px;" value="' + cfg.u + '"></div>' +
        '<div style="margin-bottom:10px;"><div style="font-size:12px;color:#cbd5e1;margin-bottom:4px;font-weight:700;">2. 壓秒隨機加價上限（填 10 代表隨機 +1 ~ +10 元）：</div><input id="vp-cfg-s" type="number" inputmode="numeric" class="vp-inp" style="font-size:15px;" value="' + cfg.s + '"></div>' +
        '<div><div style="font-size:12px;color:#cbd5e1;margin-bottom:4px;font-weight:700;">3. 主控台「⚡加價直出」預設加價額度 (NT$)：</div><input id="vp-cfg-dstep" type="number" inputmode="numeric" class="vp-inp" style="font-size:15px;" value="' + cfg.directStep + '"></div>';

      var bSave = d.createElement('button');
      bSave.className = 'vp-btn vp-btn-blue'; bSave.style.padding = '11px';
      bSave.textContent = '💾 儲存帳號與加價設定';
      bSave.onclick = function() {
        cfg.u = (d.getElementById('vp-cfg-u').value || '').trim();
        cfg.s = Math.max(1, parseInt(d.getElementById('vp-cfg-s').value, 10) || 10);
        cfg.directStep = Math.max(1, parseInt(d.getElementById('vp-cfg-dstep').value, 10) || 100);
        saveCfg();

        var wlDirty = false;
        Object.keys(wl).forEach(function(k) {
          if (wl[k] && wl[k].dStep !== undefined) {
            delete wl[k].dStep;
            wlDirty = true;
          }
          if (directBidState[k]) {
            directBidState[k].addStep = cfg.directStep;
          }
        });
        if (wlDirty) saveWl();
        if (typeof refreshAllDirectStepUI === 'function') refreshAllDirectStepUI();

        showToast('✅ 帳號與加價設定已儲存，搶標頁已同步更新為 $' + fmtNum(cfg.directStep) + '！');
      };

      var guardBox = d.createElement('div');
      guardBox.style.cssText = 'background:#0f172a;border:1px solid #475569;border-radius:8px;padding:10px;';
      var guardTitle = d.createElement('div');
      guardTitle.style.cssText = 'font-size:12px;font-weight:800;color:#fbbf24;';
      guardTitle.textContent = '4. 🛡️ 同秒結標最多出手張數（防齊發抓包）：';
      var guardSub = d.createElement('div');
      guardSub.style.cssText = 'font-size:11px;color:#94a3b8;margin:4px 0 6px;line-height:1.45;';
      guardSub.textContent = '多卡同秒截止時強制錯開 300~470ms；已領先或超預算卡片不佔額度，優先保送「⭐優先」卡：';
      var capChips = d.createElement('div'); capChips.className = 'vp-chips';
      [
        { v: 1, t: '1 張 (最隱密)' },
        { v: 2, t: '2 張 (推薦)' },
        { v: 3, t: '3 張' },
        { v: 99, t: '不限 (僅錯開毫秒)' }
      ].forEach(function(opt) {
        var ch = d.createElement('span');
        ch.className = 'vp-chip' + (cfg.maxSim === opt.v ? ' sel' : '');
        ch.textContent = opt.t;
        ch.onclick = function() {
          cfg.maxSim = opt.v; saveCfg(); renderCfgTab(sec);
          showToast('🛡️ 已設定同秒最多出手：' + opt.t);
        };
        capChips.appendChild(ch);
      });
      guardBox.append(guardTitle, guardSub, capChips);

      var bHuman = d.createElement('button');
      bHuman.className = 'vp-btn ' + (cfg.humanGuard ? 'vp-btn-green' : 'vp-btn-slate'); bHuman.style.padding = '10px';
      bHuman.textContent = cfg.humanGuard
        ? '🧠 擬真視覺反應鎖 (230~380ms 防0.05s秒改抓包)：開啟中'
        : '🧠 擬真視覺反應鎖：已關閉（極速模式，風險較高）';
      bHuman.onclick = function() { cfg.humanGuard = !cfg.humanGuard; saveCfg(); renderCfgTab(sec); };

      var bQuiet = d.createElement('button');
      bQuiet.className = 'vp-btn ' + (cfg.quietSnipe ? 'vp-btn-green' : 'vp-btn-slate'); bQuiet.style.padding = '10px';
      bQuiet.textContent = cfg.quietSnipe
        ? '🕵️ 結標前 45 秒自動靜默（暫停背景巡邏防查帳）：開啟中'
        : '🕵️ 結標前 45 秒自動靜默：已關閉';
      bQuiet.onclick = function() { cfg.quietSnipe = !cfg.quietSnipe; saveCfg(); renderCfgTab(sec); };

      var bSkipSign = d.createElement('button');
      bSkipSign.className = 'vp-btn ' + (cfg.autoSkipSign ? 'vp-btn-green' : 'vp-btn-slate'); bSkipSign.style.padding = '10px';
      bSkipSign.textContent = cfg.autoSkipSign ? '🎁 自動瞬關首頁「簽到成功！」彈窗：開啟中' : '🎁 自動瞬關首頁「簽到成功！」彈窗：已關閉';
      bSkipSign.onclick = function() { cfg.autoSkipSign = !cfg.autoSkipSign; saveCfg(); renderCfgTab(sec); };

      var bSkipWon = d.createElement('button');
      bSkipWon.className = 'vp-btn ' + (cfg.autoSkipWon ? 'vp-btn-green' : 'vp-btn-slate'); bSkipWon.style.padding = '10px';
      bSkipWon.textContent = cfg.autoSkipWon ? '🔕 自動略過重複「稍後購買」得標彈窗：開啟中' : '🔔 自動略過重複「稍後購買」得標彈窗：已關閉';
      bSkipWon.onclick = function() { cfg.autoSkipWon = !cfg.autoSkipWon; saveCfg(); renderCfgTab(sec); };

      var bReloadAll = d.createElement('button');
      bReloadAll.className = 'vp-btn vp-btn-slate'; bReloadAll.style.padding = '10px';
      bReloadAll.textContent = '🔄 重新整理所有已連線搶標背景頁';
      bReloadAll.onclick = function() {
        Object.keys(workers).forEach(function(k) {
          var w = workers[k];
          if (w && w.ifr) { w.ifr.src = '/auction/' + k; w.s1 = 0; w.s2 = 0; w.inpEl = null; w.btnEl = null; }
        });
        showToast('已重新整理所有背景搶標連線！', '#2563eb');
      };

      wrap.append(bBackup, bTestBg, basicDiv, bSave, guardBox, bHuman, bQuiet, bSkipSign, bSkipWon, bReloadAll);
      sec.appendChild(wrap);
    }


    // === VIP 頂級會員引擎：策略群組、對手畫像、智慧頂標建議、自訂震動與音效、戰報損益、快照回滾 ===
    var strategyGroups = [];
    try { strategyGroups = JSON.parse(ls.getItem('vp_vip_groups_v1') || '[]') || []; } catch (e) { strategyGroups = []; }
    if (!Array.isArray(strategyGroups)) strategyGroups = [];

    function saveStrategyGroups() {
      try { ls.setItem('vp_vip_groups_v1', JSON.stringify(strategyGroups)); } catch (e) {}
    }

    var tradeLog = [];
    try { tradeLog = JSON.parse(ls.getItem('vp_vip_tradelog_v1') || '[]') || []; } catch (e) { tradeLog = []; }
    if (!Array.isArray(tradeLog)) tradeLog = [];

    function appendTradeLog(entry) {
      if (!entry) return;
      tradeLog.unshift({
        ts: entry.ts || nowTimeStr(),
        date: new Date().toISOString().slice(0, 10),
        id: String(entry.id || ''),
        nm: String(entry.nm || '').slice(0, 32),
        type: entry.type || 'BID', // 'WIN' | 'MISS' | 'BID' | 'DIRECT'
        price: Number(entry.price) || 0,
        cap: Number(entry.cap) || 0,
        diff: Number(entry.diff) || 0,
        note: String(entry.note || '')
      });
      if (tradeLog.length > 200) tradeLog.length = 200;
      try { ls.setItem('vp_vip_tradelog_v1', JSON.stringify(tradeLog)); } catch (e) {}
    }

    var snapshots = [];
    try { snapshots = JSON.parse(ls.getItem('vp_vip_snaps_v1') || '[]') || []; } catch (e) { snapshots = []; }
    if (!Array.isArray(snapshots)) snapshots = [];

    function createSnapshot(label) {
      var cleanWl = {};
      Object.keys(wl).forEach(function(k) {
        if (wl[k] && !wl[k].isSim && !wl[k].isBgTest) cleanWl[k] = JSON.parse(JSON.stringify(wl[k]));
      });
      snapshots.unshift({
        id: 'SNAP_' + Date.now(),
        time: new Date().toLocaleString('zh-TW', { hour12: false }),
        label: label || ('自動快照 #' + (snapshots.length + 1)),
        cfg: JSON.parse(JSON.stringify(cfg)),
        wl: cleanWl,
        groups: JSON.parse(JSON.stringify(strategyGroups))
      });
      if (snapshots.length > 15) snapshots.length = 15;
      try { ls.setItem('vp_vip_snaps_v1', JSON.stringify(snapshots)); } catch (e) {}
    }

    function restoreSnapshot(idx) {
      var sp = snapshots[idx];
      if (!sp) return false;
      Object.keys(sp.cfg || {}).forEach(function(k) {
        if (cfg[k] !== undefined) cfg[k] = sp.cfg[k];
      });
      saveCfg();
      Object.keys(wl).forEach(function(k) { delete wl[k]; });
      Object.keys(sp.wl || {}).forEach(function(k) { wl[k] = sp.wl[k]; });
      saveWl();
      strategyGroups = Array.isArray(sp.groups) ? JSON.parse(JSON.stringify(sp.groups)) : [];
      saveStrategyGroups();
      syncWorkers();
      emit('wlChange');
      return true;
    }

    // 自訂事件震動節奏 + WebAudio 輕量提示音
    function triggerVipHapticAndTone(kind) {
      var pattern = [120, 60, 120];
      var freq = 740;
      var dur = 0.12;
      if (kind === 'outbid') {
        pattern = cfg.vibeStyle === 'ultra' ? [180, 70, 180, 70, 260] : (cfg.vibeStyle === 'pulse' ? [140, 80, 140] : [110, 60, 110]);
        freq = 880;
        dur = 0.16;
      } else if (kind === 'countdown') {
        pattern = cfg.vibeStyle === 'ultra' ? [90, 50, 90, 50, 160] : [80, 50, 120];
        freq = 660;
        dur = 0.11;
      } else if (kind === 'newitem') {
        pattern = cfg.vibeStyle === 'ultra' ? [70, 50, 70, 50, 70] : [70, 60, 90];
        freq = 587;
        dur = 0.1;
      } else if (kind === 'win') {
        pattern = [100, 60, 100, 60, 240];
        freq = 987;
        dur = 0.22;
      }
      try {
        if (navigator.vibrate) navigator.vibrate(pattern);
      } catch (e) {}
      try {
        var AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          var ctx = new AudioCtx();
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, ctx.currentTime);
          gain.gain.setValueAtTime(0.03, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + dur + 0.02);
          setTimeout(function() { try { ctx.close(); } catch (e2) {} }, 400);
        }
      } catch (e) {}
    }

    function playWinCelebrationBanner(titleText, subText) {
      if (!cfg.winCelebration) return;
      var oldC = d.getElementById('vp-win-celeb');
      if (oldC) oldC.remove();
      var el = d.createElement('div');
      el.id = 'vp-win-celeb';
      el.className = 'vp-win-banner';
      el.innerHTML =
        '<div style="font-size:22px;">🏆</div>' +
        '<div style="flex:1;min-width:0;">' +
          '<div style="font-size:13px;font-weight:900;color:#fff;">' + (titleText || '恭喜成功得標！') + '</div>' +
          '<div style="font-size:11px;color:#d1fae5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + (subText || '') + '</div>' +
        '</div>';
      root.appendChild(el);
      setTimeout(function() {
        if (el && el.parentNode) {
          el.classList.add('hide');
          setTimeout(function() { if (el && el.parentNode) el.remove(); }, 450);
        }
      }, 3600);
    }

    // 對手行為畫像分析
    function getBidderProfile(who) {
      var w = cleanWho(who);
      if (!w) return null;
      var b = intelDB.bidders[w.toLowerCase()];
      if (!b) return { name: w, archetype: '觀察樣本不足', wins: 0, bids: 0, snipes: 0, maxP: 0, snipeRate: 0, lastNm: '' };
      var totalActs = Math.max(1, (b.bids || 0) + (b.wins || 0));
      var snipeRate = Math.round(((b.snipes || 0) / totalActs) * 100);
      var archetype = '穩健跟價型';
      if (snipeRate >= 50 || (b.snipes || 0) >= 3) archetype = '⚡ 尾盤偷襲型';
      else if ((b.bids || 0) >= 5 && snipeRate < 25) archetype = '📈 逐步墊高型';
      else if ((b.wins || 0) >= 3 && (b.maxP || 0) >= 3000) archetype = '💎 高預算重砲型';
      return {
        name: b.name || w,
        archetype: archetype,
        wins: b.wins || 0,
        bids: b.bids || 0,
        snipes: b.snipes || 0,
        maxP: b.maxP || 0,
        snipeRate: snipeRate,
        lastNm: b.lastNm || ''
      };
    }

    // 智慧頂標與風險建議引擎
    function getSmartBidAdvice(title, curPrice, capPrice, secLeft) {
      var stat = calcPriceStats(title, true, false);
      var base = curPrice > 0 ? curPrice : 0;
      if (!stat || stat.count === 0) {
        var fallbackCap = base > 0 ? Math.round(base * 1.2) : 1500;
        return {
          hasData: false,
          suggestedCap: fallbackCap,
          riskLevel: base > 0 && capPrice > 0 && capPrice > base * 1.45 ? '高風險（追價幅度大）' : '中立（缺乏歷史樣本）',
          tip: '尚無同款真實成交紀錄，建議先設保守頂標 $' + fmtNum(fallbackCap) + ' 並搭配尾刀壓秒。'
        };
      }
      var suggested = Math.round(stat.avg * 1.05);
      if (base > 0 && suggested <= base) suggested = base + Math.max(100, Math.round(base * 0.08));
      var riskLevel = '低風險（低於均價）';
      if (capPrice > 0) {
        if (capPrice > stat.max * 1.1) riskLevel = '⚠️ 高風險（高於歷史最高 $' + fmtNum(stat.max) + '）';
        else if (capPrice > stat.avg * 1.15) riskLevel = '⚡ 中高風險（高於均價 15%+）';
        else riskLevel = '✅ 穩健區間（貼近歷史均價）';
      }
      var urgencyTip = (secLeft !== undefined && secLeft <= 30) ? '結標倒數中，建議嚴守頂標避免情緒加價。' : '距離結標尚有時間，可先觀察對手出價節奏。';
      return {
        hasData: true,
        sampleCount: stat.count,
        avg: stat.avg,
        min: stat.min,
        max: stat.max,
        suggestedCap: suggested,
        riskLevel: riskLevel,
        tip: '歷史均價 $' + fmtNum(stat.avg) + '，建議頂標約 $' + fmtNum(suggested) + '。' + urgencyTip
      };
    }

    // 多商品策略群組連動檢查（同組任一商品得標或同組累計支出達上限，自動將同組其餘自動搶標轉為純看盤）
    function enforceStrategyGroups(triggerId, triggerPrice) {
      if (!strategyGroups.length) return;
      var changed = false;
      strategyGroups.forEach(function(grp) {
        if (!grp || !Array.isArray(grp.ids) || grp.ids.indexOf(String(triggerId)) === -1) return;
        var wonInGroup = grp.ids.some(function(gid) {
          var gItem = wl[gid];
          var gWorker = workers[gid];
          var gWinner = cleanWho((gItem && gItem.snap && gItem.snap.who) || (gWorker && gWorker.liveWho) || '');
          var isWon = Boolean(cfg.u && gWinner && gWinner.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1);
          var isEnded = Boolean((gItem && gItem.snap) || (gWorker && gWorker.ended));
          return isEnded && isWon;
        });
        var spentSum = 0;
        grp.ids.forEach(function(gid) {
          var gItem = wl[gid];
          var gWorker = workers[gid];
          var gWinner = cleanWho((gItem && gItem.snap && gItem.snap.who) || (gWorker && gWorker.liveWho) || '');
          var isWon = Boolean(cfg.u && gWinner && gWinner.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1);
          var gPrice = (gItem && gItem.snap && gItem.snap.p) || (gWorker && gWorker.lp) || 0;
          if (isWon && gPrice > 0) spentSum += gPrice;
        });

        var shouldPausePeers = (grp.stopOnWin && wonInGroup) || (grp.maxGroupBudget > 0 && spentSum >= grp.maxGroupBudget);
        if (shouldPausePeers) {
          grp.ids.forEach(function(gid) {
            if (gid !== String(triggerId) && wl[gid] && wl[gid].auto !== false && !wl[gid].snap) {
              wl[gid].auto = false;
              changed = true;
            }
          });
          if (changed) {
            showToast('🧩 策略群組「' + grp.name + '」已觸發聯動停火，其餘同組卡片轉為純看盤', '#7c3aed');
          }
        }
      });
      if (changed) {
        saveWl();
        syncWorkers();
        emit('wlChange');
      }
    }

    // 主題與視覺特效套用
    function applyVipTheme() {
      var panelBg = '#0b0f19', cardBg = '#1e293b', metricBg = '#0f172a', tabBg = '#161f33';
      if (cfg.themeMode === 'carbon') {
        panelBg = '#09090b'; cardBg = '#18181b'; metricBg = '#09090b'; tabBg = '#111113';
      } else if (cfg.themeMode === 'midnight') {
        panelBg = '#050816'; cardBg = '#111827'; metricBg = '#070b19'; tabBg = '#0c1222';
      }
      var themeStyle = d.getElementById('vp-vip-theme-el') || d.createElement('style');
      themeStyle.id = 'vp-vip-theme-el';
      themeStyle.textContent =
        '.vp-panel{background:' + panelBg + '!important}' +
        '.vp-tabs{background:' + tabBg + '!important}' +
        '.vp-wcard,.vp-mcard,.vp-modal{background:' + cardBg + '!important}' +
        '.vp-metrics,.vp-statbar,.vp-inp,.vp-dinp{background:' + metricBg + '!important}';
      if (!themeStyle.parentNode) d.head.appendChild(themeStyle);
    }

    function isAuctionEnded(id) {
      var sid = String(id || '');
      if (!sid) return false;
      var exist = wl[sid], w = workers[sid], mkt = marketMap[sid], intel = intelDB.items[sid];
      if ((exist && exist.snap) || (w && w.ended)) return true;
      if (mkt && mkt.ended !== undefined) return Boolean(mkt.ended);
      if (intel && intel.ended) return true;
      return false;
    }

    // === 主控台直接出價引擎（自訂加價 ＋ 指定金額 ＋ 頂標攔截 ＋ 狀態同步與二次確認）===
    var directBidState = {};

    function getDirectStep(k) {
      var st = directBidState[k];
      if (st && st.addStep > 0) return st.addStep;
      if (wl[k] && wl[k].dStep > 0) return wl[k].dStep;
      return cfg.directStep || 100;
    }

    function getCurrentLivePrice(k) {
      var w = workers[k];
      var mkt = marketMap[k];
      if (w && w.lp > 0) return w.lp;
      if (mkt && mkt.price > 0) return mkt.price;
      return 0;
    }

    function getCurrentLeader(k) {
      var w = workers[k];
      var mkt = marketMap[k];
      return cleanWho((w && w.liveWho) || (w && w.apiWho) || (mkt && mkt.who) || '');
    }

    function findBidInput(dc) {
      if (!dc) return null;
      var list = Array.from(dc.querySelectorAll('input')).filter(function(x) {
        if (x.closest('.vp-root') || x.type === 'hidden' || x.disabled) return false;
        var ph = x.placeholder || '';
        return ph.indexOf('至少') !== -1 || ph.indexOf('出價') !== -1 || x.type === 'number' || x.inputMode === 'numeric' || x.inputMode === 'decimal';
      });
      return list[0] || null;
    }

    function findBidButton(dc) {
      if (!dc) return null;
      var btns = Array.from(dc.querySelectorAll('button,[role="button"]')).filter(function(x) {
        if (x.closest('.vp-root') || x.id === 'vp-detail-hook') return false;
        var txt = (x.textContent || '').replace(/\s+/g, '');
        return txt.indexOf('立即出價') !== -1 || txt.indexOf('確認出價') !== -1 || txt.indexOf('送出出價') !== -1;
      });
      return btns[0] || null;
    }

    function dispatchNativeInputValue(win, inp, val) {
      if (!inp) return;
      var strVal = String(val);
      var iDoc = inp.ownerDocument || d;
      var iWin = (iDoc && iDoc.defaultView) || win || window;
      try {
        var proto = (iWin && iWin.HTMLInputElement && iWin.HTMLInputElement.prototype) || HTMLInputElement.prototype;
        var desc = Object.getOwnPropertyDescriptor(proto, 'value');
        if (desc && desc.set) desc.set.call(inp, strVal);
        else inp.value = strVal;
      } catch (e) {
        inp.value = strVal;
      }
      try {
        if (iWin.InputEvent) {
          inp.dispatchEvent(new iWin.InputEvent('input', { bubbles: true, cancelable: true, data: strVal, inputType: 'insertText' }));
        } else {
          inp.dispatchEvent(new iDoc.Event('input', { bubbles: true, cancelable: true }));
        }
      } catch (e) {
        try { inp.dispatchEvent(new iDoc.Event('input', { bubbles: true })); } catch (e2) {}
      }
      try { inp.dispatchEvent(new iDoc.Event('change', { bubbles: true, cancelable: true })); } catch (e) {}
    }

    function simulateUserTyping(win, inp, bidVal, cb) {
      var strVal = String(bidVal);
      var iDoc = inp.ownerDocument || d;
      var iWin = (iDoc && iDoc.defaultView) || win || window;
      try { inp.focus(); } catch (e) {}
      try { inp.dispatchEvent(new iDoc.FocusEvent('focusin', { bubbles: true })); } catch (e) {}

      // 先清空再逐字模擬按鍵與輸入事件，確保 React / 受控元件狀態同步
      dispatchNativeInputValue(iWin, inp, '');
      var idx = 0;
      function typeNextChar() {
        if (idx >= strVal.length) {
          try { inp.dispatchEvent(new iDoc.Event('blur', { bubbles: true })); } catch (e) {}
          try { inp.dispatchEvent(new iDoc.FocusEvent('focusout', { bubbles: true })); } catch (e) {}
          if (cb) cb();
          return;
        }
        var ch = strVal.charAt(idx++);
        var partial = strVal.slice(0, idx);
        var keyCode = ch.charCodeAt(0);
        try {
          inp.dispatchEvent(new iWin.KeyboardEvent('keydown', { key: ch, code: 'Digit' + ch, keyCode: keyCode, which: keyCode, bubbles: true }));
        } catch (e) {}
        dispatchNativeInputValue(iWin, inp, partial);
        try {
          inp.dispatchEvent(new iWin.KeyboardEvent('keyup', { key: ch, code: 'Digit' + ch, keyCode: keyCode, which: keyCode, bubbles: true }));
        } catch (e) {}
        setTimeout(typeNextChar, 22);
      }
      typeNextChar();
    }

    function forceDirectClick(btn) {
      if (!btn || !btn.isConnected) return;
      var bDoc = btn.ownerDocument || d;
      var bWin = bDoc.defaultView || window;
      var rect = { left: 40, top: 40, width: 120, height: 36 };
      try { rect = btn.getBoundingClientRect(); } catch (e) {}
      var cx = Math.round(rect.left + rect.width * 0.5);
      var cy = Math.round(rect.top + rect.height * 0.5);
      var evOpt = { bubbles: true, cancelable: true, view: bWin, clientX: cx, clientY: cy };
      try {
        if (bWin.PointerEvent) {
          btn.dispatchEvent(new bWin.PointerEvent('pointerdown', evOpt));
          btn.dispatchEvent(new bWin.PointerEvent('pointerup', evOpt));
        }
        btn.dispatchEvent(new bWin.MouseEvent('mousedown', evOpt));
        btn.dispatchEvent(new bWin.MouseEvent('mouseup', evOpt));
        btn.click();
      } catch (e) {
        try { btn.click(); } catch (e2) {}
      }
    }

    function waitBidOutcome(win, inp, btn, bidVal, leftAttempts, done) {
      setTimeout(function() {
        var dcNow = null, txtNow = '';
        try { dcNow = win && win.document; txtNow = (dcNow && dcNow.body && dcNow.body.innerText) || ''; } catch (e) {}
        var curPNow = extractPrice(((txtNow.indexOf('目前價格') !== -1 ? txtNow.split('目前價格')[1] : txtNow.split('最終價格')[1]) || '').slice(0, 40));
        var btnNow = findBidButton(dcNow) || btn;
        var inpNow = findBidInput(dcNow) || inp;
        var btnTxt = (btnNow && btnNow.textContent) || '';

        // 只要目前價格已跳升到 >= bidVal，或出現「出價成功」／「最高出價者」已更新，即代表伺服器已成功吃單
        if (txtNow.indexOf('出價成功') !== -1 || (curPNow > 0 && curPNow >= bidVal)) {
          done(true, txtNow, curPNow);
          return;
        }

        // 若還在「出價中...」或尚未出現結果且還有重試次數，繼續輪詢等待
        if (leftAttempts > 0 && (/出價中/.test(btnTxt) || txtNow.indexOf('出價必須高於目前價格') === -1)) {
          waitBidOutcome(win, inpNow, btnNow, bidVal, leftAttempts - 1, done);
          return;
        }

        // 若畫面出現「出價必須高於目前價格」且還有重試次數，重填數值再補按一次
        if (leftAttempts > 0 && txtNow.indexOf('出價必須高於目前價格') !== -1 && inpNow && btnNow && btnNow.isConnected && !btnNow.disabled) {
          simulateUserTyping(win, inpNow, bidVal, function() {
            setTimeout(function() {
              forceDirectClick(btnNow);
              waitBidOutcome(win, inpNow, btnNow, bidVal, leftAttempts - 1, done);
            }, 90);
          });
          return;
        }

        done(true, txtNow, curPNow);
      }, 280);
    }

    function triggerBidClickPair(win, w, inp, btn, bidVal, afterDone) {
      simulateUserTyping(win, inp, bidVal, function() {
        setTimeout(function() {
          if (!btn || !btn.isConnected) {
            if (afterDone) afterDone(false, '', 0);
            return;
          }
          forceDirectClick(btn);
          waitBidOutcome(win, inp, btn, bidVal, 8, afterDone);
        }, 90);
      });
    }

    function directBidFromConsole(k, opts) {
      opts = opts || {};
      var sid = String(k || '');
      var item = wl[sid];
      var w = workers[sid];
      if (!item || !w) {
        showToast('⚠️ 找不到此競標任務 #' + sid, '#dc2626');
        return;
      }
      if (item.isBgTest || item.snap || w.ended || isAuctionEnded(sid)) {
        showToast('🏁 商品已結標或為實測卡，無法直接出價', '#d97706');
        return;
      }

      var st = directBidState[sid] = directBidState[sid] || { addStep: getDirectStep(sid), lastTs: 0, busy: false };
      var now = Date.now();
      if (st.busy || (now - st.lastTs < 900)) {
        showToast('⏳ 直出處理中，請稍候 1 秒', '#d97706');
        return;
      }

      // 1. 防自頂攔截
      var leader = getCurrentLeader(sid);
      if (cfg.u && leader && leader.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1) {
        showToast('🛡️ 目前最高出價者已是你的帳號，已自動防自頂', '#2563eb');
        return;
      }

      // 2. 計算欲送出金額
      var curP = getCurrentLivePrice(sid);
      var addVal = Math.max(1, parseInt(opts.addAmt, 10) || getDirectStep(sid) || 100);
      var targetBid = opts.exactBid ? (parseInt(opts.exactBid, 10) || 0) : (curP > 0 ? (curP + addVal) : addVal);

      if (!targetBid || targetBid <= 0) {
        showToast('⚠️ 請輸入有效的出價金額', '#dc2626');
        return;
      }
      if (curP > 0 && targetBid <= curP) {
        showToast('⚠️ 出價 ($' + fmtNum(targetBid) + ') 必須高於目前價格 ($' + fmtNum(curP) + ')', '#dc2626');
        return;
      }

      // 3. 頂標攔截（超過設定頂標 item.m 直接擋下）
      if (item.m > 0 && targetBid > item.m) {
        showToast('🛑 頂標攔截！出價 $' + fmtNum(targetBid) + ' 超過頂標上限 $' + fmtNum(item.m), '#dc2626');
        return;
      }

      st.busy = true;
      st.lastTs = now;

      // 若仍在省電待命未掛載 iframe，先喚醒並掛載背景頁
      if (!w.ifr) {
        w.forceWake = true;
        mountWorkerIframe(sid, w);
        showToast('🔄 連線背景頁中，準備直出 $' + fmtNum(targetBid) + '...', '#2563eb');
      }

      var attempts = 0;
      function runSubmit() {
        attempts++;
        var win = null, dc = null;
        try { win = w.ifr && w.ifr.contentWindow; dc = win && win.document; } catch (e) {}

        var inp = (w.inpEl && w.inpEl.isConnected) ? w.inpEl : findBidInput(dc);
        var btn = (w.btnEl && w.btnEl.isConnected) ? w.btnEl : findBidButton(dc);

        // 取得背景頁最新即時價格與領先者，再次執行防自頂與頂標攔截複檢
        if (dc && dc.body) {
          var tx = dc.body.innerText || '';
          if (tx.indexOf('不在進行中') !== -1) {
            st.busy = false;
            showToast('🏁 競標已結束，無法送出出價', '#475569');
            return;
          }
          var liveWho = cleanWho(((tx.split('目前最高出價者')[1] || '').trim().split(NL)[0] || '').trim());
          if (cfg.u && liveWho && liveWho.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1) {
            st.busy = false;
            showToast('🛡️ 最新狀態顯示你已領先，已取消重複出價', '#2563eb');
            return;
          }
          var pk = tx.indexOf('目前價格') !== -1 ? '目前價格' : '最終價格';
          var p1 = extractPrice((tx.split(pk)[1] || '').slice(0, 40));
          var p2 = inp ? Math.max(0, extractPrice(inp.placeholder || '') - 1) : 0;
          var latestP = Math.max(p1, p2, curP);
          var finalBid = opts.exactBid ? targetBid : (latestP > 0 ? latestP + addVal : targetBid);

          if (item.m > 0 && finalBid > item.m) {
            st.busy = false;
            showToast('🛑 頂標攔截！最新計算出價 $' + fmtNum(finalBid) + ' 超過頂標 $' + fmtNum(item.m), '#dc2626');
            return;
          }
          targetBid = finalBid;
        }

        if (win && inp && btn && !btn.disabled) {
          w.inpEl = inp;
          w.btnEl = btn;
          triggerBidClickPair(win, w, inp, btn, targetBid, function(ok, finalTxt, newPrice) {
            st.busy = false;
            w.cacheKey = '';
            if (newPrice && newPrice > 0) {
              w.lp = newPrice;
              if (marketMap[sid]) marketMap[sid].price = newPrice;
            }
            var tStr = String(finalTxt || '');
            if (tStr.indexOf('出價成功') !== -1 || (newPrice && newPrice >= targetBid)) {
              showToast('✅ 主控台出價成功 $' + fmtNum(targetBid) + ' (#' + sid + ')', '#059669');
              pushIntelFeed('MY', '✅ 主控台直出成功：' + item.nm.slice(0, 14) + ' 出價 $' + fmtNum(targetBid), sid, targetBid);
              appendTradeLog({ id: sid, nm: item.nm, type: 'DIRECT', price: targetBid, cap: item.m, diff: item.m > 0 ? (item.m - targetBid) : 0, note: '主控台直接出價' });
            } else if (tStr.indexOf('出價必須高於目前價格') !== -1) {
              showToast('⚠️ 網站仍判定出價未高於目前價格（請至原頁確認金額）', '#d97706');
            } else {
              showToast('⚡ 主控台已送出出價 $' + fmtNum(targetBid) + ' (#' + sid + ')', '#059669');
              pushIntelFeed('MY', '⚡ 主控台直出：' + item.nm.slice(0, 14) + ' 出價 $' + fmtNum(targetBid), sid, targetBid);
            }
          });
          return;
        }

        if (attempts < 32) {
          setTimeout(runSubmit, 250);
        } else {
          st.busy = false;
          showToast('❌ 背景出價元件尚未就緒，可點「↗原頁」手動出價', '#dc2626');
        }
      }

      setTimeout(runSubmit, w.ifr ? 40 : 400);
    }

    function openBidModal(id, nm, img, curPrice) {
      var sid = String(id), exist = wl[sid];
      if (isAuctionEnded(sid)) {
        showToast('🏁 此商品已結標截止，無法再設定頂標！', '#d97706');
        return;
      }
      var mktIt = marketMap[sid] || {};
      var cardTitle = nm || (exist && exist.nm) || mktIt.nm || (intelDB.items[sid] && intelDB.items[sid].nm) || ('商品 #' + sid);
      var baseP = curPrice || (workers[sid] && workers[sid].lp > 0 ? workers[sid].lp : 0) || mktIt.price || 0;
      var refStat = calcPriceStats(cardTitle, true, false);
      var initBid = exist ? exist.m : (baseP > 0 ? baseP + 500 : (refStat && refStat.avg > 0 ? refStat.avg : 1000));
      var initAuto = exist ? exist.auto !== false : true;
      var initPrio = Boolean(exist && exist.prio);
      var initStep = (exist && exist.s) ? exist.s : 0;
      var bestImg = mktIt.domImg || img || (exist && exist.img) || mktIt.img || (intelDB.items[sid] && intelDB.items[sid].img) || '';

      modalBg.innerHTML = '';
      var box = d.createElement('div'); box.className = 'vp-modal';
      var hdr = d.createElement('div'); hdr.style.cssText = 'display:flex;gap:10px;align-items:center;margin-bottom:10px;';
      var tb = createThumbBox(46); setThumbSrc(tb.img, bestImg, null);
      var hInfo = d.createElement('div'); hInfo.style.flex = '1';
      hInfo.innerHTML = '<div style="font-size:14px;font-weight:800;color:#fff;margin-bottom:3px;">' + cardTitle + '</div>' +
        '<div style="font-size:12px;color:#fbbf24;">' + (baseP > 0 ? '目前價格：NT$ ' + fmtNum(baseP) : '商品編號：#' + sid) + '</div>';
      hdr.append(tb.box, hInfo);

      var liveLeader = getCurrentLeader(sid);
      var bidderProf = getBidderProfile(liveLeader);
      var adviceObj = getSmartBidAdvice(cardTitle, baseP, initBid, workers[sid] ? workers[sid].sec : 999);
      var intelHint = d.createElement('div');
      intelHint.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:7px;padding:8px 9px;margin-bottom:10px;font-size:11px;line-height:1.5;';
      var profLine = bidderProf
        ? ('<div style="margin-top:4px;color:#c084fc;">🕵️ 最高出價者 <b>' + bidderProf.name + '</b>：' + bidderProf.archetype + '（偷襲率 ' + bidderProf.snipeRate + '% · 最高 $' + fmtNum(bidderProf.maxP) + '）</div>')
        : '';
      var advLine = '<div style="margin-top:4px;color:#4ade80;">🧠 <b>智慧建議：</b>' + adviceObj.tip + ' <span style="color:#fbbf24;">[' + adviceObj.riskLevel + ']</span></div>';
      if (refStat && refStat.count > 0) {
        intelHint.innerHTML = '📡 <b style="color:#38bdf8;">情報站真實成交 (' + refStat.count + '筆)：</b>均價 <b style="color:#fbbf24;">NT$ ' + fmtNum(refStat.avg) + '</b>（最低 $' + fmtNum(refStat.min) + ' ~ 最高 $' + fmtNum(refStat.max) + '）' + advLine + profLine;
      } else {
        intelHint.innerHTML = '📡 <span style="color:#94a3b8;">情報站尚無同款真實成交紀錄（已自動排除無人出價流標品）</span>' + advLine + profLine;
      }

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
      if (refStat && refStat.avg > 0) {
        var avgChip = d.createElement('span'); avgChip.className = 'vp-chip';
        avgChip.style.borderColor = '#38bdf8'; avgChip.style.color = '#38bdf8';
        avgChip.textContent = '套用均價 $' + fmtNum(refStat.avg);
        avgChip.onclick = function() { inp.value = String(refStat.avg); };
        chips.appendChild(avgChip);
      }
      if (adviceObj && adviceObj.suggestedCap > 0) {
        var smartChip = d.createElement('span'); smartChip.className = 'vp-chip';
        smartChip.style.borderColor = '#4ade80'; smartChip.style.color = '#4ade80';
        smartChip.textContent = '🧠 建議頂標 $' + fmtNum(adviceObj.suggestedCap);
        smartChip.onclick = function() { inp.value = String(adviceObj.suggestedCap); };
        chips.appendChild(smartChip);
      }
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
          id: sid, m: mVal || 999999, nm: cardTitle, img: bestImg,
          s: initStep, dStep: exist ? exist.dStep : 0, auto: initAuto, prio: initPrio, snap: null
        };
        if (workers[sid]) {
          workers[sid].ended = false;
          workers[sid].cacheKey = '';
        }
        saveWl(); syncWorkers(); emit('wlChange');
        pollActiveApiForSleepers(true);
        try { if (stageIfr && stageIfr.contentDocument) injectDetailBanner(stageIfr.contentDocument); } catch (e) {}
        modalBg.style.display = 'none';
        if (!isMini && activeTab !== 'market' && activeTab !== 'intel') {
          switchTab('watch');
        }
        showToast(initAuto ? ('✅ 已鎖定頂標 $' + fmtNum(mVal) + (initPrio ? ' (⭐優先保送)' : '')) : '👁️ 已加入純看盤監控！');
      };

      foot.appendChild(btnCancel);
      if (exist) {
        var btnDel = d.createElement('button'); btnDel.className = 'vp-btn vp-btn-red'; btnDel.style.padding = '11px 12px'; btnDel.textContent = '移除';
        btnDel.onclick = function() {
          delete wl[sid]; delete waveShots[sid]; saveWl(); syncWorkers(); emit('wlChange');
          try { if (stageIfr && stageIfr.contentDocument) injectDetailBanner(stageIfr.contentDocument); } catch (e) {}
          modalBg.style.display = 'none'; showToast('已移除該商品監控', '#475569');
        };
        foot.appendChild(btnDel);
      }
      foot.appendChild(btnSave);
      box.append(hdr, intelHint, modeRow, bidSection, foot);
      modalBg.appendChild(box); modalBg.style.display = 'flex';
    }

    function injectDetailBanner(doc) {
      if (!doc || !doc.body) return;
      var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '';
      var m = winPath.match(/\/auction\/(\d+)/);
      var existBtn = doc.getElementById('vp-detail-hook');
      if (!m) {
        if (existBtn) existBtn.remove();
        return;
      }
      var cid = m[1];
      var bTxt = doc.body.textContent || '';
      var bidBtn = Array.from(doc.querySelectorAll('button')).find(function(b) {
        return !b.closest('.vp-root') && b.id !== 'vp-detail-hook' && /立即出價/.test(b.textContent || '');
      });
      var isDetailEnded = Boolean(!bidBtn || /不在進行中|已截止/.test(bTxt) || (marketMap[cid] && marketMap[cid].ended));
      if (isDetailEnded) {
        if (existBtn) existBtn.remove();
        return;
      }
      var inp = Array.from(doc.querySelectorAll('input')).find(function(x) {
        return !x.closest('.vp-root') && (/至少|出價|金額/.test(x.placeholder || '') || x.type === 'number');
      });
      var anchorEl = inp || bidBtn;
      if (!anchorEl || !anchorEl.parentElement) return;
      if (!existBtn) {
        existBtn = doc.createElement('button');
        existBtn.id = 'vp-detail-hook';
        existBtn.type = 'button';
        existBtn.style.cssText = 'width:100%;margin-bottom:8px;padding:9px 10px;border-radius:7px;border:0;font-size:12.5px;font-weight:900;cursor:pointer;text-align:center;box-shadow:0 3px 10px rgba(0,0,0,.35);';
        anchorEl.parentElement.insertBefore(existBtn, anchorEl);
      }
      existBtn.onclick = function(e) {
        e.preventDefault(); e.stopPropagation();
        var fullTxt = doc.body.innerText || '';
        var cTitle = ((fullTxt.split('分享這個')[0] || '').trim().split(NL).pop() || '').trim();
        var cPrice = extractPrice((fullTxt.split('目前價格')[1] || '').slice(0, 40));
        var realSrc = findProductImg(doc);
        openBidModal(cid, cTitle || ('商品 #' + cid), realSrc, cPrice);
      };
      var watched = wl[cid];
      var nextBg = watched ? (watched.auto !== false ? '#059669' : '#2563eb') : '#f59e0b';
      var nextCol = watched ? '#fff' : '#000';
      var nextTxt = watched
        ? (watched.auto !== false ? ('🎯 已鎖定搶標 (頂標 $' + fmtNum(watched.m) + ') — 點此修改') : '👁️ 純看盤監控中 — 點此修改')
        : '⚡ 點此設頂標・自動壓秒搶標（附情報站真實成交均價）';
      if (existBtn.style.background !== nextBg) existBtn.style.background = nextBg;
      if (existBtn.style.color !== nextCol) existBtn.style.color = nextCol;
      if (existBtn.textContent !== nextTxt) existBtn.textContent = nextTxt;
    }

    function mountWorkerIframe(k, w) {
      if (!w || w.ifr || w.ended || (wl[k] && (wl[k].snap || wl[k].isBgTest))) return;
      var ifr = d.createElement('iframe');
      ifr.className = 'vp-ifr';
      ifr.src = '/auction/' + k;
      d.body.appendChild(ifr);
      w.ifr = ifr;
      w.mountedAt = Date.now();
      w.inpEl = null;
      w.btnEl = null;
      w.cacheKey = '';
    }

    function unmountWorkerIframe(w) {
      if (!w || !w.ifr) return;
      try { w.ifr.src = 'about:blank'; w.ifr.remove(); } catch (e) {}
      w.ifr = null;
      w.inpEl = null;
      w.btnEl = null;
    }

    function manageLazyIframes() {
      var now = Date.now();
      var candidates = [];
      Object.keys(workers).forEach(function(k) {
        var w = workers[k], it = wl[k];
        if (!w || !it || it.isBgTest || it.snap || w.ended) {
          if (w && w.ifr) unmountWorkerIframe(w);
          return;
        }
        var mkt = marketMap[k];
        if (mkt && mkt.endTs && mkt.endTs > 0 && !w.ifr) {
          w.apiEndTs = mkt.endTs;
          w.lp = mkt.price || w.lp;
          w.apiWho = mkt.who || w.apiWho;
          if (mkt.ended && mkt.endTs < now - 3000) {
            w.ended = true;
            it.snap = { p: mkt.price || 0, who: cleanWho(mkt.who) };
            saveWl();
            return;
          }
        }
        var estSec = w.ifr ? w.sec : (w.apiEndTs ? Math.max(0, Math.ceil((w.apiEndTs - now) / 1000)) : 9999999);
        if (!w.ifr) w.sec = estSec;

        // 未知結標時間的編號在加入 2.5 秒後即自動掛載檢查真偽
        var unknownTooLong = (!w.apiEndTs && (now - w.createdAt > 2500));
        if (w.forceWake || estSec <= cfg.lazySec || unknownTooLong) {
          candidates.push({ k: k, w: w, prio: it.prio ? 1 : 0, sec: estSec });
        } else if (w.ifr && !w.forceWake && estSec > cfg.lazySec + 60) {
          unmountWorkerIframe(w);
        }
      });

      candidates.sort(function(a, b) {
        if (a.sec <= 45 || b.sec <= 45) return a.sec - b.sec;
        if (b.prio !== a.prio) return b.prio - a.prio;
        return a.sec - b.sec;
      });

      var limit = Math.max(cfg.maxIfr, cfg.maxSim, 2);
      candidates.forEach(function(c, idx) {
        if (idx < limit || c.w.forceWake) {
          if (!c.w.ifr) mountWorkerIframe(c.k, c.w);
        } else if (c.w.ifr && c.sec > 60) {
          unmountWorkerIframe(c.w);
        }
      });
    }

    var lastSleeperPoll = 0;
    function pollActiveApiForSleepers(force) {
      var now = Date.now();
      var hasActiveWl = Object.keys(wl).some(function(k) { return wl[k] && !wl[k].snap && !wl[k].isBgTest; });
      if (!hasActiveWl && !force) return;
      if (!force && (now - lastSleeperPoll < 22000 || (cfg.quietSnipe && snipeQuietActive))) return;
      lastSleeperPoll = now;

      var uNull = { json: null, meta: { values: ['undefined'] } };
      var uAct = '/api/trpc/auction.getActive?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uNull }));
      fetch(uAct, { credentials: 'include', cache: 'no-store' })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(j) {
          if (!j) return;
          var entry = Array.isArray(j) ? j[0] : j;
          var d0 = (entry && entry.result && entry.result.data !== undefined) ? entry.result.data : entry;
          var pay = (d0 && d0.json !== undefined) ? d0.json : d0;
          var arr = Array.isArray(pay) ? pay : (pay && Array.isArray(pay.data) ? pay.data : null);
          if (!arr) return;
          marketStats.active = arr.length;
          marketStats.synced = true;
          arr.forEach(function(nd) {
            if (!nd || !nd.id) return;
            var sid = String(nd.id);
            var rawEnd = nd.endTime || nd.end_time || nd.endsAt || nd.endAt || '';
            var endTs = typeof rawEnd === 'number' ? (rawEnd < 1e12 ? rawEnd * 1000 : rawEnd) : Date.parse(rawEnd);
            var rawP = nd.currentPrice ?? nd.current_price ?? nd.startPrice ?? 0;
            var pr = Math.ceil(parseFloat(String(rawP).replace(/,/g, '')) || 0);
            var who = cleanWho(nd.highestBidderUsername || nd.highestBidderName || nd.winnerName || (nd.highestBidder && (nd.highestBidder.username || nd.highestBidder.name)) || '');
            var im = resolveImg(nd.imageUrl || nd.image || nd.images || '');
            var prev = marketMap[sid] || {};
            marketMap[sid] = {
              id: sid, nm: (nd.title || nd.name || prev.nm || '').trim(),
              img: prev.domImg || im || prev.img || '', domImg: prev.domImg || '',
              price: pr || prev.price || 0, who: who || prev.who || '',
              ended: false, endTs: endTs || prev.endTs || 0
            };
            if (workers[sid] && endTs) {
              workers[sid].apiEndTs = endTs;
              if (!workers[sid].ifr) {
                workers[sid].lp = pr;
                workers[sid].apiWho = who;
              }
            }
          });
          intelBooted = true;
          manageLazyIframes();
          emit('marketChange');
        })
        .catch(function() {});
    }

    function syncWorkers() {
      Object.keys(workers).forEach(function(k) {
        if (!wl[k]) {
          unmountWorkerIframe(workers[k]);
          if (workers[k].card) workers[k].card.remove();
          delete workers[k];
        }
      });
      var keys = Object.keys(wl);
      watchEmpty.style.display = keys.length === 0 ? 'block' : 'none';

      keys.forEach(function(k) {
        var item = wl[k], w = workers[k];
        if (!w) {
          var card = d.createElement('div'); card.className = 'vp-wcard';
          var topRow = d.createElement('div'); topRow.style.cssText = 'display:flex;gap:10px;align-items:center;';
          var tb = createThumbBox(46);
          var titleWrap = d.createElement('div'); titleWrap.style.flex = '1';
          var titleEl = d.createElement('div'); titleEl.className = 'vp-wtitle'; titleEl.textContent = item.nm;
          var statusEl = d.createElement('span'); statusEl.className = 'vp-status'; statusEl.textContent = '同步倒數中...';
          titleWrap.append(titleEl, statusEl); topRow.append(tb.box, titleWrap);

          var metrics = d.createElement('div'); metrics.className = 'vp-metrics';
          var mPrice = d.createElement('div'), mCd = d.createElement('div'), mTarget = d.createElement('div');
          metrics.append(mPrice, mCd, mTarget);

          var actRow = d.createElement('div'); actRow.className = 'vp-actions';

          var bPrio = d.createElement('button');
          bPrio.onclick = function() {
            if (!wl[k] || wl[k].snap || (workers[k] && workers[k].ended)) return;
            wl[k].prio = !wl[k].prio; saveWl();
            showToast(wl[k].prio ? '⭐ 已設為同秒優先保送卡！' : '☆ 已改回一般順位', wl[k].prio ? '#7c3aed' : '#475569');
          };

          var bEdit = d.createElement('button'); bEdit.className = 'vp-btn vp-btn-gold'; bEdit.textContent = '✏️頂標';
          bEdit.onclick = function() {
            var cur = wl[k];
            if (!cur) return;
            if (cur.isBgTest) { showToast('🧪 此為 90 秒背景常駐實測卡！', '#7c3aed'); return; }
            if (cur.snap || (workers[k] && workers[k].ended)) { showToast('🏁 此商品已結標截止，無法修改頂標', '#475569'); return; }
            openBidModal(k, cur.nm, cur.img, workers[k] ? workers[k].lp : 0);
          };

          var bPlus = d.createElement('button'); bPlus.className = 'vp-btn vp-btn-slate'; bPlus.textContent = '+$500';
          bPlus.onclick = function() {
            if (!wl[k] || wl[k].snap || (workers[k] && workers[k].ended)) return;
            wl[k].m = (wl[k].m || 0) + 500;
            if (!wl[k].isBgTest) wl[k].auto = true;
            saveWl();
            if (workers[k]) { workers[k].s1 = (workers[k].sec <= 1 ? 1 : 0); workers[k].s2 = 0; }
            showToast('⚡ 已加碼頂標至 $' + fmtNum(wl[k].m));
          };

          var bToggle = d.createElement('button'); bToggle.className = 'vp-btn vp-btn-slate';
          bToggle.onclick = function() {
            if (!wl[k] || wl[k].snap || (workers[k] && workers[k].ended)) return;
            if (wl[k].isBgTest) { showToast('🧪 實測卡固定為安全看盤模式（絕不出價）', '#7c3aed'); return; }
            wl[k].auto = !wl[k].auto; saveWl();
            showToast(wl[k].auto ? '⚡ 已切換為自動壓秒搶標' : '👁️ 已切換為純看盤模式', '#2563eb');
          };

          var bOpen = d.createElement('button'); bOpen.className = 'vp-btn vp-btn-slate'; bOpen.textContent = '↗原頁';
          bOpen.onclick = function() {
            if (wl[k] && wl[k].isBgTest) { showToast('🧪 此為本地常駐實測卡，現在可鎖屏測試讀秒！', '#7c3aed'); return; }
            stageNavigate('/auction/' + k);
          };

          var bDel = d.createElement('button'); bDel.className = 'vp-btn vp-btn-slate'; bDel.textContent = '✕';
          bDel.onclick = function() {
            delete wl[k]; delete waveShots[k]; delete directBidState[k]; saveWl(); syncWorkers(); emit('wlChange');
          };

          actRow.append(bPrio, bEdit, bPlus, bToggle, bOpen, bDel);

          // 主控台直接出價列（自訂加價 ＋ 指定金額直出 ＋ 頂標攔截）
          var directRow = d.createElement('div');
          directRow.className = 'vp-direct-row';

          var dStepInp = d.createElement('input');
          dStepInp.type = 'number';
          dStepInp.inputMode = 'numeric';
          dStepInp.className = 'vp-dinp';
          dStepInp.title = '自訂加價額度 (NT$)';
          dStepInp.value = String(getDirectStep(k));
          dStepInp.style.cssText = 'width:64px;color:#fbbf24;';

          var bDirectAdd = d.createElement('button');
          bDirectAdd.className = 'vp-btn vp-btn-green';
          bDirectAdd.style.cssText = 'flex:1;padding:6px 6px;';
          bDirectAdd.textContent = '⚡+$' + fmtNum(getDirectStep(k)) + '直出';

          function syncStepFromInput(commitToStorage) {
            var raw = String(dStepInp.value || '').trim();
            var parsed = parseInt(raw, 10);
            var validV = parsed > 0 ? parsed : 0;
            bDirectAdd.textContent = validV > 0 ? ('⚡+$' + fmtNum(validV) + '直出') : '⚡加價直出';
            if (commitToStorage) {
              var finalV = validV > 0 ? validV : (cfg.directStep || 100);
              if (d.activeElement !== dStepInp) dStepInp.value = String(finalV);
              bDirectAdd.textContent = '⚡+$' + fmtNum(finalV) + '直出';
              directBidState[k] = directBidState[k] || { lastTs: 0, busy: false };
              directBidState[k].addStep = finalV;
              if (wl[k]) { wl[k].dStep = finalV; saveWl(); }
            }
          }

          dStepInp.addEventListener('input', function() { syncStepFromInput(false); });
          dStepInp.addEventListener('change', function() { syncStepFromInput(true); });
          dStepInp.addEventListener('blur', function() { syncStepFromInput(true); });

          bDirectAdd.onclick = function() {
            var addV = Math.max(1, parseInt(dStepInp.value, 10) || getDirectStep(k));
            directBidFromConsole(k, { addAmt: addV });
          };

          var dExactInp = d.createElement('input');
          dExactInp.type = 'number';
          dExactInp.inputMode = 'numeric';
          dExactInp.className = 'vp-dinp';
          dExactInp.placeholder = '指定價';
          dExactInp.style.cssText = 'width:76px;color:#e2e8f0;';

          var bDirectExact = d.createElement('button');
          bDirectExact.className = 'vp-btn vp-btn-blue';
          bDirectExact.style.cssText = 'padding:6px 8px;';
          bDirectExact.textContent = '🎯直出';
          bDirectExact.onclick = function() {
            var exV = parseInt(dExactInp.value, 10) || 0;
            if (!exV) { showToast('請先在左側輸入指定出價金額', '#d97706'); return; }
            directBidFromConsole(k, { exactBid: exV });
          };

          directRow.append(dStepInp, bDirectAdd, dExactInp, bDirectExact);
          card.append(topRow, metrics, actRow, directRow);
          watchList.appendChild(card);

          var mkt = marketMap[k] || {};
          var wObj = workers[k] = {
            id: k, ifr: null, inpEl: null, btnEl: null,
            card: card, imgEl: tb.img, imgOk: false,
            titleEl: titleEl, statusEl: statusEl, mPrice: mPrice, mCd: mCd, mTarget: mTarget,
            bToggle: bToggle, bPrio: bPrio, bEdit: bEdit, bPlus: bPlus, bOpen: bOpen, bDel: bDel,
            directRow: directRow, dStepInp: dStepInp, bDirectAdd: bDirectAdd, actMode: '', needSlot: false,
            createdAt: Date.now(), mountedAt: 0, forceWake: false,
            apiEndTs: mkt.endTs || 0, apiWho: mkt.who || '', liveWho: mkt.who || '',
            s1: 0, s2: 0, st1: 0, fb: 0, fa: 0, t2: 0, t1: 0, lcd: -1, lp: mkt.price || -1,
            priceChangedAt: 0, reactDelay: 260, clicking: false,
            sec: 9999999, ended: Boolean(item.snap), endTick: 0,
            hd: 60 + Math.floor(Math.random() * 440),
            td: 180 + Math.floor(Math.random() * 300),
            r: 1, cacheKey: ''
          };
          setThumbSrc(tb.img, mkt.domImg || item.img || mkt.img, wObj);
        } else {
          w.s1 = (w.sec <= 1 ? 1 : 0); w.s2 = 0; w.st1 = 0;
          w.hd = 60 + Math.floor(Math.random() * 440);
          w.td = 180 + Math.floor(Math.random() * 300);
        }
      });
      manageLazyIframes();
      updateCoreBadges();
    }

    function setIframeInput(win, inp, val) {
      dispatchNativeInputValue(win, inp, val);
    }

    function humanClickButton(w, btn) {
      if (!btn || w.clicking) return;
      w.clicking = true;
      var bDoc = btn.ownerDocument || d;
      var bWin = bDoc.defaultView || window;
      var rect = { left: 20, top: 20, width: 80, height: 32 };
      try { rect = btn.getBoundingClientRect(); } catch (e) {}
      var cx = Math.round(rect.left + rect.width * (0.3 + Math.random() * 0.4));
      var cy = Math.round(rect.top + rect.height * (0.3 + Math.random() * 0.4));
      var evOpt = { bubbles: true, cancelable: true, view: bWin, clientX: cx, clientY: cy };

      try {
        if (bWin.PointerEvent) btn.dispatchEvent(new bWin.PointerEvent('pointerdown', evOpt));
        btn.dispatchEvent(new bWin.MouseEvent('mousedown', evOpt));
      } catch (e) {}

      var holdMs = 45 + Math.floor(Math.random() * 41);
      setTimeout(function() {
        w.clicking = false;
        if (!btn.isConnected) return;
        try {
          if (bWin.PointerEvent) btn.dispatchEvent(new bWin.PointerEvent('pointerup', evOpt));
          btn.dispatchEvent(new bWin.MouseEvent('mouseup', evOpt));
          btn.click();
        } catch (e) {
          try { btn.click(); } catch (e2) {}
        }
      }, holdMs);
    }

    // 每日簽到與得標彈窗極速關閉（支援首頁 MutationObserver 50ms 瞬關）
    var lastSignDismiss = 0, stageSignObs = null, signObsTimer = 0;
    function dismissModalsLight(doc, isStage, now) {
      if (!doc || !doc.body) return;
      var bTxt = doc.body.textContent || '';
      if ((!isStage || cfg.autoSkipWon) && bTxt.indexOf('稍後購買') !== -1) {
        var btns = doc.querySelectorAll('button');
        for (var i = 0; i < btns.length; i++) {
          if ((btns[i].textContent || '').trim() === '稍後購買') { btns[i].click(); break; }
        }
      }
      if (isStage && cfg.autoSkipSign && (now - lastSignDismiss > 350) && bTxt.indexOf('簽到成功') !== -1) {
        var nodes = doc.querySelectorAll('h2,h3,h4,p,div,span');
        for (var j = 0; j < nodes.length; j++) {
          var nd = nodes[j];
          if (nd.children.length === 0 && (nd.textContent || '').trim().indexOf('簽到成功') === 0) {
            var modalEl = nd.parentElement;
            for (var up = 0; modalEl && modalEl !== doc.body && up < 6; up++) {
              var mTxt = modalEl.textContent || '';
              if (mTxt.indexOf('每日簽到') !== -1 && mTxt.length < 320) {
                var mBtns = Array.from(modalEl.querySelectorAll('button,[role="button"]'));
                var closeBtn = mBtns.find(function(b) {
                  var bt = (b.textContent || '').trim();
                  return bt === '' || bt === '✕' || bt === '×' || bt === 'X' || bt === '關閉' || bt === '確定';
                }) || mBtns.find(function(b) { return !/前往|抽獎|購買|儲值/.test((b.textContent || '').trim()); });
                if (!closeBtn && modalEl.firstElementChild) {
                  var svgs = modalEl.firstElementChild.querySelectorAll('svg');
                  if (svgs.length) closeBtn = svgs[svgs.length - 1].closest('button,div,span') || svgs[svgs.length - 1].parentElement;
                }
                if (closeBtn) {
                  lastSignDismiss = now;
                  var drawM = mTxt.match(/(\d+)\s*次免費抽獎/), todayKey = new Date().toDateString();
                  if (ls.getItem('vp_sign_day') !== todayKey) {
                    ls.setItem('vp_sign_day', todayKey);
                    showToast('🎁 今日已自動完成簽到' + (drawM ? '（獲得 ' + drawM[1] + ' 次免費抽）' : ''));
                  }
                  closeBtn.click();
                  return;
                }
              }
              modalEl = modalEl.parentElement;
            }
            break;
          }
        }
      }
    }

    function bindStageSignObserver(sd) {
      if (!sd || !sd.body) return;
      try {
        if (stageSignObs) { stageSignObs.disconnect(); stageSignObs = null; }
        var p = (sd.defaultView && sd.defaultView.location && sd.defaultView.location.pathname) || '/';
        if (p !== '/') return;
        stageSignObs = new MutationObserver(function() {
          if (!cfg.autoSkipSign || signObsTimer) return;
          signObsTimer = setTimeout(function() {
            signObsTimer = 0;
            dismissModalsLight(sd, true, Date.now());
          }, 40);
        });
        stageSignObs.observe(sd.body, { childList: true, subtree: true });
      } catch (e) {}
    }

    function updateCoreBadges() {
      if (regTabs.watch) regTabs.watch.setLabel('🎯 搶標(' + Object.keys(wl).length + ')');
    }

    stageIfr.addEventListener('load', function() {
      try {
        var sd = stageIfr.contentDocument;
        if (sd) {
          bindStageSignObserver(sd);
          dismissModalsLight(sd, true, Date.now());
          injectDetailBanner(sd);
          setTimeout(function() { if (stageIfr.contentDocument) injectDetailBanner(stageIfr.contentDocument); }, 800);
        }
        emit('stageLoad', stageIfr);
      } catch (e) {}
    });

    function refreshAllDirectStepUI() {
      Object.keys(workers).forEach(function(wk) {
        var ww = workers[wk];
        if (!ww) return;
        var stVal = getDirectStep(wk);
        if (ww.dStepInp && d.activeElement !== ww.dStepInp) {
          ww.dStepInp.value = String(stVal);
        }
        if (ww.bDirectAdd) {
          var liveInpV = ww.dStepInp ? (parseInt(ww.dStepInp.value, 10) || 0) : 0;
          var showV = (d.activeElement === ww.dStepInp && liveInpV > 0) ? liveInpV : stVal;
          ww.bDirectAdd.textContent = '⚡+$' + fmtNum(showV) + '直出';
        }
      });
    }

    function syncCardActionMode(o, mode) {
      if (!o || o.actMode === mode) return;
      o.actMode = mode;
      var showBidBtns = (mode === 'active');
      var dispBid = showBidBtns ? '' : 'none';
      if (o.bPrio) o.bPrio.style.display = dispBid;
      if (o.bEdit) o.bEdit.style.display = dispBid;
      if (o.bPlus) o.bPlus.style.display = dispBid;
      if (o.bToggle) o.bToggle.style.display = dispBid;
      if (o.directRow) o.directRow.style.display = showBidBtns ? 'flex' : 'none';
      if (o.bOpen) {
        o.bOpen.style.display = (mode === 'invalid' || mode === 'bgtest') ? 'none' : '';
        o.bOpen.textContent = (mode === 'ended') ? '↗ 查看結標' : '↗原頁';
      }
      if (o.bDel) {
        o.bDel.textContent = (mode === 'active') ? '✕' : '✕ 移除';
      }
    }

    var lastStageCheckTs = 0, lastSortTs = 0, lastStageHref = '';

    function coreTick() {
      var now = Date.now();

      Object.keys(waveShots).forEach(function(wk) {
        if (now - waveShots[wk] > 5000) delete waveShots[wk];
      });

      if (now - lastStageCheckTs >= 1200) {
        lastStageCheckTs = now;
        try {
          var sw = stageIfr.contentWindow, sd = sw && sw.document;
          if (sw && sw.location && sw.location.href && sw.location.href !== 'about:blank' && sw.location.href !== lastStageHref) {
            lastStageHref = sw.location.href;
            bindStageSignObserver(sd);
            try { history.replaceState(null, '', sw.location.pathname + sw.location.search + sw.location.hash); } catch (e) {}
          }
          if (sd && sd.body) {
            dismissModalsLight(sd, true, now);
            injectDetailBanner(sd);
          }
        } catch (e) {}
        manageLazyIframes();
        pollActiveApiForSleepers(false);
      }

      var keys = Object.keys(workers);
      var leadCnt = 0, activeCnt = 0, winCnt = 0, minSec = 9999999, minCdStr = '', urgentAlert = '';
      var hasNearSnipe = false;

      for (var idx = 0; idx < keys.length; idx++) {
        var k = keys[idx], o = workers[k], item = wl[k];
        if (!item || !o) continue;

        var isAuto = item.auto !== false, isPrio = Boolean(item.prio);
        var toggleTxt = isAuto ? '⚡自動' : '👁️看盤';
        if (o.bToggle.textContent !== toggleTxt) o.bToggle.textContent = toggleTxt;
        var prioCls = 'vp-btn ' + (isPrio ? 'vp-btn-purple' : 'vp-btn-slate');
        var prioTxt = isPrio ? '⭐優先' : '☆一般';
        if (o.bPrio.className !== prioCls) o.bPrio.className = prioCls;
        if (o.bPrio.textContent !== prioTxt) o.bPrio.textContent = prioTxt;

        // -1. 模擬演練卡（本地計時，零網路請求）
        if (item.isSim && !item.snap) {
          var remSimMs = (item.simEndTs || 0) - now;
          if (remSimMs <= 0) {
            o.ended = true;
            o.sec = 0;
            var wonSim = Boolean(isPrio || (item.simPrice + 10 <= item.m));
            var finalSimP = wonSim ? Math.min(item.m, (item.simPrice || 1500) + 10) : (item.simPrice || 1500);
            item.snap = { p: finalSimP, who: wonSim ? cfg.u : (item.simWho || 'rival_pro') };
            if (wonSim) {
              notifyNative('🎉 恭喜成功得標（演練）！', item.nm + ' 成交 NT$ ' + fmtNum(finalSimP), true);
              playWinCelebrationBanner('🏆 模擬演練得標！', item.nm + ' · NT$ ' + fmtNum(finalSimP));
              appendTradeLog({ id: k, nm: item.nm, type: 'WIN', price: finalSimP, cap: item.m, diff: Math.max(0, item.m - finalSimP), note: 'VIP 模擬演練' });
              enforceStrategyGroups(k, finalSimP);
            } else {
              appendTradeLog({ id: k, nm: item.nm, type: 'MISS', price: finalSimP, cap: item.m, diff: finalSimP - item.m, note: 'VIP 模擬演練錯失' });
            }
          } else {
            syncCardActionMode(o, 'bgtest');
            activeCnt++;
            var simSec = Math.ceil(remSimMs / 1000);
            o.sec = simSec;
            var simCd = simSec + 's';
            if (simSec < minSec) { minSec = simSec; minCdStr = simCd; }
            if (simSec <= 10) urgentAlert = '🎭 演練倒數 ' + simCd + ' · ' + item.nm.slice(0, 10);
            if ((simSec === 10 || simSec === 5) && (!o.notifiedSimCd || !o.notifiedSimCd[simSec])) {
              o.notifiedSimCd = o.notifiedSimCd || {};
              o.notifiedSimCd[simSec] = true;
              notifyNative('⏳ 結標倒數 ' + simSec + ' 秒（演練）！', item.nm + ' · NT$ ' + fmtNum(item.simPrice || 0), true);
            }
            var simGlow = Boolean(cfg.snipeGlow && simSec <= 10);
            var simCardCls = 'vp-wcard' + (simGlow ? ' vp-snipe-glow' : '');
            if (o.card.className !== simCardCls) o.card.className = simCardCls;
            var simKey = 'SIM|' + simSec + '|' + (simGlow ? 1 : 0);
            if (o.cacheKey !== simKey) {
              o.cacheKey = simKey;
              o.card.style.borderLeftColor = isPrio ? '#a855f7' : '#f59e0b';
              o.statusEl.style.background = '#7c3aed';
              o.statusEl.style.color = '#fff';
              o.statusEl.textContent = '🎭 模擬演練進行中' + (isPrio ? '（⭐優先保送）' : '（一般順位）');
              o.mPrice.innerHTML = '模擬出價<div class="vp-mval">NT$ ' + fmtNum(item.simPrice || 0) + '</div><div style="color:#c084fc;">對手: ' + (item.simWho || 'rival') + '</div>';
              o.mCd.innerHTML = '演練倒數<div class="vp-mval" style="color:' + (simSec <= 10 ? '#f87171' : '#fbbf24') + ';">' + simCd + '</div>';
              o.mTarget.innerHTML = '設定頂標<div class="vp-mval">NT$ ' + fmtNum(item.m) + '</div>';
            }
            continue;
          }
        }

        // 0. 專屬 90 秒背景常駐與鎖屏實測卡
        if (item.isBgTest && !item.snap) {
          var remTestMs = (item.testEndTs || 0) - now;
          if (remTestMs <= 0) {
            o.ended = true;
            o.sec = 0;
            item.snap = { p: 1688, who: cfg.u, testDone: true };
            showToast('🎉 90秒背景常駐實測完成！已發送得標震動通知', '#059669');
            notifyNative('🎉 背景常駐實測通過！', '90 秒倒數準時歸零，背景防休眠與得標推播震動一切正常！', true);
          } else {
            syncCardActionMode(o, 'bgtest');
            activeCnt++;
            var tSec = Math.ceil(remTestMs / 1000);
            o.sec = tSec;
            var tCd = tSec + 's';
            if (tSec < minSec) { minSec = tSec; minCdStr = tCd; }
            if (tSec <= 20) urgentAlert = '🧪 常駐實測倒數 ' + tCd + '（可鎖屏測試震動）';
            var tKey = 'BGTEST|' + tSec;
            if (o.cacheKey !== tKey) {
              o.cacheKey = tKey;
              o.card.style.borderLeftColor = '#a855f7';
              o.statusEl.style.background = '#7c3aed';
              o.statusEl.style.color = '#fff';
              o.statusEl.textContent = '🧪 常駐守護實測中！請下拉看通知或鎖屏40秒驗證讀秒';
              o.mPrice.innerHTML = '測試價格<div class="vp-mval">NT$ 1,688</div><div style="color:#c084fc;">本地安全演練</div>';
              o.mCd.innerHTML = '實測倒數<div class="vp-mval" style="color:' + (tSec <= 15 ? '#f87171' : '#4ade80') + ';">' + tCd + '</div>';
              o.mTarget.innerHTML = '守護狀態<div class="vp-mval" style="color:#38bdf8;">通知常駐中</div><div style="color:#94a3b8;">歸零觸發震動</div>';
            }
            continue;
          }
        }

        // 1. 已結標或無效編號快照態
        if (item.snap && !o.ifr) {
          o.needSlot = false;
          if (!o.imgOk && !item.snap.invalid && !item.snap.testDone) {
            var mImg = marketMap[k] && (marketMap[k].domImg || marketMap[k].img);
            if (mImg && !badImgs[mImg]) setThumbSrc(o.imgEl, mImg, o);
          }
          var sp0 = item.snap;
          if (sp0.invalid) {
            syncCardActionMode(o, 'invalid');
            var invKey = 'INV|' + k;
            if (o.cacheKey !== invKey) {
              o.cacheKey = invKey;
              o.card.style.borderLeftColor = '#ef4444';
              o.statusEl.style.background = '#dc2626';
              o.statusEl.style.color = '#fff';
              o.statusEl.textContent = '❌ 競標商品不存在或已移除（請點 ✕ 清除）';
              o.mPrice.innerHTML = '商品狀態<div class="vp-mval" style="color:#f87171;">無此編號</div><div style="color:#94a3b8;">#' + k + '</div>';
              o.mCd.innerHTML = '結標倒數<div class="vp-mval" style="color:#94a3b8;">無效</div>';
              o.mTarget.innerHTML = '監控模式<div class="vp-mval" style="color:#94a3b8;">已停用</div>';
            }
            continue;
          }
          syncCardActionMode(o, sp0.testDone ? 'bgtest' : 'ended');
          var meSnap = Boolean(sp0.testDone || (cfg.u && sp0.who && sp0.who.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1));
          if (meSnap && !sp0.testDone) winCnt++;
          var snapKey = 'SNAP|' + sp0.p + '|' + sp0.who + '|' + item.m + '|' + (isPrio ? 1 : 0) + '|' + (sp0.testDone ? 1 : 0);
          if (o.cacheKey !== snapKey) {
            o.cacheKey = snapKey;
            o.card.style.borderLeftColor = meSnap ? '#10b981' : '#64748b';
            o.statusEl.style.background = meSnap ? '#059669' : '#475569';
            o.statusEl.style.color = '#fff';
            o.statusEl.textContent = sp0.testDone
              ? '✅ 90秒背景常駐與推播震動實測通過！（點 ✕ 移除）'
              : (meSnap ? ('🎉 恭喜得標！省下 $' + fmtNum(Math.max(0, item.m - sp0.p))) : '🏁 已結標截止');
            o.mPrice.innerHTML = '最終價格<div class="vp-mval">NT$ ' + fmtNum(sp0.p) + '</div><div style="color:#94a3b8;">' + (sp0.testDone ? '實測完成' : ('得標: ' + (cleanWho(sp0.who) || '流標'))) + '</div>';
            o.mCd.innerHTML = '結標倒數<div class="vp-mval" style="color:#94a3b8;">已截止</div>';
            o.mTarget.innerHTML = '你的頂標<div class="vp-mval">NT$ ' + fmtNum(item.m) + '</div>';
          }
          continue;
        }

        // 2. 省電待命態（距離結標 > 3 分鐘，免開背景 Iframe）
        if (!o.ifr) {
          syncCardActionMode(o, 'active');
          activeCnt++;
          o.needSlot = false;
          var slpSec = o.apiEndTs ? Math.max(0, Math.ceil((o.apiEndTs - now) / 1000)) : 9999999;
          o.sec = slpSec;
          var slpCd = fmtSecStr(slpSec);
          if (slpSec < minSec) { minSec = slpSec; minCdStr = slpCd; }
          var slpP = o.lp > 0 ? o.lp : ((marketMap[k] && marketMap[k].price) || 0);
          var slpWho = cleanWho(o.apiWho || (marketMap[k] && marketMap[k].who)) || '尚無出價';
          o.liveWho = slpWho;
          var slpMe = Boolean(cfg.u && slpWho.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1);
          if (slpMe) leadCnt++;

          var slpKey = 'SLP|' + slpP + '|' + slpWho + '|' + slpCd + '|' + item.m + '|' + (isAuto ? 1 : 0) + '|' + (isPrio ? 1 : 0);
          if (o.cacheKey !== slpKey) {
            o.cacheKey = slpKey;
            o.card.style.borderLeftColor = slpMe ? '#3b82f6' : '#0ea5e9';
            o.statusEl.style.background = '#0f172a';
            o.statusEl.style.color = '#38bdf8';
            o.statusEl.textContent = '💤 省電待命（剩 ' + Math.round(cfg.lazySec / 60) + ' 分鐘內自動掛載熱機）';
            o.mPrice.innerHTML = '目前價格<div class="vp-mval">NT$ ' + fmtNum(slpP) + '</div><div style="color:' + (slpMe ? '#38bdf8' : '#94a3b8') + ';">' + slpWho + '</div>';
            o.mCd.innerHTML = '結標倒數<div class="vp-mval" style="color:#fbbf24;">' + slpCd + '</div>';
            o.mTarget.innerHTML = (isAuto ? (isPrio ? '⭐優先頂標' : '頂標上限') : '監控模式') + '<div class="vp-mval">' + (isAuto ? ('NT$ ' + fmtNum(item.m)) : '純看盤') + '</div><div style="color:#64748b;">API 監控中</div>';
          }
          continue;
        }

        // 3. 背景 Iframe 熱機實戰態
        var win = null, dc = null;
        try { win = o.ifr.contentWindow; dc = win && win.document; } catch (e) {}
        var tx = (dc && dc.body) ? (dc.body.innerText || '') : '';

        // 精準攔截不存在或已被移除之無效編號（避免卡死在省電待命畫面）
        if (tx && /競標商品不存在|這個商品可能已被移除|找不到該競標/.test(tx)) {
          o.ended = true;
          o.needSlot = false;
          unmountWorkerIframe(o);
          item.snap = { p: 0, who: '', invalid: true };
          saveWl();
          showToast('⚠️ 編號 #' + k + ' 競標商品不存在！', '#dc2626');
          continue;
        }

        // 網頁尚在載入中：保持 activeCnt 計數不斷線，並即時更新狀態為載入中
        if (!tx || tx.indexOf('$') === -1) {
          syncCardActionMode(o, 'active');
          activeCnt++;
          var ldSec = o.apiEndTs ? Math.max(0, Math.ceil((o.apiEndTs - now) / 1000)) : 9999999;
          o.sec = ldSec;
          var ldCd = fmtSecStr(ldSec);
          if (ldSec < minSec) { minSec = ldSec; minCdStr = ldCd; }
          var ldElapsed = Math.floor((now - (o.mountedAt || now)) / 1000);
          var ldKey = 'LOAD|' + Math.min(ldElapsed, 20) + '|' + ldCd + '|' + item.m;
          if (o.cacheKey !== ldKey) {
            o.cacheKey = ldKey;
            o.card.style.borderLeftColor = '#f59e0b';
            o.statusEl.style.background = '#d97706';
            o.statusEl.style.color = '#000';
            o.statusEl.textContent = '🔄 背景熱機連線載入中...';
            o.mPrice.innerHTML = '目前價格<div class="vp-mval">載入中</div><div style="color:#94a3b8;">連線 #' + k + '</div>';
            o.mCd.innerHTML = '結標倒數<div class="vp-mval" style="color:#fbbf24;">' + ldCd + '</div>';
            o.mTarget.innerHTML = (isAuto ? '頂標上限' : '監控模式') + '<div class="vp-mval">' + (isAuto ? ('NT$ ' + fmtNum(item.m)) : '純看盤') + '</div><div style="color:#fbbf24;">熱機中</div>';
          }
          if (o.mountedAt && (now - o.mountedAt > 18000)) {
            o.mountedAt = now;
            try { o.ifr.src = '/auction/' + k; } catch (e) {}
          }
          continue;
        }

        dismissModalsLight(dc, false, now);

        if (!o.imgOk) {
          var fSrc = findProductImg(dc);
          if (fSrc) { item.img = fSrc; setThumbSrc(o.imgEl, fSrc, o); saveWl(); }
        }
        var realNm = ((tx.split('分享這個')[0] || '').trim().split(NL).pop() || '').trim();
        if (realNm && realNm.indexOf('CARDSVIZLATI') === -1 && realNm !== item.nm) {
          item.nm = realNm; o.titleEl.textContent = realNm; saveWl();
        }

        if (!o.inpEl || !o.inpEl.isConnected) {
          o.inpEl = Array.from(dc.querySelectorAll('input')).find(function(x) { return (x.placeholder || '').indexOf('至少') !== -1; }) || null;
        }
        if (!o.btnEl || !o.btnEl.isConnected) {
          o.btnEl = Array.from(dc.querySelectorAll('button')).find(function(x) { return (x.textContent || '').indexOf('立即出價') !== -1; }) || null;
        }
        var inp = o.inpEl, btn = o.btnEl;
        var ed = Boolean(!btn || !inp || tx.indexOf('不在進行中') !== -1);

        var pk = tx.indexOf('目前價格') !== -1 ? '目前價格' : '最終價格';
        var p1 = extractPrice((tx.split(pk)[1] || '').slice(0, 40));
        var p2 = inp ? Math.max(0, extractPrice(inp.placeholder || '') - 1) : 0;
        var p = ed ? p1 : Math.max(p1, p2);

        var rawT = ((tx.split('結束時間與倒數')[1] || '').split('目前最高出價者')[0] || '').trim().split(NL).pop().trim() || '';
        var cd = (ed || !rawT || rawT.indexOf('/') !== -1) ? '已截止' : rawT;
        var sec = ed ? 9999999 : parseSec(cd);
        o.sec = sec;

        var rawWho = ((tx.split('目前最高出價者')[1] || '').trim().split(NL)[0] || '').trim();
        var who = cleanWho(rawWho) || '尚無出價';
        o.liveWho = who;
        var isMe = Boolean(cfg.u && who.toLowerCase().indexOf(cfg.u.toLowerCase()) !== -1);

        var stepMax = item.s || cfg.s;
        if (p !== o.lp) {
          var prevP = o.lp;
          o.lp = p;
          o.r = Math.floor(Math.random() * stepMax) + 1;
          if (prevP > 0 && p > prevP) {
            o.priceChangedAt = now;
            o.reactDelay = 230 + Math.floor(Math.random() * 151);
            if (!ed && who !== '尚無出價') {
              var sniped = (!isMe && sec <= 5);
              recordBidderAct(who, p, item.nm, false, sniped, k);
              pushIntelFeed(
                sniped ? 'SNIPE' : (isMe ? 'MY' : 'BID'),
                (sniped ? '⚡壓秒偷襲！' : '📈出價異動：') + item.nm.slice(0, 12) + ' 升至 $' + fmtNum(p) + ' (+' + (p - prevP) + ' · ' + who + '｜剩' + cd + ')',
                k, p
              );
              if (!isMe) {
                if (o.lastOutbidPrice !== p) {
                  o.lastOutbidPrice = p;
                  var outbidBody = item.nm + ' 升至 NT$ ' + fmtNum(p) + '（' + who + '）';
                  if (isAuto && item.m > 0 && p > item.m) {
                    outbidBody += ' · 已超頂標 $' + fmtNum(item.m);
                  } else if (o.wasMe) {
                    outbidBody += ' · 你的領先已被超越';
                  }
                  notifyNative('🚨 出價被超越！', outbidBody, true);
                }
              }
              if (!isMe && isAuto && p >= item.m) {
                notifyNative('⚠️ 對手出價已達頂標上限', item.nm + ' 目前 NT$ ' + fmtNum(p) + ' (' + who + ')', true);
              }
            }
          }
        }

        var nextBid = Math.min(p + o.r, item.m), addAmt = nextBid - p;
        var borderCol = '#f59e0b', badgeBg = '#f59e0b', badgeCol = '#000', statusTxt = '';

        if (ed) {
          syncCardActionMode(o, 'ended');
          o.ended = true; o.needSlot = false;
          if (isMe) winCnt++;
          borderCol = isMe ? '#10b981' : '#64748b';
          badgeBg = isMe ? '#059669' : '#475569';
          badgeCol = '#fff';
          statusTxt = isMe ? ('🎉 恭喜得標！比頂標省 $' + fmtNum(Math.max(0, item.m - p))) : '🏁 已結標截止';
          if (!o.endTick) {
            o.endTick = now;
            var endWinner = who === '尚無出價' ? '' : who;
            recordIntelItem(k, item.nm, p, endWinner, true, item.img);
            pushIntelFeed(
              isMe ? 'MY' : 'BID',
              (isMe ? '🏆 恭喜得標：' : '🏁 結標紀錄：') + item.nm.slice(0, 14) + (endWinner ? (' 成交 $' + fmtNum(p) + ' (' + endWinner + ')') : ' 流標未售'),
              k, p
            );
            if (isMe) {
              notifyNative('🎉 恭喜成功得標！', item.nm + ' 得標價 NT$ ' + fmtNum(p), true);
              playWinCelebrationBanner('🎉 恭喜成功得標！', item.nm + ' · 成交 NT$ ' + fmtNum(p));
              appendTradeLog({ id: k, nm: item.nm, type: 'WIN', price: p, cap: item.m, diff: Math.max(0, item.m - p), note: '自動壓秒得標' });
              enforceStrategyGroups(k, p);
            } else if (isAuto) {
              appendTradeLog({ id: k, nm: item.nm, type: 'MISS', price: p, cap: item.m, diff: p - item.m, note: endWinner ? ('對手 ' + endWinner + ' 得標') : '流標未售' });
            }
          }
          if (now - o.endTick > 1800 && o.ifr) {
            item.snap = { p: p, who: who === '尚無出價' ? '' : who };
            saveWl();
            unmountWorkerIframe(o);
          }
        } else {
          syncCardActionMode(o, 'active');
          activeCnt++;
          if (isMe) o.wasMe = true;
          if (isAuto && sec <= 45) hasNearSnipe = true;
          if (sec < minSec) { minSec = sec; minCdStr = cd; }
          if (sec <= 15) urgentAlert = '🔥 ' + item.nm.slice(0, 9) + ' 倒數 ' + cd + ' ($' + fmtNum(p) + ')';

          if ((isAuto || item.prio || wl[k]) && sec > 0 && sec <= 30) {
            o.notifiedCd = o.notifiedCd || {};
            var cdMilestones = [30, 10, 5];
            for (var mIdx = 0; mIdx < cdMilestones.length; mIdx++) {
              var targetSec = cdMilestones[mIdx];
              if (sec <= targetSec && !o.notifiedCd[targetSec]) {
                o.notifiedCd[targetSec] = true;
                var leadNote = isMe ? '（目前領先）' : (isAuto && p + 1 <= item.m ? '（準備壓秒）' : '（未領先）');
                notifyNative(
                  '⏳ 結標倒數 ' + sec + ' 秒！',
                  item.nm + ' · NT$ ' + fmtNum(p) + leadNote,
                  true
                );
                break;
              }
            }
          }

          o.needSlot = Boolean(isAuto && !isMe && !o.s2 && (p + 1 <= item.m));
          var wg = o.needSlot ? evalWaveGuard(k, sec) : { blocked: false, slotIdx: 0, peersCnt: 1 };

          var effHd = wg.slotIdx === 0 ? o.hd : (wg.slotIdx === 1 ? Math.min(760, o.hd + 340) : Math.min(890, o.hd + 590));
          var effTd = wg.slotIdx === 0 ? o.td : (wg.slotIdx === 1 ? Math.min(740, o.td + 240) : Math.min(860, o.td + 400));
          var hs = ((2000 - effHd) / 1000).toFixed(2);
          var ts = ((1000 - effTd) / 1000).toFixed(2);

          if (sec === 2 && !o.t2) o.t2 = now;
          if (sec <= 1) {
            if (!o.t1) o.t1 = (o.lcd === 2) ? now : (now - effTd);
            if (!o.t2 || (now - o.t1 >= effTd)) o.s1 = 1;
          }
          o.lcd = sec;

          if (!isAuto) {
            if (inp && inp.value !== '' && !(directBidState[k] && directBidState[k].busy)) inp.value = '';
            borderCol = '#6366f1'; badgeBg = '#4f46e5'; badgeCol = '#fff';
            statusTxt = '👁️ 純看盤熱機監控中（可手動點下方直出）';
          } else if (o.s2) {
            borderCol = '#10b981'; badgeBg = '#059669'; badgeCol = '#fff';
            statusTxt = '⚡ 已擊發 ' + ts + 's 極限尾刀 ($' + fmtNum(o.fb) + ')';
          } else if (isMe) {
            leadCnt++;
            if (sec <= 2 && !o.s1) o.s1 = 1;
            if (inp && inp.value !== '') inp.value = '';
            borderCol = '#3b82f6'; badgeBg = '#2563eb'; badgeCol = '#fff';
            statusTxt = o.s1 ? ('👑 首刀領先！警戒 ' + ts + 's 尾刀') : '🛡️ 防自頂保護：你是最高價 (不佔額度)';
          } else if (p + 1 <= item.m) {
            if (wg.blocked) {
              if (inp && inp.value !== '') inp.value = '';
              borderCol = '#8b5cf6'; badgeBg = '#6d28d9'; badgeCol = '#fff';
              statusTxt = '🛡️ 同秒防抓包讓位（上限' + cfg.maxSim + '張 · 點⭐優先可插隊）';
            } else {
              if (inp.getAttribute('inputmode') !== 'none') inp.setAttribute('inputmode', 'none');

              var reactionReady = !cfg.humanGuard || !o.priceChangedAt || (now - o.priceChangedAt >= o.reactDelay);

              if (sec <= 12 && reactionReady && inp.value !== String(nextBid) && !(directBidState[k] && directBidState[k].busy)) {
                setIframeInput(win, inp, nextBid);
              }

              var want1 = !o.s1 && ((sec === 2 && (now - o.t2 >= effHd)) || (sec === 1 && o.t2 > 0 && (now - o.t1 < effTd)));
              var want2 = o.s1 && !o.s2 && (now - o.st1 >= 360) && ((sec === 1 && (now - o.t1 >= effTd)) || sec === 0);

              if ((want1 || want2) && reactionReady && !o.clicking && now >= nextAllowedShotTs) {
                if (inp.value !== String(nextBid)) setIframeInput(win, inp, nextBid);
                if (want1) { o.s1 = 1; o.st1 = now; } else o.s2 = 1;
                o.fb = nextBid; o.fa = addAmt;
                nextAllowedShotTs = now + 300 + Math.floor(Math.random() * 170);
                waveShots[k] = now;
                humanClickButton(o, btn);
              }

              var slotTag = wg.peersCnt > 1 ? (' [順位#' + (wg.slotIdx + 1) + '錯開]') : '';
              if (o.s1) {
                borderCol = '#f97316'; badgeBg = '#ea580c'; badgeCol = '#fff';
                statusTxt = '🔥 警戒偷襲！待命 $' + fmtNum(nextBid) + '，準時 ' + ts + 's 尾刀' + slotTag;
              } else {
                borderCol = isPrio ? '#a855f7' : '#f59e0b';
                badgeBg = isPrio ? '#7c3aed' : '#f59e0b';
                badgeCol = isPrio ? '#fff' : '#000';
                statusTxt = (isPrio ? '⭐優先｜' : '⚡熱機｜') + hs + 's首刀 + ' + ts + 's尾刀' + slotTag;
              }
            }
          } else {
            if (inp && inp.value !== '') inp.value = '';
            borderCol = '#ef4444'; badgeBg = '#dc2626'; badgeCol = '#fff';
            statusTxt = '⚠️ 超出頂標 $' + fmtNum(p - item.m) + '（已停火，可點 +$500 加碼）';
          }
        }

        var sniperWarn = (!isMe && isSniperWho(who)) ? ' ⚠️壓秒客' : '';
        var shouldGlow = Boolean(cfg.snipeGlow && !ed && isAuto && sec > 0 && sec <= 10);
        var glowCls = 'vp-wcard' + (shouldGlow ? ' vp-snipe-glow' : '');
        if (o.card.className !== glowCls) o.card.className = glowCls;
        var ck = [p, who, sniperWarn, cd, item.m, nextBid, statusTxt, isAuto, isPrio, shouldGlow ? 1 : 0].join('|');
        if (o.cacheKey !== ck) {
          o.cacheKey = ck;
          o.card.style.borderLeftColor = borderCol;
          o.statusEl.style.background = badgeBg;
          o.statusEl.style.color = badgeCol;
          o.statusEl.textContent = statusTxt;
          o.mPrice.innerHTML = '目前價格<div class="vp-mval">NT$ ' + fmtNum(p) + '</div><div style="color:' + (isMe ? '#38bdf8' : (sniperWarn ? '#f87171' : '#94a3b8')) + ';overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + who + sniperWarn + '</div>';
          o.mCd.innerHTML = '結標倒數<div class="vp-mval" style="color:' + (sec <= 10 ? '#f87171' : '#fbbf24') + ';">' + cd + '</div>';
          o.mTarget.innerHTML = (isAuto ? (isPrio ? '⭐優先頂標' : '頂標上限') : '監控模式') +
            '<div class="vp-mval">' + (isAuto ? ('NT$ ' + fmtNum(item.m)) : '純看盤') + '</div>' +
            '<div style="color:#94a3b8;">' + (isAuto && !ed && !isMe && p + 1 <= item.m ? ('預備 $' + fmtNum(nextBid) + ' · 餘裕 $' + fmtNum(Math.max(0, item.m - p))) : (ed ? '已結束' : (isMe ? '目前領先' : '待命中'))) + '</div>';
        }
      }

      snipeQuietActive = hasNearSnipe;

      var activeEl = d.activeElement;
      var isTypingInUi = Boolean(activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA') && (panel.contains(activeEl) || modalBg.contains(activeEl)));

      if (!isMini && activeTab === 'watch' && !isTypingInUi && now - lastSortTs >= 2200 && keys.length > 1) {
        lastSortTs = now;
        keys.slice().sort(function(a, b) {
          var sa = workers[a].sec || 9999999, sb = workers[b].sec || 9999999;
          if (sa !== sb) return sa - sb;
          return ((wl[b] && wl[b].prio) ? 1 : 0) - ((wl[a] && wl[a].prio) ? 1 : 0);
        }).forEach(function(k) { watchList.appendChild(workers[k].card); });
      }

      var capBadge = cfg.maxSim >= 99 ? '同秒不限' : ('同秒上限' + cfg.maxSim + '張');
      var statStr = '進行中 ' + activeCnt + ' · 領先 ' + leadCnt + (winCnt ? (' · 得標 ' + winCnt) : '') + ' · 🛡️' + capBadge;
      if (watchStats.textContent !== statStr) watchStats.textContent = statStr;

      var soldTotal = Object.keys(intelDB.items).filter(function(k) {
        var it = intelDB.items[k];
        return it && it.ended && cleanWho(it.who);
      }).length;
      var barTxt = urgentAlert || ('👑 VIP v6.6 ｜ 搶標 ' + activeCnt + ' 張' + (minCdStr ? (' ｜ 最近: ' + minCdStr) : ' ｜ 實價庫 ' + soldTotal + ' 筆'));
      if (barLeft.textContent !== barTxt) barLeft.textContent = barTxt;

      syncNativeService(activeCnt, minSec, barTxt);

      var nextMs = 900;
      if (minSec <= 10) nextMs = 25;
      else if (minSec <= 45) nextMs = 90;
      else if (minSec <= cfg.lazySec + 15) nextMs = 240;

      window.__vpCoreTimer = setTimeout(coreTick, nextMs);
    }

    window.VP_CORE = {
      ver: 6.6,
      cfg: cfg,
      saveCfg: saveCfg,
      wl: wl,
      saveWl: saveWl,
      workers: workers,
      syncWorkers: syncWorkers,
      marketMap: marketMap,
      marketStats: marketStats,
      intelDB: intelDB,
      badImgs: badImgs,
      cdnBases: cdnBases,
      imgPrefixes: imgPrefixes,
      isQuietSnipe: function() { return Boolean(cfg.quietSnipe && snipeQuietActive); },
      markIntelBooted: function() { intelBooted = true; },
      fmtNum: fmtNum,
      cleanWho: cleanWho,
      extractPrice: extractPrice,
      extractWinnerFromTxt: extractWinnerFromTxt,
      resolveImg: resolveImg,
      recordCdnOrigin: recordCdnOrigin,
      createThumbBox: createThumbBox,
      setThumbSrc: setThumbSrc,
      findProductImg: findProductImg,
      recordIntelItem: recordIntelItem,
      recordBidderAct: recordBidderAct,
      pushIntelFeed: pushIntelFeed,
      isSniperWho: isSniperWho,
      calcPriceStats: calcPriceStats,
      saveIntelLazy: saveIntelLazy,
      showToast: showToast,
      notifyNative: notifyNative,
      isAuctionEnded: isAuctionEnded,
      openBidModal: openBidModal,
      directBidFromConsole: directBidFromConsole,
      stageNavigate: stageNavigate,
      getStageIframe: function() { return stageIfr; },
      getModalBg: function() { return modalBg; },
      registerTab: registerTab,
      switchTab: switchTab,
      setMini: setMini,
      isMini: function() { return isMini; },
      getActiveTab: function() { return activeTab; },
      on: function(evt, fn) { if (listeners[evt]) listeners[evt].push(fn); }
    };

    window.VP_SHOW = function() { setMini(!isMini); };

    barLeft.textContent = '👑 VIP v6.6 啟動中...';
    syncWorkers();
    pollActiveApiForSleepers(true);
    switchTab('watch');
    coreTick();

    try { window.dispatchEvent(new CustomEvent('vp-core-ready')); } catch (e) {}
  }

  if (window.wrappedJSObject && !window.__vpCorePage63) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpCorePage63=1;(' + VP_CORE_BOOT.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpCorePage63 === 1) return;
    } catch (e) {}
  }
  VP_CORE_BOOT();
})();
