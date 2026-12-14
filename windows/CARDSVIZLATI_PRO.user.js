// ==UserScript==
// @name         CARDSVIZLATI PRO VVVIP
// @namespace    https://cards.vizlati.com/
// @version      6.6.24
// @description  CARDSVIZLATI PRO 戰情室 Windows 版
// @match        https://cards.vizlati.com/*
// @grant        none
// @updateURL    https://raw.githubusercontent.com/lhx9639/vizlati-pro-app/main/windows/CARDSVIZLATI_PRO.user.js
// @downloadURL  https://raw.githubusercontent.com/lhx9639/vizlati-pro-app/main/windows/CARDSVIZLATI_PRO.user.js
// @run-at       document-idle
// ==/UserScript==

(function() {
  if (window.__vpNativeBundleInjected) return;
  window.__vpNativeBundleInjected = true;

  try {
// ==UserScript==
// @name         CARDSVIZLATI PRO 模組4：折價券・抽卡防刪紀錄・遮罩解碼 v6.0 (App WebView + VM 雙棲輕量版)
// @namespace    https://cards.vizlati.com/
// @version      6.0
// @description  自動自癒還原簽到抽卡紀錄、增量合併防誤刪、ReadableStream斷線搶救、刪單稽核報告、按需精準解碼XXX/**遮罩帳號（零背景搶標頁掃描）
// @match        https://cards.vizlati.com/*
// @run-at       document-start
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
  'use strict';
  if (window.top !== window.self) return;

  function VP_COUPON_MOD() {
    if ((window.__vpCpnModVer || 0) >= 6.0) return;
    window.__vpCpnModVer = 6.0;

    var d = document, ls = localStorage, NL = '\n';
    var STORE_KEY = 'vp_coupons_mod_v21';
    var BRIDGE_KEY = 'vp_fd_drawn_bridge';
    var OLD_KEYS = ['vp_coupons_mod_v20', 'vp_coupons_mod_v19', 'vp_coupons_mod_v18', 'vp_coupons_mod_v17', 'vp_coupons_mod_v16'];

    var db = {
      items: {}, manualUsed: {}, spinStats: null, spinList: [], gachaList: [],
      checkinStatus: null, freeDrawsMap: { '1380001': 0 }, packNames: { '1380001': '每日簽到免費抽卡池' },
      spinSnap: {}, gachaSnap: {}, auctionSnap: {}, deletedLog: {},
      exactWinners: {}, exactImgs: {}, myWonIds: {}, userPool: {}, myWonSynced: false, myUserId: 0
    };

    function isCommonCardName(nm, rarity, psa) {
      if (psa) return false;
      var s = String(nm || '').trim();
      var r = String(rarity || '').trim();
      if (/\b(AR|SR|SAR|UR|CHR|CSR|SSR|HR)\b|大師球|原盒|禮盒|特典/i.test(s + ' ' + r)) return false;
      return /^(隨機普卡|普卡|一般普卡|普通卡|隨機普通卡)$|再接再厲|銘謝惠顧/i.test(s);
    }

    // 解析伺服器無時區標記之 UTC 時間字串 -> 台灣本地 timestamp
    function parseTs(v) {
      if (!v) return 0;
      if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
      var s = String(v).trim();
      if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(s)) s = s.replace(' ', 'T') + 'Z';
      var t = Date.parse(s);
      if (isNaN(t) && /^\d{4}[\/-]\d{1,2}[\/-]\d{1,2}/.test(s)) {
        var m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
        if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), 0).getTime();
      }
      return isNaN(t) ? 0 : t;
    }

    // 解析已轉為本地格式 "YYYY/MM/DD HH:mm" 的快照時間（避免重複 +8 小時）
    function parseLocalGotAt(s) {
      var m = String(s || '').trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
      if (!m) return 0;
      return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), 0).getTime();
    }

    function fmtTime(v) {
      if (!v) return '';
      var ts = parseTs(v);
      if (ts > 0) {
        var dt = new Date(ts), p2 = function(n) { return n < 10 ? '0' + n : String(n); };
        return dt.getFullYear() + '/' + p2(dt.getMonth() + 1) + '/' + p2(dt.getDate()) + ' ' + p2(dt.getHours()) + ':' + p2(dt.getMinutes());
      }
      return String(v).trim().slice(0, 16);
    }

    function fmtDateOnly(v) {
      var ts = parseTs(v);
      if (ts > 0) {
        var dt = new Date(ts), p2 = function(n) { return n < 10 ? '0' + n : String(n); };
        return dt.getFullYear() + '/' + p2(dt.getMonth() + 1) + '/' + p2(dt.getDate());
      }
      var m = String(v || '').match(/^(\d{4}[\/-]\d{1,2}[\/-]\d{1,2})/);
      return m ? m[1].replace(/-/g, '/') : '歷史抽卡';
    }

    function entryFromSnap(gp) {
      var gid = String(gp.id || '');
      var packId = String(gp.packId || '1380001');
      var packNm = db.packNames[packId] || '每日簽到免費池';
      var nm = String(gp.nm || '未知卡牌').trim();
      var rarity = String(gp.rarity || '').trim();
      var cType = String(gp.cType || '裸卡').trim();
      var psa = gp.psa ? String(gp.psa).trim() : '';
      var gotAt = String(gp.gotAt || '').trim();
      var ts = parseLocalGotAt(gotAt);
      var dm = gotAt.match(/^(\d{4}\/\d{2}\/\d{2})/);
      var dateStr = dm ? dm[1] : (ts > 0 ? fmtDateOnly(ts) : '歷史抽卡');
      var isFreePool = Boolean(packId === '1380001' || /簽到|免費/i.test(packNm));
      var isCommon = isCommonCardName(nm, rarity, psa);
      var rawImg = String(gp.img || '').trim();
      return {
        id: gid, packId: packId, packNm: packNm, isFreePool: isFreePool,
        nm: nm, rarity: rarity, cType: cType, psa: psa,
        img: (/^(https?:\/\/|\/)/i.test(rawImg)) ? rawImg : '',
        gotAt: gotAt, dateStr: dateStr,
        sortTs: ts || Number(gid) || 0,
        isHit: !isCommon, isClaimed: false, rawSt: ''
      };
    }

    // 載入並融合所有歷史版本快照，自動修復同分鐘批次空陣列造成的假刪單誤判
    (function loadAndHealDB() {
      try {
        var primaryRaw = ls.getItem(STORE_KEY);
        for (var i = 0; !primaryRaw && i < OLD_KEYS.length; i++) primaryRaw = ls.getItem(OLD_KEYS[i]);
        var saved = JSON.parse(primaryRaw || 'null');
        if (saved && typeof saved === 'object') {
          Object.keys(db).forEach(function(k) {
            if (saved[k] !== undefined && saved[k] !== null) db[k] = saved[k];
          });
        }
        if (!Array.isArray(db.spinList)) db.spinList = [];
        if (!Array.isArray(db.gachaList)) db.gachaList = [];

        OLD_KEYS.forEach(function(ok) {
          try {
            var oldObj = JSON.parse(ls.getItem(ok) || 'null');
            if (!oldObj || typeof oldObj !== 'object') return;
            if (oldObj.gachaSnap) {
              Object.keys(oldObj.gachaSnap).forEach(function(gid) {
                if (!db.gachaSnap[gid] && oldObj.gachaSnap[gid]) db.gachaSnap[gid] = oldObj.gachaSnap[gid];
              });
            }
            if (Array.isArray(oldObj.gachaList)) {
              oldObj.gachaList.forEach(function(c) {
                if (c && c.id && String(c.id).indexOf('live_') !== 0 && !db.gachaSnap[c.id]) {
                  db.gachaSnap[c.id] = {
                    id: String(c.id), nm: c.nm, rarity: c.rarity || '', cType: c.cType || '裸卡',
                    psa: c.psa || '', packId: c.packId || '1380001', img: c.img || '', gotAt: c.gotAt || ''
                  };
                }
              });
            }
            if (oldObj.exactWinners) Object.assign(db.exactWinners, oldObj.exactWinners);
            if (oldObj.userPool) Object.assign(db.userPool, oldObj.userPool);
          } catch (e2) {}
        });

        var tsBuckets = {};
        Object.keys(db.deletedLog).forEach(function(k) {
          if (k.indexOf('gacha_') !== 0) return;
          var dt = (db.deletedLog[k] && db.deletedLog[k].detectedAt) || 'unknown';
          tsBuckets[dt] = (tsBuckets[dt] || 0) + 1;
        });
        Object.keys(db.deletedLog).forEach(function(k) {
          if (k.indexOf('gacha_') !== 0) return;
          var dt = (db.deletedLog[k] && db.deletedLog[k].detectedAt) || 'unknown';
          if (tsBuckets[dt] >= 4 || db.gachaList.length === 0) {
            delete db.deletedLog[k];
          }
        });

        var existIds = {};
        db.gachaList.forEach(function(c) {
          if (!c || !c.id) return;
          existIds[String(c.id)] = 1;
          var pid = String(c.packId || '1380001');
          c.isFreePool = Boolean(pid === '1380001' || /簽到|免費/i.test(String(c.packNm || '')));
          c.isHit = !isCommonCardName(c.nm, c.rarity, c.psa);
        });

        Object.keys(db.gachaSnap).forEach(function(gid) {
          if (!existIds[gid] && !db.deletedLog['gacha_' + gid] && db.gachaSnap[gid]) {
            db.gachaList.push(entryFromSnap(db.gachaSnap[gid]));
            existIds[gid] = 1;
          }
        });

        db.gachaList.sort(function(a, b) {
          return (Number(b.sortTs || 0) - Number(a.sortTs || 0)) || ((Number(b.id) || 0) - (Number(a.id) || 0));
        });

        ls.setItem(STORE_KEY, JSON.stringify(db));
      } catch (e) {}
    })();

    var rewardTypeMap = {}, liveMarketIds = {}, spinChancesInfo = null, inSetItem = false;
    var state = {
      syncing: false, gachaLoading: false, gachaPhase: '', synced: false,
      subView: 'gacha', filterSt: 'unused', filterDenom: 0,
      gachaMode: 'all', spinMode: 'all', sig: ''
    };
    var tabEntry = null, secEl = null, contentEl = null, cpnModalBg = null, saveTimer = 0;
    var syncAbortCtrl = null, gachaAbortCtrl = null, gachaReqSeq = 0, syncReqSeq = 0;
    var lastBridgeNonce = 0, lastSyncPing = Number(ls.getItem('vp_fd_sync_ping') || 0);
    var domPatchTimer = 0;

    try {
      var initBr = JSON.parse(ls.getItem(BRIDGE_KEY) || 'null');
      if (initBr && initBr.nonce) lastBridgeNonce = initBr.nonce;
    } catch (e) {}

    function getMyUsername() {
      if (window.VP_CORE && window.VP_CORE.cfg && window.VP_CORE.cfg.u) return window.VP_CORE.cfg.u;
      return (ls.getItem('vsu') || 'diego.lee.0309').trim();
    }

    function isQuietSnipeNow() {
      return Boolean(window.VP_CORE && typeof window.VP_CORE.isQuietSnipe === 'function' && window.VP_CORE.isQuietSnipe());
    }

    function isCpnTabVisible() {
      if (window.VP_CORE) {
        return !window.VP_CORE.isMini() && window.VP_CORE.getActiveTab() === 'cpn';
      }
      return Boolean(secEl && secEl.style.display === 'block');
    }

    function saveDB() {
      if (saveTimer) return;
      saveTimer = setTimeout(function() {
        saveTimer = 0;
        try { ls.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) {}
      }, 300);
    }

    function showMsg(msg, bg) {
      if (window.VP_CORE && typeof window.VP_CORE.showToast === 'function') {
        window.VP_CORE.showToast(msg, bg);
        return;
      }
      var t = d.querySelector('#vp-ui-wrap .vp-toast');
      if (!t) return;
      t.textContent = msg;
      t.style.background = bg || '#059669';
      t.style.opacity = '1';
      clearTimeout(t.__cpnTimer);
      t.__cpnTimer = setTimeout(function() { t.style.opacity = '0'; }, 3000);
    }

    function fetchJsonSafe(url, timeoutMs, extCtrl) {
      var ctrl = extCtrl || (typeof AbortController !== 'undefined' ? new AbortController() : null);
      var tid = ctrl ? setTimeout(function() { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 15000) : 0;
      return fetch(url, {
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function(r) {
          if (tid) clearTimeout(tid);
          if (!r || !r.ok) {
            var err = new Error('HTTP ' + (r ? r.status : 0));
            err.status = r ? r.status : 0;
            throw err;
          }
          return r.json();
        })
        .catch(function(e) {
          if (tid) clearTimeout(tid);
          throw e;
        });
    }

    // 斷線串流搶救器：即使大型 JSON 在第 30 秒被伺服器切斷，也能救回所有已傳送完成的卡牌物件
    function salvagePartialCardObjects(rawText) {
      if (!rawText || rawText.indexOf('"cardName"') === -1) return [];
      var out = [], stack = [], inStr = false, esc = false;
      for (var i = 0, len = rawText.length; i < len; i++) {
        var ch = rawText.charCodeAt(i);
        if (inStr) {
          if (esc) esc = false;
          else if (ch === 92) esc = true;
          else if (ch === 34) inStr = false;
          continue;
        }
        if (ch === 34) { inStr = true; continue; }
        if (ch === 123) { stack.push(i); continue; }
        if (ch === 125 && stack.length > 0) {
          var sIdx = stack.pop();
          var span = i - sIdx;
          if (span > 25 && span < 4500000) {
            var sub = rawText.slice(sIdx, i + 1);
            if (sub.indexOf('"cardName"') !== -1 && sub.indexOf('"result"') === -1) {
              try {
                var obj = JSON.parse(sub);
                if (obj && typeof obj === 'object' && !Array.isArray(obj) && obj.cardName && obj.id !== undefined &&
                  (obj.drawnAt || obj.createdAt || obj.created_at || obj.packId !== undefined || obj.pack_id !== undefined)) {
                  out.push(obj);
                }
              } catch (e) {}
            }
          }
        }
      }
      return out;
    }

    async function fetchGachaStreamWithSalvage(url, timeoutMs, extCtrl) {
      var ctrl = extCtrl || (typeof AbortController !== 'undefined' ? new AbortController() : null);
      var tid = ctrl ? setTimeout(function() { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 42000) : 0;
      var chunks = [];
      try {
        var r = await fetch(url, {
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (!r || !r.ok) {
          if (tid) clearTimeout(tid);
          var hErr = new Error('HTTP ' + (r ? r.status : 0));
          hErr.status = r ? r.status : 0;
          throw hErr;
        }
        if (!r.body || !r.body.getReader || typeof TextDecoder === 'undefined') {
          var txtPlain = await r.text();
          if (tid) clearTimeout(tid);
          return { json: JSON.parse(txtPlain), salvaged: null };
        }
        var reader = r.body.getReader();
        var dec = new TextDecoder('utf-8');
        while (true) {
          var step = await reader.read();
          if (step.value) chunks.push(dec.decode(step.value, { stream: !step.done }));
          if (step.done) break;
        }
        if (tid) clearTimeout(tid);
        var fullTxt = chunks.join('');
        try {
          return { json: JSON.parse(fullTxt), salvaged: null };
        } catch (parseErr) {
          var rescued1 = salvagePartialCardObjects(fullTxt);
          if (rescued1.length > 0) return { json: null, salvaged: rescued1 };
          throw parseErr;
        }
      } catch (err) {
        if (tid) clearTimeout(tid);
        if (chunks.length > 0) {
          var partTxt = chunks.join('');
          var rescued2 = salvagePartialCardObjects(partTxt);
          if (rescued2.length > 0) return { json: null, salvaged: rescued2 };
        }
        throw err;
      }
    }

    // === 隱私遮罩解碼引擎（修復正規表示式並即時同步 VP_CORE 記憶體） ===
    var MASK_FULL_RE = /^[A-Za-z0-9\u4e00-\u9fa5]{1,3}(?:XXX|\*{2,})[A-Za-z0-9\u4e00-\u9fa5]{1,3}$/;
    var MASK_CAP_RE = /^([A-Za-z0-9\u4e00-\u9fa5]{1,3}?)(?:XXX|\*{2,})([A-Za-z0-9\u4e00-\u9fa5]{1,3})$/;
    var MASK_INLINE_RE = /([A-Za-z0-9\u4e00-\u9fa5]{1,3}(?:XXX|\*{2,})[A-Za-z0-9\u4e00-\u9fa5]{1,3})/;

    function isMaskedWho(s) {
      return Boolean(s && MASK_FULL_RE.test(String(s).trim()));
    }

    function registerRealUser(u) {
      var w = String(u || '').trim();
      if (!w || w.length > 30 || isMaskedWho(w) || /無人|沒有|尚無|未得標|流標|已結束|系統|官方|匿名|個人得標|none|null|undefined/i.test(w)) return;
      db.userPool[w.toLowerCase()] = w;
    }

    function resolveMaskedWho(rawWho, auctionId) {
      var sid = auctionId ? String(auctionId) : '', w = String(rawWho || '').trim();
      if (sid && db.exactWinners[sid] && !isMaskedWho(db.exactWinners[sid])) return db.exactWinners[sid];
      if (!w) return '';
      if (!isMaskedWho(w)) {
        registerRealUser(w);
        if (sid) db.exactWinners[sid] = w;
        return w;
      }
      var myU = getMyUsername();
      if (myU) registerRealUser(myU);
      if (sid && db.myWonIds[sid] && myU) return myU;
      var m = w.match(MASK_CAP_RE);
      if (!m) return w;
      var p1 = m[1].toLowerCase(), p2 = m[2].toLowerCase(), cands = [];
      Object.keys(db.userPool).forEach(function(k) {
        if (k.length > p1.length + p2.length && k.indexOf(p1) === 0 && k.slice(-p2.length) === p2) {
          cands.push(db.userPool[k]);
        }
      });
      if (cands.length === 1) {
        if (sid) db.exactWinners[sid] = cands[0];
        return cands[0];
      }
      if (cands.length > 1 && myU) {
        var others = cands.filter(function(c) { return c.toLowerCase() !== myU.toLowerCase(); });
        if (others.length === 1 && db.myWonSynced && sid && !db.myWonIds[sid]) return others[0];
      }
      return w;
    }

    function cleanIntelObj(intel) {
      if (!intel || typeof intel !== 'object') return false;
      var changed = false, myU = getMyUsername(), myLow = myU.toLowerCase();
      if (myU) registerRealUser(myU);
      if (intel.bidders) {
        Object.keys(intel.bidders).forEach(function(bk) {
          var bn = (intel.bidders[bk] && intel.bidders[bk].name) || bk;
          if (!isMaskedWho(bn) && !isMaskedWho(bk)) registerRealUser(bn);
        });
      }
      if (intel.items) {
        Object.keys(intel.items).forEach(function(id) {
          var it = intel.items[id];
          if (!it) return;
          if (it.nm) db.auctionSnap[id] = { id: id, nm: it.nm, p: it.p || 0 };
          if (it.who && !isMaskedWho(it.who)) {
            registerRealUser(it.who);
            if (!db.exactWinners[id]) db.exactWinners[id] = it.who;
          }
        });
        Object.keys(intel.items).forEach(function(id) {
          var it = intel.items[id];
          if (!it) return;
          if (it.who && isMaskedWho(it.who)) {
            var rw = resolveMaskedWho(it.who, id);
            if (rw && rw !== it.who && !isMaskedWho(rw)) { it.who = rw; changed = true; }
          } else if (!it.who && it.ended && db.exactWinners[id]) {
            it.who = db.exactWinners[id]; changed = true;
          }
          if ((!it.img || it.img.indexOf('http') !== 0) && db.exactImgs[id]) {
            it.img = db.exactImgs[id]; changed = true;
          }
        });
      }
      if (intel.bidders) {
        Object.keys(intel.bidders).forEach(function(bk) {
          var bn = (intel.bidders[bk] && intel.bidders[bk].name) || bk;
          if (isMaskedWho(bn) || isMaskedWho(bk) || (myLow && bk.indexOf(myLow) !== -1)) {
            delete intel.bidders[bk];
            changed = true;
          }
        });
      }
      return changed;
    }

    var origSetItem = Storage.prototype.setItem;
    function sanitizeStoredIntelNow() {
      try {
        // 同步解碼 VP_CORE 記憶體中的實價庫與市場清單，畫面免重整立即更新
        if (window.VP_CORE) {
          if (window.VP_CORE.intelDB) cleanIntelObj(window.VP_CORE.intelDB);
          if (window.VP_CORE.marketMap) {
            Object.keys(window.VP_CORE.marketMap).forEach(function(id) {
              var mIt = window.VP_CORE.marketMap[id];
              if (!mIt) return;
              if (mIt.who && isMaskedWho(mIt.who)) {
                var rw = resolveMaskedWho(mIt.who, id);
                if (rw && !isMaskedWho(rw)) mIt.who = rw;
              } else if (!mIt.who && mIt.ended && db.exactWinners[id]) {
                mIt.who = db.exactWinners[id];
              }
            });
          }
        }
        var raw = ls.getItem('vp_intel_v5');
        if (!raw) return;
        var parsed = JSON.parse(raw);
        if (cleanIntelObj(parsed)) {
          inSetItem = true;
          origSetItem.call(ls, 'vp_intel_v5', JSON.stringify(parsed));
          inSetItem = false;
        }
      } catch (e) { inSetItem = false; }
    }

    registerRealUser(getMyUsername());
    sanitizeStoredIntelNow();
    try {
      Storage.prototype.setItem = function(k, v) {
        if (!inSetItem && k === 'vp_intel_v5' && typeof v === 'string') {
          try { var o = JSON.parse(v); cleanIntelObj(o); v = JSON.stringify(o); } catch (e) {}
        }
        return origSetItem.call(this, k, v);
      };
    } catch (e) {}

    // 按需精準修補畫面上的遮罩文字（修正在舊版 indexOf('') 永遠為 true 的嚴重效能漏洞，且絕不掃描隱藏搶標頁）
    function patchVisibleMaskedDOM(doc, isProUi) {
      if (!doc || !doc.body) return;
      var rootScope = isProUi ? doc.getElementById('vp-ui-wrap') : doc.body;
      if (!rootScope) return;
      var bodyTxt = rootScope.textContent || '';
      if (bodyTxt.indexOf('XXX') === -1 && bodyTxt.indexOf('**') === -1) return;

      var myLow = getMyUsername().toLowerCase();
      if (isProUi) {
        var rows = rootScope.querySelectorAll('.vp-mcard');
        for (var i = 0; i < rows.length; i++) {
          var row = rows[i], rTxt = row.textContent || '';
          if (rTxt.indexOf('XXX') === -1 && rTxt.indexOf('**') === -1) continue;
          var aid = ((rTxt.match(/#(\d+)/) || [])[1]) || '';
          var bEls = row.querySelectorAll('b, div, span');
          for (var j = 0; j < bEls.length; j++) {
            var el = bEls[j];
            if (el.children.length > 0) continue;
            var t = (el.textContent || '').trim();
            var m = t.match(MASK_INLINE_RE);
            if (m) {
              var rw = resolveMaskedWho(m[1], aid);
              if (rw && rw !== m[1] && !isMaskedWho(rw)) {
                var isMe = Boolean(myLow && rw.toLowerCase().indexOf(myLow) !== -1);
                if (el.tagName === 'B') {
                  el.textContent = rw + (isMe ? '(你)' : '');
                  if (isMe) el.style.color = '#38bdf8';
                } else {
                  el.textContent = t.replace(m[1], rw);
                }
              }
            }
          }
        }
      } else {
        var leaves = doc.querySelectorAll('span, p, div');
        for (var k = 0; k < leaves.length; k++) {
          var nd = leaves[k];
          if (nd.children.length > 0 || nd.closest('.vp-root')) continue;
          var nt = nd.textContent || '';
          if ((nt.indexOf('XXX') === -1 && nt.indexOf('**') === -1) || nt.length > 60) continue;
          var nm = nt.match(MASK_INLINE_RE);
          if (nm) {
            var card = nd.closest('[data-vp-aid], a[href*="/auction/"]');
            var cid = card ? (card.getAttribute('data-vp-aid') || ((card.getAttribute('href') || '').match(/\/auction\/(\d+)/) || [])[1] || '') : '';
            var rw2 = resolveMaskedWho(nm[1], cid);
            if (rw2 && rw2 !== nm[1] && !isMaskedWho(rw2)) nd.textContent = nt.replace(nm[1], rw2);
          }
        }
      }
    }

    function shieldStageDoc(doc) {
      if (!doc || !doc.documentElement) return;
      try {
        if (doc.head && !doc.getElementById('vp-mod-shield-css')) {
          var stCss = doc.createElement('style');
          stCss.id = 'vp-mod-shield-css';
          stCss.textContent = '[role="listbox"] .vp-inline-btn,[role="option"] .vp-inline-btn,[role="menu"] .vp-inline-btn,[role="dialog"] .vp-inline-btn,[data-radix-popper-content-wrapper] .vp-inline-btn,html[data-vp-nonmkt="1"] .vp-inline-btn{display:none!important;pointer-events:none!important;}';
          doc.head.appendChild(stCss);
        }
        var p = ((doc.defaultView || window).location && (doc.defaultView || window).location.pathname) || '/';
        var isMkt = (p === '/' || p.indexOf('/auction-market') === 0 || p.indexOf('/auction/') === 0);
        if (!isMkt) {
          if (doc.documentElement.getAttribute('data-vp-nonmkt') !== '1') {
            doc.documentElement.setAttribute('data-vp-nonmkt', '1');
            Array.from(doc.querySelectorAll('.vp-inline-btn')).forEach(function(b) { b.remove(); });
          }
        } else {
          doc.documentElement.removeAttribute('data-vp-nonmkt');
          patchVisibleMaskedDOM(doc, false);
        }
      } catch (e) {}
    }

    function scheduleDomUnmask() {
      if (domPatchTimer || isQuietSnipeNow()) return;
      domPatchTimer = setTimeout(function() {
        domPatchTimer = 0;
        patchVisibleMaskedDOM(d, true);
        var stg = (window.VP_CORE && window.VP_CORE.getStageIframe()) || d.getElementById('vp-stage-persist');
        if (stg && stg.contentDocument) shieldStageDoc(stg.contentDocument);
      }, 260);
    }

    // === 折價券、簽到抽卡與轉盤核心邏輯 ===
    function effStatus(it) {
      if (!it) return 'unused';
      if (it.status === 'deleted') return 'deleted';
      if (it.status === 'used' || db.manualUsed[it.uid]) return 'used';
      if (it.status === 'expired' || (it.expAt && parseTs(it.expAt) && parseTs(it.expAt) < Date.now())) return 'expired';
      return 'unused';
    }

    function getSummary() {
      var s = { r50: 0, u50: 0, d50: 0, r150: 0, u150: 0, d150: 0, rem: 0, used: 0, del: 0, list: [] };
      Object.keys(db.items).forEach(function(k) {
        var it = db.items[k];
        if (!it) return;
        var st = effStatus(it);
        s.list.push({ it: it, st: st });
        if (st === 'deleted') {
          s.del++;
          if (it.denom === 50) s.d50++;
          else if (it.denom === 150) s.d150++;
          return;
        }
        if (it.denom === 50) {
          if (st === 'unused') { s.r50++; s.rem++; }
          else if (st === 'used') { s.u50++; s.used++; }
        } else if (it.denom === 150) {
          if (st === 'unused') { s.r150++; s.rem++; }
          else if (st === 'used') { s.u150++; s.used++; }
        } else {
          if (st === 'unused') s.rem++;
          else if (st === 'used') s.used++;
        }
      });
      s.list.sort(function(a, b) {
        return (Number(b.it.sortTs || 0) - Number(a.it.sortTs || 0)) || ((Number(b.it.rawId) || 0) - (Number(a.it.rawId) || 0));
      });
      return s;
    }

    function getTotalFreeDrawsRemaining() {
      var tot = 0;
      Object.keys(db.freeDrawsMap || {}).forEach(function(pid) {
        tot += Math.max(0, parseInt(db.freeDrawsMap[pid], 10) || 0);
      });
      return tot;
    }

    function parseDenom(nm, node) {
      if (node && typeof node !== 'object') node = null;
      if (node) {
        var rv = parseFloat(String(node.rewardValue ?? node.discountAmount ?? '').replace(/[^0-9.]/g, ''));
        if (rv === 50 || rv === 150) return rv;
      }
      var m = String(nm || '').match(/(?:折抵|現折|折價)\s*(?:NT\$|\$)?\s*(\d+)/i) ||
              String(nm || '').match(/(\d+)\s*元\s*(?:折價|折扣|優惠|抵用)/i) ||
              String(nm || '').match(/蝦皮\s*(50|150)(?!\d)/i);
      return m ? Number(m[1]) : 0;
    }

    function isRealCouponTitle(nm, node, mappedType) {
      var s = String(nm || '').trim();
      if (!s || /^(Test Reward|New Sync Test Reward|再接再厲|銘謝惠顧|謝謝參與|Cardsvizlati蝦皮賣場)/i.test(s)) return false;
      if (/PSA\s*\d+|隨機普卡|隨機AR|原盒原膜/i.test(s) && !/折價券|折扣券|優惠券/.test(s)) return false;
      if (/折價|折扣|優惠券|優惠碼|抵用券|購物金|折扣碼|coupon|voucher/i.test(s)) return true;
      var rt = String((node && (node.rewardType || node.type)) || (mappedType && mappedType.rawType) || '');
      return /^(coupon|voucher|discount|shopee_coupon|promo_code|discount_code)$/i.test(rt);
    }

    function toGachaEntry(node) {
      var gid = String(node.id || node.userCardId || ('live_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5)));
      var packId = String(node.packId || node.pack_id || '1380001');
      var packNm = String(node.packName || node.packTitle || db.packNames[packId] || '每日簽到免費池').trim();
      var nm = String(node.cardName || node.rewardName || node.name || node.title || '未知卡牌').trim();
      var rarity = String(node.cardRarity || node.rarity || '').trim();
      var cType = String(node.cardType || node.type || '裸卡').trim();
      var psa = (node.psaGrade !== undefined && node.psaGrade !== null && String(node.psaGrade).trim() !== '' && String(node.psaGrade) !== '0')
        ? String(node.psaGrade).trim()
        : '';
      var img = String(node.cardImage || node.imageUrl || node.image || '').trim();
      var rawTime = node.drawnAt || node.createdAt || node.created_at || Date.now();
      var gotAt = fmtTime(rawTime), dateStr = fmtDateOnly(rawTime), rawTs = parseTs(rawTime);
      var stStr = String(node.status || node.claimStatus || '').trim();
      var isFreePool = Boolean(packId === '1380001' || /簽到|免費/i.test(packNm));
      var isCommon = isCommonCardName(nm, rarity, psa);
      var isClaimed = Boolean(node.isClaimed === 1 || node.isClaimed === true || node.claimedAt || /^(claimed|shipped|completed|已領取|已出貨|已兌換)$/i.test(stStr));

      return {
        id: gid, packId: packId, packNm: packNm, isFreePool: isFreePool,
        nm: nm, rarity: rarity, cType: cType, psa: psa,
        img: (/^(https?:\/\/|\/)/i.test(img)) ? img : '',
        gotAt: gotAt, dateStr: dateStr,
        sortTs: rawTs || Number(gid) || Date.now(),
        isHit: !isCommon, isClaimed: isClaimed, rawSt: stStr
      };
    }

    (function cleanupDuplicatedLiveDraws() {
      try {
        if (ls.getItem('vp_fd_dedupe_v1') === '1') return;
        var seen = {};
        var before = db.gachaList.length;
        db.gachaList = db.gachaList.filter(function(c) {
          if (!c || String(c.id || '').indexOf('live_') !== 0) return true;
          var key = [c.nm || '', c.rarity || '', c.cType || '', c.gotAt || ''].join('|');
          seen[key] = (seen[key] || 0) + 1;
          return seen[key] % 2 === 1;
        });
        ls.setItem('vp_fd_dedupe_v1', '1');
        if (db.gachaList.length !== before) saveDB();
      } catch (e) {}
    })();

    function ingestRealtimeCards(rawNodes) {
      if (!Array.isArray(rawNodes) || !rawNodes.length) return;
      var added = 0;
      rawNodes.forEach(function(nd) {
        if (!nd || typeof nd !== 'object') return;
        try {
          var entry = toGachaEntry(nd);
          var exists = db.gachaList.some(function(x) { return x.id === entry.id && entry.id.indexOf('live_') !== 0; });
          if (!exists) {
            db.gachaList.unshift(entry);
            if (entry.id.indexOf('live_') !== 0) {
              db.gachaSnap[entry.id] = {
                id: entry.id, nm: entry.nm, rarity: entry.rarity, cType: entry.cType,
                psa: entry.psa, packId: entry.packId, img: entry.img, gotAt: entry.gotAt
              };
            }
            added++;
          }
        } catch (e) {}
      });
      if (added > 0) {
        if (db.freeDrawsMap['1380001'] !== undefined) {
          db.freeDrawsMap['1380001'] = Math.max(0, (parseInt(db.freeDrawsMap['1380001'], 10) || 0) - added);
        }
        state.sig = '';
        saveDB();
        refreshTabBadge();
        if (isCpnTabVisible()) renderPanel();
      }
    }

    var processedDrawNonces = {};
    function ingestDrawPayload(payload) {
      if (Array.isArray(payload)) {
        ingestRealtimeCards(payload);
        return;
      }
      if (!payload || !Array.isArray(payload.cards)) return;
      var nonce = String(payload.nonce || '');
      if (nonce) {
        if (processedDrawNonces[nonce] || nonce === lastBridgeNonce) return;
        processedDrawNonces[nonce] = Date.now();
        lastBridgeNonce = nonce;
      }
      ingestRealtimeCards(payload.cards);
    }

    window.addEventListener('vp-fd-drawn', function(ev) {
      try { ingestDrawPayload(JSON.parse(ev.detail || '[]')); } catch (e) {}
    });

    window.addEventListener('vp-fd-sync-now', function() {
      fetchTrpcDirect(false);
    });

    function pollFastDrawBridge() {
      try {
        var rawBr = ls.getItem(BRIDGE_KEY);
        if (rawBr) {
          var br = JSON.parse(rawBr);
          if (br && br.nonce && br.nonce !== lastBridgeNonce && (Date.now() - (br.ts || 0) < 30000)) {
            ingestDrawPayload(br);
          }
        }
        var pingTs = Number(ls.getItem('vp_fd_sync_ping') || 0);
        if (pingTs > lastSyncPing) {
          lastSyncPing = pingTs;
          fetchTrpcDirect(false);
        }
      } catch (e) {}
    }

    function processSpinMyRewards(payload) {
      var arr = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.data || payload.items || payload.rewards) ? (payload.data || payload.items || payload.rewards) : null);
      if (!arr) return;
      if (arr.length === 0 && Object.keys(db.spinSnap).length >= 5) return;

      state.synced = true;
      var stats = { total: arr.length, cpnCnt: 0, missCnt: 0, otherCnt: 0, otherList: [] };
      var currentSpinIds = {}, validSpinUids = {}, fullSpin = [];

      arr.forEach(function(node) {
        if (!node || typeof node !== 'object') return;
        var rawId = String(node.id || node.userRewardId || '');
        var mapped = node.rewardTypeId !== undefined ? rewardTypeMap[String(node.rewardTypeId)] : null;
        var nm = String(node.rewardName || node.name || (mapped && mapped.nm) || '').trim();
        var rawTs = parseTs(node.createdAt || node.wonAt || ''), gotAt = fmtTime(node.createdAt || node.wonAt || '');
        if (rawId) {
          currentSpinIds[rawId] = 1;
          db.spinSnap[rawId] = { id: rawId, nm: nm || '未知獎項', gotAt: gotAt };
          delete db.deletedLog['spin_' + rawId];
        }
        if (/^(Test Reward|New Sync Test Reward)/i.test(nm)) return;
        var isMiss = /再接再厲|銘謝惠顧|謝謝參與|未中獎/i.test(nm);
        var isCpn = !isMiss && Boolean((mapped && mapped.isCoupon) || isRealCouponTitle(nm, node, mapped));
        var isUsed = Boolean(node.isRedeemed === 1 || node.isRedeemed === true || node.isUsed === 1 || node.redeemedAt || node.usedAt);

        fullSpin.push({
          id: rawId, nm: nm || '未知獎項', isMiss: isMiss, isCpn: isCpn,
          denom: isCpn ? (parseDenom(nm, node) || (mapped && mapped.denom) || 0) : 0,
          isUsed: isUsed, gotAt: gotAt, dateStr: fmtDateOnly(node.createdAt || ''), sortTs: rawTs || Number(rawId) || 0
        });

        if (isMiss) { stats.missCnt++; return; }
        if (isCpn) {
          stats.cpnCnt++;
          var denom = parseDenom(nm, node) || (mapped && mapped.denom) || 0;
          var uid = rawId ? ('spin_' + rawId) : ('spin_' + denom + '_' + gotAt);
          validSpinUids[uid] = 1;
          db.items[uid] = {
            uid: uid, rawId: rawId, nm: nm || (denom + '元折扣券'), denom: denom,
            code: String(node.discountCode || node.code || node.couponCode || '').trim(),
            status: isUsed ? 'used' : 'unused', usedAt: fmtTime(node.redeemedAt || node.usedAt || ''),
            usedWhere: node.orderNo ? ('折抵單號 #' + node.orderNo) : '', expAt: fmtTime(node.expiresAt || ''),
            gotAt: gotAt, sortTs: rawTs || Number(rawId) || 0, srcProc: 'spin.getMyRewards', manual: false
          };
        } else if (nm) {
          stats.otherCnt++;
          if (stats.otherList.indexOf(nm) === -1 && stats.otherList.length < 5) stats.otherList.push(nm);
        }
      });

      fullSpin.sort(function(a, b) { return (b.sortTs - a.sortTs) || ((Number(b.id) || 0) - (Number(a.id) || 0)); });
      db.spinList = fullSpin;
      var prevSpinCnt = Object.keys(db.spinSnap).length;
      if (arr.length >= Math.max(3, prevSpinCnt - 3)) {
        var nowStr = fmtTime(Date.now());
        Object.keys(db.items).forEach(function(k) {
          if (k.indexOf('spin_') === 0 && !validSpinUids[k] && db.items[k].status !== 'deleted') {
            db.items[k].status = 'deleted';
            db.items[k].deletedAt = nowStr;
          }
        });
        Object.keys(db.spinSnap).forEach(function(sid) {
          if (!currentSpinIds[sid] && !db.deletedLog['spin_' + sid]) {
            db.deletedLog['spin_' + sid] = {
              cat: '轉盤獎勵/折價券', id: sid, nm: db.spinSnap[sid].nm,
              info: '原獲獎 ' + db.spinSnap[sid].gotAt, detectedAt: nowStr
            };
          }
        });
      }
      db.spinStats = stats;
      state.sig = '';
      saveDB();
      refreshTabBadge();
      if (isCpnTabVisible()) renderPanel();
    }

    // 增量合併抽卡紀錄（絕不因空陣列、分頁或斷線截斷而洗掉既有卡片）
    function mergeGachaCards(payload, isFullAuthoritative, notifyResult) {
      var arr = Array.isArray(payload) ? payload : (payload && Array.isArray(payload.data || payload.cards || payload.items) ? (payload.data || payload.cards || payload.items) : null);
      if (!arr || arr.length === 0) return 0;

      var byId = {}, prevCnt = db.gachaList.length, newAdded = 0;
      db.gachaList.forEach(function(c) {
        if (!c || !c.id) return;
        if (isFullAuthoritative && String(c.id).indexOf('live_') === 0) return;
        byId[String(c.id)] = c;
      });

      var incomingIds = {};
      arr.forEach(function(node) {
        if (!node || typeof node !== 'object') return;
        if (db.myUserId && node.userId && Number(node.userId) !== Number(db.myUserId)) return;
        try {
          var entry = toGachaEntry(node);
          if (entry.id) {
            if (!byId[entry.id]) newAdded++;
            byId[entry.id] = entry;
            incomingIds[entry.id] = 1;
            if (entry.id.indexOf('live_') !== 0) {
              db.gachaSnap[entry.id] = {
                id: entry.id, nm: entry.nm, rarity: entry.rarity, cType: entry.cType,
                psa: entry.psa, packId: entry.packId, img: entry.img, gotAt: entry.gotAt
              };
              delete db.deletedLog['gacha_' + entry.id];
            }
          }
        } catch (e) {}
      });

      var snapCnt = Object.keys(db.gachaSnap).length;
      if (isFullAuthoritative && arr.length >= Math.max(5, snapCnt - 3)) {
        var nowStr = fmtTime(Date.now());
        Object.keys(db.gachaSnap).forEach(function(gid) {
          if (!incomingIds[gid] && !db.deletedLog['gacha_' + gid]) {
            var gp = db.gachaSnap[gid];
            db.deletedLog['gacha_' + gid] = {
              cat: '簽到/卡池抽獎卡', id: gid, nm: gp.nm,
              info: '原抽取 ' + (gp.gotAt || '未知'), detectedAt: nowStr
            };
            delete byId[gid];
          }
        });
      }

      var merged = Object.keys(byId).map(function(k) { return byId[k]; });
      merged.sort(function(a, b) {
        return (Number(b.sortTs || 0) - Number(a.sortTs || 0)) || ((Number(b.id) || 0) - (Number(a.id) || 0));
      });
      db.gachaList = merged;

      state.sig = '';
      saveDB();
      refreshTabBadge();
      if (isCpnTabVisible()) renderPanel();

      if (notifyResult) {
        var diff = merged.length - prevCnt;
        showMsg(diff > 0
          ? ('🎁 卡池對帳成功！新增補齊 ' + diff + ' 張（目前共 ' + merged.length + ' 張）')
          : ('✅ 卡池對帳完成！目前共 ' + merged.length + ' 張抽卡紀錄'));
      }
      return newAdded;
    }

    function unwrapTrpcItem(entry) {
      if (!entry || typeof entry !== 'object') return entry;
      if (entry.error) return { __trpcErr: entry.error };
      var d0 = (entry.result && entry.result.data !== undefined) ? entry.result.data : entry;
      return (d0 && typeof d0 === 'object' && d0.json !== undefined) ? d0.json : d0;
    }

    function unmaskApiTree(node, depth) {
      if (!node || typeof node !== 'object' || depth > 6) return false;
      var mutated = false;
      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) if (unmaskApiTree(node[i], depth + 1)) mutated = true;
        return mutated;
      }
      var aid = (node.id || node.auctionId) ? String(node.id || node.auctionId) : '';
      ['winnerName', 'winnerUsername', 'highestBidderName', 'currentBidder'].forEach(function(fk) {
        if (typeof node[fk] === 'string' && node[fk]) {
          if (isMaskedWho(node[fk])) {
            var rw = resolveMaskedWho(node[fk], aid);
            if (rw && rw !== node[fk] && !isMaskedWho(rw)) { node[fk] = rw; mutated = true; }
          } else {
            registerRealUser(node[fk]);
            if (aid && /^\d+$/.test(aid)) db.exactWinners[aid] = node[fk];
          }
        }
      });
      Object.keys(node).forEach(function(k) {
        if (node[k] && typeof node[k] === 'object' && unmaskApiTree(node[k], depth + 1)) mutated = true;
      });
      return mutated;
    }

    function handleApiResponse(url, rawJson, notifyGacha) {
      if (!rawJson) return;
      var uStr = String(url || ''), trpcM = uStr.match(/\/api\/trpc\/([^?]+)/);
      if (!trpcM) return;
      var procs = trpcM[1].split(',').map(function(s) {
        try { return decodeURIComponent(s.trim()); } catch (e) { return s.trim(); }
      });
      var items = (Array.isArray(rawJson) && (procs.length > 1 || (rawJson[0] && (rawJson[0].result !== undefined || rawJson[0].error !== undefined))))
        ? rawJson
        : [rawJson];

      for (var i = 0; i < procs.length; i++) {
        var p1 = procs[i], pay1 = unwrapTrpcItem(items[i]);
        if (!pay1 || pay1.__trpcErr) continue;
        if (/getAllRewardTypes/i.test(p1) && Array.isArray(pay1)) {
          pay1.forEach(function(t) {
            if (t && t.id !== undefined && t.name) {
              var ic = isRealCouponTitle(t.name, t, null);
              rewardTypeMap[String(t.id)] = {
                id: String(t.id), nm: t.name, denom: ic ? parseDenom(t.name, t) : 0,
                isCoupon: ic, rawType: t.rewardType || ''
              };
            }
          });
        } else if (/^auth\.me$/i.test(p1)) {
          if (pay1.id) db.myUserId = pay1.id;
          if (pay1.name) registerRealUser(pay1.name);
        }
      }

      for (var j = 0; j < procs.length; j++) {
        var p2 = procs[j], pay2 = unwrapTrpcItem(items[j]);
        if (!pay2 || pay2.__trpcErr) continue;
        if (/^spin\.getMyRewards$/i.test(p2)) {
          processSpinMyRewards(pay2);
        } else if (/^spin\.getChances$/i.test(p2)) {
          spinChancesInfo = pay2;
          state.sig = '';
          if (isCpnTabVisible()) renderPanel();
        } else if (/^gacha\.checkCheckinStatus$/i.test(p2)) {
          db.checkinStatus = { checkedIn: Boolean(pay2.checkedIn || (pay2.data && pay2.data.checkedIn)) };
          state.sig = '';
          saveDB();
        } else if (/^gacha\.getUserFreeDraws$/i.test(p2) && Array.isArray(pay2)) {
          var map = {};
          pay2.forEach(function(x) {
            if (x) map[String(x.packId || '1380001')] = Math.max(0, parseInt(x.drawsRemaining ?? 0, 10) || 0);
          });
          db.freeDrawsMap = map;
          state.sig = '';
          saveDB();
          refreshTabBadge();
        } else if (/^gacha\.(getUserDrawnCards|getMyDrawnCards|getMyCards)/i.test(p2)) {
          mergeGachaCards(pay2, true, Boolean(notifyGacha));
        } else if (/^auction\.(getActive|getPaginated)$/i.test(p2)) {
          unmaskApiTree(pay2, 0);
          var list = Array.isArray(pay2) ? pay2 : (Array.isArray(pay2.data) ? pay2.data : []);
          list.forEach(function(it) {
            if (it && it.id) {
              liveMarketIds[String(it.id)] = 1;
              if (it.title) db.auctionSnap[String(it.id)] = { id: String(it.id), nm: it.title, p: Number(it.currentPrice || it.finalPrice || 0) };
            }
          });
          scheduleDomUnmask();
        } else if (/^auction\.getAllWinnersWithCards$/i.test(p2) && Array.isArray(pay2)) {
          pay2.forEach(function(w) {
            if (!w) return;
            var wn = String(w.winnerName || '').trim();
            if (wn && !isMaskedWho(wn)) registerRealUser(wn);
            if (Array.isArray(w.cards)) {
              w.cards.forEach(function(c) {
                var aid = c ? String(c.auctionItemId || '') : '';
                if (aid && /^\d+$/.test(aid)) {
                  if (wn && !isMaskedWho(wn)) db.exactWinners[aid] = wn;
                  if (c.imageUrl && /^https?:\/\//i.test(c.imageUrl)) db.exactImgs[aid] = c.imageUrl;
                }
              });
            }
          });
          sanitizeStoredIntelNow();
          saveDB();
          scheduleDomUnmask();
        } else if (/^auction\.getWinnerNotifications$|^shares\.getWonAuctions$/i.test(p2) && Array.isArray(pay2)) {
          db.myWonSynced = true;
          pay2.forEach(function(n) {
            var aid = n ? String(n.auctionItemId || n.id || '') : '';
            if (aid && /^\d+$/.test(aid)) {
              db.myWonIds[aid] = 1;
              db.exactWinners[aid] = getMyUsername();
            }
          });
          sanitizeStoredIntelNow();
          saveDB();
          scheduleDomUnmask();
        }
      }
    }

    function sleepMs(ms) { return new Promise(function(res) { setTimeout(res, ms); }); }

    // 智慧卡池同步：分頁探測 -> 串流斷線搶救 -> 30秒逾時自動熱快取重試
    async function fetchGachaHistoryBg(notifyResult, forceBreak) {
      if (state.gachaLoading && !forceBreak) return;
      if (!forceBreak && isQuietSnipeNow()) return;

      if (gachaAbortCtrl) {
        try { gachaAbortCtrl.abort(); } catch (e) {}
        gachaAbortCtrl = null;
      }

      var mySeq = ++gachaReqSeq;
      state.gachaLoading = true;
      state.gachaPhase = '對帳中';
      state.sig = '';
      if (isCpnTabVisible()) renderPanel();

      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      gachaAbortCtrl = ctrl;

      function makePageUrl(pg, lim) {
        return '/api/trpc/gacha.getUserDrawnCards?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: { limit: lim, offset: (pg - 1) * lim, page: pg } } }));
      }
      var uFull = '/api/trpc/gacha.getUserDrawnCards?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: null, meta: { values: ['undefined'] } } }));

      try {
        var useFullUrl = false;
        var res1 = null;

        try {
          res1 = await fetchGachaStreamWithSalvage(makePageUrl(1, 20), 36000, ctrl);
          if (res1 && res1.json) {
            var pTest = unwrapTrpcItem(Array.isArray(res1.json) ? res1.json[0] : res1.json);
            if (pTest && pTest.__trpcErr) { useFullUrl = true; res1 = null; }
          }
        } catch (ePage1) {
          if (mySeq !== gachaReqSeq) return;
          if (ePage1 && ePage1.status === 400) useFullUrl = true;
          else throw ePage1;
        }

        if (mySeq !== gachaReqSeq) return;
        if (useFullUrl) res1 = await fetchGachaStreamWithSalvage(uFull, 38000, ctrl);
        if (mySeq !== gachaReqSeq) return;

        if (res1 && res1.salvaged && res1.salvaged.length > 0) {
          var prevBeforeSalvage = db.gachaList.length;
          mergeGachaCards(res1.salvaged, false, false);
          var diffSal = db.gachaList.length - prevBeforeSalvage;
          if (notifyResult || diffSal > 0) {
            showMsg('⚡ 串流搶救成功！已補入 ' + Math.max(0, diffSal) + ' 張最新卡（目前共 ' + db.gachaList.length + ' 張）');
          }
          return;
        }

        if (res1 && res1.json) {
          var pay1 = unwrapTrpcItem(Array.isArray(res1.json) ? res1.json[0] : res1.json);
          var arr1 = Array.isArray(pay1) ? pay1 : (pay1 && Array.isArray(pay1.data || pay1.cards || pay1.items) ? (pay1.data || pay1.cards || pay1.items) : null);
          if (arr1) {
            if (!useFullUrl && arr1.length === 20) {
              mergeGachaCards(arr1, false, false);
              for (var pg = 2; pg <= 8; pg++) {
                if (mySeq !== gachaReqSeq || (!forceBreak && isQuietSnipeNow())) return;
                state.gachaPhase = '第' + pg + '頁';
                state.sig = '';
                if (isCpnTabVisible()) renderPanel();
                var resPg = await fetchGachaStreamWithSalvage(makePageUrl(pg, 20), 25000, ctrl);
                if (resPg && resPg.salvaged && resPg.salvaged.length) {
                  mergeGachaCards(resPg.salvaged, false, false);
                  break;
                }
                var payPg = resPg && resPg.json ? unwrapTrpcItem(Array.isArray(resPg.json) ? resPg.json[0] : resPg.json) : null;
                var arrPg = Array.isArray(payPg) ? payPg : (payPg && Array.isArray(payPg.data || payPg.cards || payPg.items) ? (payPg.data || payPg.cards || payPg.items) : []);
                if (!arrPg || arrPg.length === 0) break;
                var newly = mergeGachaCards(arrPg, false, false);
                if (arrPg.length < 20 || (pg === 2 && newly === 0 && arrPg[0] && arr1[0] && String(arrPg[0].id) === String(arr1[0].id))) break;
              }
              if (notifyResult) showMsg('✅ 分頁對帳完成！共 ' + db.gachaList.length + ' 張抽卡紀錄');
            } else {
              mergeGachaCards(arr1, true, notifyResult);
            }
          }
        }
      } catch (err1) {
        if (mySeq !== gachaReqSeq) return;
        var stCode = (err1 && err1.status) || 0;
        if (err1 && err1.name !== 'AbortError' && (stCode === 0 || stCode >= 500)) {
          state.gachaPhase = '快取重試中';
          state.sig = '';
          if (isCpnTabVisible()) renderPanel();
          await sleepMs(2500);
          if (mySeq !== gachaReqSeq) return;
          try {
            var ctrl2 = typeof AbortController !== 'undefined' ? new AbortController() : null;
            gachaAbortCtrl = ctrl2;
            var res2 = await fetchGachaStreamWithSalvage(uFull, 38000, ctrl2);
            if (mySeq !== gachaReqSeq) return;
            if (res2 && res2.salvaged && res2.salvaged.length > 0) {
              mergeGachaCards(res2.salvaged, false, notifyResult);
            } else if (res2 && res2.json) {
              var pay2 = unwrapTrpcItem(Array.isArray(res2.json) ? res2.json[0] : res2.json);
              mergeGachaCards(pay2, true, notifyResult);
            }
            return;
          } catch (err2) {
            if (mySeq !== gachaReqSeq) return;
            if (forceBreak) {
              var codeLbl = (err2 && err2.status) ? ('HTTP ' + err2.status) : '逾時';
              showMsg('⚠️ 伺服器卡池查詢 ' + codeLbl + '（已完整保留本地 ' + db.gachaList.length + ' 張紀錄，新抽卡會即時直通入庫）', '#d97706');
            }
          }
        }
      } finally {
        if (mySeq === gachaReqSeq) {
          gachaAbortCtrl = null;
          state.gachaLoading = false;
          state.gachaPhase = '';
          state.sig = '';
          if (isCpnTabVisible()) renderPanel();
        }
      }
    }

    function forceRescanGachaPool() {
      showMsg('🔄 正在重掃簽到卡池（保留現有 ' + db.gachaList.length + ' 張紀錄不清空）...', '#2563eb');
      var uArg = { json: null, meta: { values: ['undefined'] } };
      var uFast = '/api/trpc/gacha.checkCheckinStatus,gacha.getUserFreeDraws?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uArg, "1": uArg }));
      fetchJsonSafe(uFast, 8000).then(function(j) { handleApiResponse(uFast, j, false); }).catch(function() {});
      fetchGachaHistoryBg(true, true);
    }

    function fetchTrpcDirect(manual) {
      if (state.syncing && !manual) return;
      if (!manual && isQuietSnipeNow()) return;

      if (syncAbortCtrl) {
        try { syncAbortCtrl.abort(); } catch (e) {}
        syncAbortCtrl = null;
      }

      var mySync = ++syncReqSeq;
      state.syncing = true;
      state.sig = '';
      if (manual) showMsg('⚡ 正在極速無快取同步折價券、轉盤與抽卡次數...', '#2563eb');
      if (isCpnTabVisible()) renderPanel();

      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      syncAbortCtrl = ctrl;

      var uArg = { json: null, meta: { values: ['undefined'] } };
      var uFast1 = '/api/trpc/rewards.getAllRewardTypes,spin.getMyRewards,spin.getChances?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uArg, "1": uArg, "2": uArg }));
      var uFast2 = '/api/trpc/gacha.checkCheckinStatus,gacha.getUserFreeDraws?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uArg, "1": uArg }));

      Promise.all([
        fetchJsonSafe(uFast1, 10000, ctrl).then(function(j) { handleApiResponse(uFast1, j, false); }).catch(function() {}),
        fetchJsonSafe(uFast2, 8000, ctrl).then(function(j) { handleApiResponse(uFast2, j, false); }).catch(function() {})
      ]).finally(function() {
        if (mySync !== syncReqSeq) return;
        syncAbortCtrl = null;
        state.syncing = false;
        state.synced = true;
        state.sig = '';
        sanitizeStoredIntelNow();
        refreshTabBadge();
        if (isCpnTabVisible()) renderPanel();
        if (manual) {
          var sm = getSummary(), fRem = getTotalFreeDrawsRemaining();
          showMsg('✅ 已秒速同步！可用券 ' + sm.rem + ' 張 ｜ 剩餘免費 ' + fRem + ' 抽 ｜ 卡池 ' + db.gachaList.length + ' 張');
        }
        if (manual) fetchGachaHistoryBg(true, true);
        else setTimeout(function() { fetchGachaHistoryBg(false, false); }, 1800);
      });

      if (Object.keys(db.exactWinners).length < 50 && !isQuietSnipeNow()) {
        var uWin = '/api/trpc/auction.getAllWinnersWithCards?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uArg }));
        fetchJsonSafe(uWin, 30000).then(function(j) { handleApiResponse(uWin, j, false); }).catch(function() {});
      }
    }

    function ensureModalBg() {
      if (cpnModalBg && cpnModalBg.isConnected) return cpnModalBg;
      var ui = d.getElementById('vp-ui-wrap') || d.body;
      cpnModalBg = d.createElement('div');
      cpnModalBg.className = 'vp-modal-bg';
      cpnModalBg.onclick = function(e) { if (e.target === cpnModalBg) cpnModalBg.style.display = 'none'; };
      ui.appendChild(cpnModalBg);
      return cpnModalBg;
    }

    function openDeletionAuditModal() {
      var mBg = ensureModalBg();
      mBg.innerHTML = '';
      var box = d.createElement('div');
      box.className = 'vp-modal';
      box.style.maxWidth = '410px';
      box.innerHTML =
        '<div style="font-size:15px;font-weight:800;color:#c084fc;margin-bottom:6px;">🕵️ 刪單稽核 ＋ 遮罩帳號解碼報告</div>' +
        '<div id="vp-audit-status" style="font-size:12px;color:#fbbf24;margin-bottom:8px;">⏳ 正在翻頁拉取全站競標清單對帳...</div>' +
        '<div id="vp-audit-body" style="max-height:56vh;overflow-y:auto;background:#0f172a;border:1px solid #334155;border-radius:8px;padding:10px;font-size:12px;line-height:1.55;color:#e2e8f0;">請稍候 1～3 秒...</div>';
      var foot = d.createElement('div');
      foot.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
      var bClose = d.createElement('button');
      bClose.className = 'vp-btn vp-btn-slate';
      bClose.style.padding = '9px 14px';
      bClose.textContent = '關閉';
      bClose.onclick = function() { mBg.style.display = 'none'; };
      var bCopy = d.createElement('button');
      bCopy.className = 'vp-btn vp-btn-purple';
      bCopy.style.cssText = 'flex:1;padding:9px;';
      bCopy.textContent = '📋 複製稽核報告';
      foot.append(bClose, bCopy);
      box.appendChild(foot);
      mBg.appendChild(box);
      mBg.style.display = 'flex';

      var stEl = box.querySelector('#vp-audit-status'), bodyEl = box.querySelector('#vp-audit-body'), plainReport = '';
      bCopy.onclick = function() {
        if (!plainReport) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(plainReport).then(function() { showMsg('✅ 已複製稽核報告！'); }).catch(function() {});
        }
      };

      var knownAuctions = {};
      Object.keys(db.auctionSnap).forEach(function(id) {
        if (/^\d+$/.test(id)) knownAuctions[id] = { id: id, nm: db.auctionSnap[id].nm };
      });
      try {
        var intel = JSON.parse(ls.getItem('vp_intel_v5') || 'null');
        if (intel && intel.items) {
          Object.keys(intel.items).forEach(function(id) {
            if (/^\d+$/.test(id)) knownAuctions[id] = { id: id, nm: intel.items[id].nm };
          });
        }
      } catch (e) {}

      var serverAucIds = Object.assign({}, liveMarketIds);
      var tpls = [{ page: 1, limit: 100, status: 'ended' }, { page: 1, limit: 100 }];
      var pChain = Promise.resolve();
      tpls.forEach(function(tpl) {
        pChain = pChain.then(function() {
          var u1 = '/api/trpc/auction.getPaginated?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: tpl } }));
          return fetchJsonSafe(u1, 10000).then(function(j) {
            var pay = unwrapTrpcItem(Array.isArray(j) ? j[0] : j);
            if (!pay || pay.__trpcErr) return;
            var list = Array.isArray(pay.data) ? pay.data : [];
            list.forEach(function(x) { if (x && x.id) serverAucIds[String(x.id)] = 1; });
            var pg = pay.pagination || {};
            var totPages = Number(pg.totalPages || (pg.total ? Math.ceil(pg.total / (pg.limit || 100)) : 0)) || (list.length >= 100 ? 3 : 1);
            if (totPages > 1 && totPages <= 15) {
              var ps = [];
              for (var p = 2; p <= totPages; p++) {
                var pu = '/api/trpc/auction.getPaginated?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: Object.assign({}, tpl, { page: p }) } }));
                ps.push(fetchJsonSafe(pu, 10000).then(function(j2) {
                  var pay2 = unwrapTrpcItem(Array.isArray(j2) ? j2[0] : j2);
                  if (pay2 && Array.isArray(pay2.data)) {
                    pay2.data.forEach(function(x) { if (x && x.id) serverAucIds[String(x.id)] = 1; });
                  }
                }).catch(function() {}));
              }
              return Promise.all(ps);
            }
          }).catch(function() {});
        });
      });

      pChain.finally(function() {
        var sIds = Object.keys(serverAucIds).map(Number).filter(Boolean);
        var minId = sIds.length > 0 ? Math.min.apply(null, sIds) : 0, missing = [];
        if (sIds.length >= 5) {
          Object.keys(knownAuctions).forEach(function(id) {
            if (!serverAucIds[id] && Number(id) >= minId) missing.push(knownAuctions[id]);
          });
        }
        var delLogs = Object.keys(db.deletedLog).map(function(k) { return db.deletedLog[k]; });
        stEl.style.color = (delLogs.length || missing.length) ? '#f87171' : '#4ade80';
        stEl.textContent = (delLogs.length || missing.length) ? '🚨 偵測到移除紀錄！' : '✅ 對帳完成：無刪單紀錄，遮罩帳號全數解碼';
        var spinCnt = Object.keys(db.spinSnap).length, gachaCnt = Math.max(Object.keys(db.gachaSnap).length, db.gachaList.length);
        bodyEl.innerHTML =
          '<div style="font-weight:800;color:#4ade80;margin-bottom:4px;">🔓 遮罩帳號解碼</div><div style="margin-bottom:8px;">真實帳號池：<b>' + Object.keys(db.userPool).length + '</b> 人 ｜ 精準對照：<b>' + Object.keys(db.exactWinners).length + '</b> 筆</div>' +
          '<div style="font-weight:800;color:#fbbf24;margin-bottom:4px;">1. 🎁 個人獎品防刪快照</div><div style="margin-bottom:8px;">轉盤留存：<b>' + spinCnt + '</b> 筆 ｜ 簽到抽卡留存：<b>' + gachaCnt + '</b> 張 ｜ 被刪抓包：<b>' + delLogs.length + '</b></div>' +
          '<div style="font-weight:800;color:#38bdf8;margin-bottom:4px;">2. 🔨 競標全量對帳</div><div>歷史軌跡 <b>' + Object.keys(knownAuctions).length + '</b> 筆 vs 伺服器現存 <b>' + sIds.length + '</b> 筆（消失數：<b>' + missing.length + '</b>）</div>';
        plainReport = [
          '=== CARDSVIZLATI 刪單與解碼報告 v6.0 ===',
          '[帳號解碼] 真實帳號池:' + Object.keys(db.userPool).length + ' | 精準對照:' + Object.keys(db.exactWinners).length,
          '[個人獎品] 轉盤留存:' + spinCnt + ' | 卡池留存:' + gachaCnt + ' | 被刪抓包:' + delLogs.length,
          '[競標對帳] 歷史軌跡:' + Object.keys(knownAuctions).length + ' | 伺服器現存:' + sIds.length + ' | 消失數:' + missing.length
        ].join(NL);
      });
    }

    function extractPostCardsAndIngest(method, u, j) {
      if (method === 'POST' && /gacha\./i.test(u) && !/checkin/i.test(u)) {
        var pay = unwrapTrpcItem(Array.isArray(j) ? j[0] : j);
        var found = [];
        (function walk(nd, dp) {
          if (!nd || typeof nd !== 'object' || dp > 5) return;
          if (Array.isArray(nd)) { nd.forEach(function(x) { walk(x, dp + 1); }); return; }
          if (nd.cardName || (nd.cardRarity !== undefined && nd.name)) { found.push(nd); return; }
          Object.keys(nd).forEach(function(k) { if (nd[k] && typeof nd[k] === 'object') walk(nd[k], dp + 1); });
        })(pay, 0);
        if (found.length) ingestRealtimeCards(found);
      } else if (method === 'POST' && /spin\./i.test(u)) {
        setTimeout(function() { fetchTrpcDirect(false); }, 500);
      }
    }

    function hookWin(win) {
      if (!win || !win.fetch) return;
      try {
        if (win.__vpCpnHook60) return;
        win.__vpCpnHook60 = true;
        var of = win.fetch.bind(win);
        win.fetch = function() {
          var a0 = arguments[0], a1 = arguments[1];
          var u = typeof a0 === 'string' ? a0 : (a0 && a0.url ? String(a0.url) : '');
          var p = of.apply(win, arguments);

          if (!u || !/\/api\/trpc\//i.test(u)) return p;

          var method = String((a1 && a1.method) || (a0 && a0.method) || 'GET').toUpperCase();
          var relU = u.replace(location.origin, '');

          if (method === 'GET' && /^\/api\/trpc\/auction\.(getPaginated|getActive)\b/i.test(relU)) {
            return p.then(function(r) {
              if (!r || !r.ok) return r;
              return r.clone().text().then(function(txt) {
                try {
                  var j = JSON.parse(txt);
                  handleApiResponse(u, j, false);
                  if ((txt.indexOf('XXX') !== -1 || txt.indexOf('**') !== -1) && unmaskApiTree(j, 0)) {
                    return new win.Response(JSON.stringify(j), {
                      status: r.status,
                      headers: { 'Content-Type': 'application/json; charset=utf-8' }
                    });
                  }
                } catch (e) {}
                return r;
              }).catch(function() { return r; });
            });
          }

          if (/rewards|spin|gacha|auction|shares|auth\.me/i.test(relU)) {
            p.then(function(r) {
              if (!r || !r.ok) return;
              r.clone().json().then(function(j) {
                handleApiResponse(u, j, false);
                extractPostCardsAndIngest(method, u, j);
              }).catch(function() {});
            }).catch(function() {});
          }
          return p;
        };
      } catch (e) {}
    }

    function openManualAdd() {
      var mBg = ensureModalBg();
      mBg.innerHTML = '';
      var box = d.createElement('div');
      box.className = 'vp-modal';
      box.innerHTML = '<div style="font-size:15px;font-weight:800;color:#fbbf24;margin-bottom:8px;">🎟️ 手動登記額外折價券</div>';
      var dRow = d.createElement('div');
      dRow.style.cssText = 'display:flex;gap:8px;margin-bottom:10px;';
      var den = 150, b50 = d.createElement('button'), b150 = d.createElement('button');
      function syncBtn() {
        b50.className = 'vp-btn ' + (den === 50 ? 'vp-btn-gold' : 'vp-btn-slate');
        b50.style.flex = '1'; b50.style.padding = '9px'; b50.textContent = '🎟️ $50 折價券';
        b150.className = 'vp-btn ' + (den === 150 ? 'vp-btn-gold' : 'vp-btn-slate');
        b150.style.flex = '1'; b150.style.padding = '9px'; b150.textContent = '🎫 $150 折價券';
      }
      b50.onclick = function() { den = 50; syncBtn(); };
      b150.onclick = function() { den = 150; syncBtn(); };
      syncBtn();
      dRow.append(b50, b150);

      var cInp = d.createElement('input');
      cInp.className = 'vp-inp';
      cInp.style.cssText = 'font-size:14px;margin-bottom:8px;color:#fff;';
      cInp.placeholder = '輸入折扣碼或備註（選填）';
      var qInp = d.createElement('input');
      qInp.type = 'number';
      qInp.className = 'vp-inp';
      qInp.style.fontSize = '14px';
      qInp.value = '1';

      var foot = d.createElement('div');
      foot.style.cssText = 'display:flex;gap:8px;margin-top:12px;';
      var bCan = d.createElement('button');
      bCan.className = 'vp-btn vp-btn-slate';
      bCan.style.padding = '10px 14px';
      bCan.textContent = '取消';
      bCan.onclick = function() { mBg.style.display = 'none'; };

      var bOk = d.createElement('button');
      bOk.className = 'vp-btn vp-btn-gold';
      bOk.style.cssText = 'flex:1;padding:10px;';
      bOk.textContent = '✓ 加入清單';
      bOk.onclick = function() {
        var cd = cInp.value.trim(), q = Math.min(30, Math.max(1, parseInt(qInp.value, 10) || 1)), nowTs = Date.now();
        for (var i = 0; i < q; i++) {
          var uid = 'man_' + nowTs + '_' + i;
          db.items[uid] = {
            uid: uid, rawId: '', nm: den + '元蝦皮折價券(手動)', denom: den,
            code: q === 1 ? cd : (cd ? cd + '#' + (i + 1) : ''),
            status: 'unused', gotAt: fmtTime(nowTs), sortTs: nowTs, manual: true
          };
        }
        state.sig = '';
        saveDB();
        refreshTabBadge();
        renderPanel();
        mBg.style.display = 'none';
      };
      foot.append(bCan, bOk);
      box.append(dRow, cInp, qInp, foot);
      mBg.appendChild(box);
      mBg.style.display = 'flex';
    }

    function jumpToCheckinPool() {
      if (window.VP_CORE) window.VP_CORE.setMini(true);
      var stg = (window.VP_CORE && window.VP_CORE.getStageIframe()) || d.getElementById('vp-stage-persist');
      if (!stg) return;
      var focus = function() {
        try {
          var hdr = Array.from(stg.contentDocument.querySelectorAll('h2,h3,div,button,span')).find(function(el) {
            return el.children.length <= 2 && /抽獎卡池/.test((el.textContent || '').trim());
          });
          if (hdr) {
            hdr.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (/▶/.test(hdr.textContent || '')) hdr.click();
          }
        } catch (e) {}
      };
      if (stg.contentWindow && stg.contentWindow.location.pathname === '/') focus();
      else { stg.src = '/'; setTimeout(focus, 1100); }
    }

    function renderPanel() {
      if (!contentEl) return;
      var sm = getSummary(), spSt = db.spinStats, fRem = getTotalFreeDrawsRemaining();
      var gList = Array.isArray(db.gachaList) ? db.gachaList : [], sList = Array.isArray(db.spinList) ? db.spinList : [];
      var gDelLogs = Object.keys(db.deletedLog).filter(function(k) { return k.indexOf('gacha_') === 0; }).map(function(k) { return db.deletedLog[k]; });
      var remSpinsSig = spinChancesInfo ? Number(spinChancesInfo.remainingChances || 0) : 0;

      var sig = [
        state.subView, state.filterSt, state.filterDenom, state.gachaMode, state.spinMode,
        state.syncing ? 1 : 0, state.gachaLoading ? 1 : 0, state.gachaPhase,
        sm.r50, sm.u50, sm.r150, sm.u150, sm.list.length,
        fRem, gList.length, sList.length, remSpinsSig, gDelLogs.length,
        db.checkinStatus ? (db.checkinStatus.checkedIn ? 1 : 0) : -1
      ].join('|');
      if (sig === state.sig) return;
      state.sig = sig;
      contentEl.innerHTML = '';

      var navBar = d.createElement('div');
      navBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:7px;border-bottom:1px solid #334155;';
      var subPills = d.createElement('div');
      subPills.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;';
      [
        { k: 'coupon', t: '🎟️ 折價券(' + sm.rem + ')' },
        { k: 'gacha', t: '🎁 簽到抽卡(' + gList.length + (state.gachaLoading ? '⏳' : '') + ')' },
        { k: 'spin', t: '🎡 轉盤紀錄(' + (sList.length || (spSt ? spSt.total : 0)) + ')' }
      ].forEach(function(tab) {
        var p = d.createElement('span');
        p.className = 'vp-chip' + (state.subView === tab.k ? ' sel' : '');
        p.style.cssText = 'font-size:11.5px;padding:5px 9px;margin-top:0;';
        p.textContent = tab.t;
        p.onclick = function() { state.subView = tab.k; state.sig = ''; renderPanel(); };
        subPills.appendChild(p);
      });

      var topActs = d.createElement('div');
      topActs.style.cssText = 'display:flex;gap:4px;';
      var bAudit = d.createElement('button');
      bAudit.className = 'vp-btn vp-btn-purple';
      bAudit.textContent = '🕵️稽核';
      bAudit.onclick = openDeletionAuditModal;

      var bSync = d.createElement('button');
      bSync.className = 'vp-btn vp-btn-gold';
      bSync.textContent = state.syncing ? '⏳同步中' : '🔄同步';
      bSync.onclick = function() { fetchTrpcDirect(true); };
      topActs.append(bAudit, bSync);
      navBar.append(subPills, topActs);
      contentEl.appendChild(navBar);

      if (state.subView === 'coupon') {
        var grid = d.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;';
        [
          { d: 50, icon: '🎟️ $50 折價券', col: '#38bdf8', valCol: '#4ade80', rem: sm.r50, used: sm.u50, del: sm.d50 },
          { d: 150, icon: '🎫 $150 折價券', col: '#fbbf24', valCol: '#fbbf24', rem: sm.r150, used: sm.u150, del: sm.d150 }
        ].forEach(function(c) {
          var card = d.createElement('div');
          card.style.cssText = 'background:linear-gradient(145deg,#162036,#0f172a);border-radius:10px;padding:10px 12px;cursor:pointer;border:1.5px solid ' + (state.filterDenom === c.d ? c.col : '#334155') + ';';
          card.onclick = function() { state.filterDenom = state.filterDenom === c.d ? 0 : c.d; state.sig = ''; renderPanel(); };
          card.innerHTML =
            '<div style="font-size:12px;font-weight:800;color:' + c.col + ';">' + c.icon + '</div>' +
            '<div style="font-size:22px;font-weight:900;color:' + c.valCol + ';margin:4px 0;">剩 ' + c.rem + ' <span style="font-size:12px;color:#cbd5e1;">張</span></div>' +
            '<div style="font-size:11px;color:#94a3b8;">已用 <b style="color:#f87171;">' + c.used + '</b> 張' + (c.del ? (' · <b style="color:#c084fc;">被刪 ' + c.del + '</b>') : '') + '</div>';
          grid.appendChild(card);
        });
        contentEl.appendChild(grid);

        var bar = d.createElement('div');
        bar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:8px;';
        var pills = d.createElement('div');
        pills.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
        [
          { k: 'unused', t: '🟢 可用(' + sm.rem + ')' },
          { k: 'used', t: '🔴 已用(' + sm.used + ')' },
          { k: 'deleted', t: '🗑️ 被刪(' + sm.del + ')' },
          { k: 'all', t: '📋 全部(' + sm.list.length + ')' }
        ].forEach(function(o) {
          var sp = d.createElement('span');
          sp.className = 'vp-chip' + (state.filterSt === o.k ? ' sel' : '');
          sp.style.cssText = 'font-size:11px;padding:4px 7px;margin-top:0;';
          sp.textContent = o.t;
          sp.onclick = function() { state.filterSt = o.k; state.sig = ''; renderPanel(); };
          pills.appendChild(sp);
        });
        var bAdd = d.createElement('button');
        bAdd.className = 'vp-btn vp-btn-slate';
        bAdd.textContent = '+手動登記';
        bAdd.onclick = openManualAdd;
        bar.append(pills, bAdd);
        contentEl.appendChild(bar);

        var cList = sm.list.filter(function(x) {
          if (state.filterSt !== 'all' && x.st !== state.filterSt) return false;
          return !(state.filterDenom > 0 && x.it.denom !== state.filterDenom);
        });
        if (!cList.length) {
          var emp = d.createElement('div');
          emp.style.cssText = 'text-align:center;padding:20px 12px;color:#94a3b8;font-size:12px;background:#161f33;border-radius:8px;';
          emp.textContent = state.filterSt === 'deleted' ? '✅ 目前沒有任何折價券被平台刪除。' : '目前沒有符合條件的折價券。';
          contentEl.appendChild(emp);
          return;
        }
        cList.forEach(function(x) {
          var it = x.it, st = x.st, manTs = db.manualUsed[it.uid];
          var row = d.createElement('div');
          row.className = 'vp-mcard';
          row.style.borderLeft = '4px solid ' + (st === 'unused' ? '#10b981' : (st === 'deleted' ? '#a855f7' : '#ef4444'));
          var bStyle = it.denom === 150 ? 'background:#f59e0b;color:#000;' : 'background:#0284c7;color:#fff;';
          var stTag = st === 'unused'
            ? '<span class="vp-tag" style="background:#059669;color:#fff;">尚未使用</span>'
            : (st === 'deleted'
              ? '<span class="vp-tag" style="background:#7c3aed;color:#fff;">🗑️ 已刪除</span>'
              : '<span class="vp-tag" style="background:#dc2626;color:#fff;">已用掉</span>');
          var left = d.createElement('div');
          left.style.cssText = 'flex:1;min-width:0;';
          left.innerHTML =
            '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;"><span style="padding:2px 6px;border-radius:4px;font-size:11px;font-weight:900;' + bStyle + '">$' + (it.denom || '') + '</span><span style="font-size:12.5px;font-weight:800;color:#fff;">' + it.nm + '</span>' + stTag + '</div>' +
            '<div style="font-size:11px;color:#94a3b8;margin-top:3px;">' + (it.rawId ? '紀錄 #' + it.rawId + ' · ' : '') + (it.code ? ('折扣碼: <b style="color:#fbbf24;">' + it.code + '</b> · ') : '') + (st === 'used' ? ('✓ ' + (it.status === 'used' ? (it.usedAt || '系統核銷') : ('手動標記 ' + manTs)) + ' · ') : '') + '獲獎 ' + (it.gotAt || '') + '</div>';
          var right = d.createElement('div');
          if (st === 'unused') {
            var bUse = d.createElement('button');
            bUse.className = 'vp-btn vp-btn-slate';
            bUse.textContent = '✓標已用';
            bUse.onclick = function() {
              db.manualUsed[it.uid] = fmtTime(Date.now()).slice(5);
              state.sig = ''; saveDB(); refreshTabBadge(); renderPanel();
            };
            right.appendChild(bUse);
          } else if (st === 'used' && manTs && it.status !== 'used') {
            var bUn = d.createElement('button');
            bUn.className = 'vp-btn vp-btn-slate';
            bUn.textContent = '↩恢復';
            bUn.onclick = function() {
              delete db.manualUsed[it.uid];
              state.sig = ''; saveDB(); refreshTabBadge(); renderPanel();
            };
            right.appendChild(bUn);
          }
          row.append(left, right);
          contentEl.appendChild(row);
        });
        return;
      }

      if (state.subView === 'gacha') {
        var freeCards = gList.filter(function(c) { return c.isFreePool; });
        var hitCards = gList.filter(function(c) { return c.isHit; });
        var commonCards = gList.filter(function(c) { return !c.isHit; });
        var chkHtml = db.checkinStatus
          ? (db.checkinStatus.checkedIn ? '<span style="color:#4ade80;">✅ 今日已簽到</span>' : '<span style="color:#f87171;">⚠️ 今日未簽到</span>')
          : '<span style="color:#94a3b8;">已連線</span>';

        var statBar = d.createElement('div');
        statBar.className = 'vp-statbar';
        statBar.innerHTML =
          '<div>每日登入簽到<div class="vp-mval" style="font-size:12.5px;">' + chkHtml + '</div></div>' +
          '<div>剩餘免費抽數<div class="vp-mval" style="color:' + (fRem > 0 ? '#4ade80' : '#94a3b8') + ';">' + fRem + ' 次</div></div>' +
          '<div>簽到池已抽<div class="vp-mval" style="color:#38bdf8;">' + (freeCards.length || gList.length) + ' 張' + (state.gachaLoading ? ' <span style="font-size:10px;color:#fbbf24;">(' + (state.gachaPhase || '對帳中') + ')</span>' : '') + '</div></div>';
        contentEl.appendChild(statBar);

        var statPool = freeCards.length > 0 ? freeCards : gList;
        if (statPool.length > 0) {
          var countByNm = {};
          statPool.forEach(function(c) { countByNm[c.nm] = (countByNm[c.nm] || 0) + 1; });
          var distParts = Object.keys(countByNm).sort(function(a, b) { return countByNm[b] - countByNm[a]; }).map(function(nm) {
            var cnt = countByNm[nm], pct = ((cnt / statPool.length) * 100).toFixed(1), isSpec = !isCommonCardName(nm, '', '');
            return '<span style="color:' + (isSpec ? '#fbbf24;font-weight:800' : '#cbd5e1') + ';">' + nm + ' × ' + cnt + ' (' + pct + '%)</span>';
          });
          var distBox = d.createElement('div');
          distBox.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:8px;padding:7px 10px;margin-bottom:8px;font-size:11px;line-height:1.5;color:#94a3b8;';
          distBox.innerHTML = '📊 <b style="color:#fff;">簽到池實際出貨統計：</b>' + distParts.join(' ｜ ');
          contentEl.appendChild(distBox);
        }

        var gBar = d.createElement('div');
        gBar.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;margin-bottom:8px;';
        var gPills = d.createElement('div');
        gPills.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
        [
          { k: 'all', t: '📋 逐筆(' + gList.length + ')' },
          { k: 'daily', t: '📅 依日期' },
          { k: 'hit', t: '🏆 特殊/PSA(' + hitCards.length + ')' },
          { k: 'common', t: '📦 普獎(' + commonCards.length + ')' },
          { k: 'deleted', t: '🗑️ 被刪(' + gDelLogs.length + ')' }
        ].forEach(function(o) {
          var sp = d.createElement('span');
          sp.className = 'vp-chip' + (state.gachaMode === o.k ? ' sel' : '');
          sp.style.cssText = 'font-size:11px;padding:4px 7px;margin-top:0;';
          sp.textContent = o.t;
          sp.onclick = function() { state.gachaMode = o.k; state.sig = ''; renderPanel(); };
          gPills.appendChild(sp);
        });

        var gRightActs = d.createElement('div');
        gRightActs.style.cssText = 'display:flex;gap:4px;';
        var bRescan = d.createElement('button');
        bRescan.className = 'vp-btn vp-btn-slate';
        bRescan.textContent = state.gachaLoading ? '⚡強制重掃' : '🔄重掃池';
        bRescan.onclick = forceRescanGachaPool;

        var bGoPool = d.createElement('button');
        bGoPool.className = 'vp-btn ' + (fRem > 0 ? 'vp-btn-green' : 'vp-btn-blue');
        bGoPool.textContent = fRem > 0 ? ('🎰 去抽(' + fRem + ')') : '↗ 簽到池';
        bGoPool.onclick = jumpToCheckinPool;
        gRightActs.append(bRescan, bGoPool);
        gBar.append(gPills, gRightActs);
        contentEl.appendChild(gBar);

        if (state.gachaMode === 'deleted') {
          if (!gDelLogs.length) {
            var empD = d.createElement('div');
            empD.style.cssText = 'text-align:center;padding:20px 12px;color:#94a3b8;font-size:12px;background:#161f33;border-radius:8px;';
            empD.innerHTML = '✅ 目前 <b>' + gList.length + '</b> 筆抽獎卡牌皆完整保留，無被刪除紀錄。';
            contentEl.appendChild(empD);
          } else {
            gDelLogs.forEach(function(dl) {
              var dRow = d.createElement('div');
              dRow.className = 'vp-mcard';
              dRow.style.borderLeft = '4px solid #a855f7';
              dRow.innerHTML = '<div style="flex:1;"><div style="font-size:12.5px;font-weight:800;color:#e9d5ff;">🗑️ ' + dl.nm + ' (#' + dl.id + ')</div><div style="font-size:11px;color:#94a3b8;margin-top:2px;">' + dl.info + ' · 偵測時間 ' + dl.detectedAt + '</div></div>';
              contentEl.appendChild(dRow);
            });
          }
          return;
        }

        if (state.gachaMode === 'daily') {
          var dayGroups = {}, dayOrder = [];
          gList.forEach(function(c) {
            var dk = c.dateStr || '歷史抽卡';
            if (!dayGroups[dk]) { dayGroups[dk] = []; dayOrder.push(dk); }
            dayGroups[dk].push(c);
          });
          dayOrder.forEach(function(dk) {
            var items = dayGroups[dk], smap = {};
            items.forEach(function(it) {
              var k = it.nm + (it.psa ? ' [PSA' + it.psa + ']' : '');
              smap[k] = (smap[k] || 0) + 1;
            });
            var card = d.createElement('div');
            card.className = 'vp-mcard';
            card.style.borderLeft = '4px solid ' + (items.some(function(x) { return x.isHit; }) ? '#f59e0b' : '#38bdf8');
            card.innerHTML =
              '<div style="flex:1;"><div style="display:flex;justify-content:space-between;"><span style="font-size:13px;font-weight:800;color:#fbbf24;">📅 ' + dk + '</span><span class="vp-tag" style="background:#1e3a8a;color:#93c5fd;">共 ' + items.length + ' 抽</span></div>' +
              '<div style="font-size:12px;color:#fff;margin-top:4px;font-weight:700;">' + Object.keys(smap).map(function(k) { return k + ' ×' + smap[k]; }).join('、') + '</div></div>';
            contentEl.appendChild(card);
          });
          return;
        }

        var targetGacha = state.gachaMode === 'hit' ? hitCards : (state.gachaMode === 'common' ? commonCards : gList);
        if (!targetGacha.length) {
          var empG = d.createElement('div');
          empG.style.cssText = 'text-align:center;padding:20px 12px;color:#94a3b8;font-size:12px;background:#161f33;border-radius:8px;';
          empG.textContent = state.gachaLoading ? '⏳ 正在背景對帳載入抽卡明細...' : '目前此分類尚無抽卡紀錄。';
          contentEl.appendChild(empG);
          return;
        }
        targetGacha.slice(0, 160).forEach(function(c, idx) {
          var row = d.createElement('div');
          row.className = 'vp-mcard';
          row.style.borderLeft = '4px solid ' + (c.isHit ? '#f59e0b' : '#334155');
          var leftWrap = d.createElement('div');
          leftWrap.style.cssText = 'display:flex;align-items:center;gap:9px;flex:1;min-width:0;';
          if (c.img) {
            var tbox = d.createElement('div');
            tbox.className = 'vp-tbox';
            tbox.style.width = '38px';
            tbox.style.height = '38px';
            var im = d.createElement('img');
            im.className = 'vp-timg';
            im.loading = 'lazy';
            im.decoding = 'async';
            im.referrerPolicy = 'no-referrer';
            im.onload = function() { this.style.opacity = '1'; };
            im.src = c.img;
            tbox.appendChild(im);
            leftWrap.appendChild(tbox);
          }
          var info = d.createElement('div');
          info.style.cssText = 'flex:1;min-width:0;';
          info.innerHTML =
            '<div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;"><span class="vp-tag" style="background:#065f46;color:#6ee7b7;margin-left:0;">🎁簽到免費抽</span><span style="font-size:12.5px;font-weight:800;color:' + (c.isHit ? '#fbbf24' : '#fff') + ';">' + c.nm + '</span>' + (c.psa ? '<span class="vp-tag" style="background:#f59e0b;color:#000;">PSA ' + c.psa + '</span>' : '<span class="vp-tag" style="background:#334155;color:#cbd5e1;">' + (c.cType || '裸卡') + '</span>') + '</div>' +
            '<div style="font-size:11px;color:#94a3b8;margin-top:3px;">第 ' + (targetGacha.length - idx) + ' 抽 · 編號 #' + c.id + (c.gotAt ? (' · 抽獎時間 <b style="color:#cbd5e1;">' + c.gotAt + '</b>') : '') + '</div>';
          leftWrap.appendChild(info);
          row.appendChild(leftWrap);
          contentEl.appendChild(row);
        });
        return;
      }

      if (state.subView === 'spin') {
        var remSpins = spinChancesInfo ? Number(spinChancesInfo.remainingChances || 0) : 0;
        var winSpins = sList.filter(function(x) { return !x.isMiss; });
        var missSpins = sList.filter(function(x) { return x.isMiss; });
        var sStat = d.createElement('div');
        sStat.className = 'vp-statbar';
        sStat.innerHTML =
          '<div>剩餘轉盤次數<div class="vp-mval" style="color:' + (remSpins > 0 ? '#4ade80' : '#94a3b8') + ';">' + remSpins + ' 次</div></div>' +
          '<div>累計已轉紀錄<div class="vp-mval" style="color:#fbbf24;">' + sList.length + ' 筆</div></div>' +
          '<div>中獎 / 空轉<div class="vp-mval" style="font-size:12px;color:#38bdf8;">' + winSpins.length + ' 獎 / ' + missSpins.length + ' 空</div></div>';
        contentEl.appendChild(sStat);

        var sBar = d.createElement('div');
        sBar.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px;';
        [
          { k: 'all', t: '📋 全部紀錄(' + sList.length + ')' },
          { k: 'win', t: '🏆 只看有中獎(' + winSpins.length + ')' },
          { k: 'miss', t: '⚪ 再接再厲(' + missSpins.length + ')' }
        ].forEach(function(o) {
          var sp = d.createElement('span');
          sp.className = 'vp-chip' + (state.spinMode === o.k ? ' sel' : '');
          sp.style.cssText = 'font-size:11px;padding:4px 8px;margin-top:0;';
          sp.textContent = o.t;
          sp.onclick = function() { state.spinMode = o.k; state.sig = ''; renderPanel(); };
          sBar.appendChild(sp);
        });
        contentEl.appendChild(sBar);

        (state.spinMode === 'win' ? winSpins : (state.spinMode === 'miss' ? missSpins : sList)).slice(0, 120).forEach(function(s) {
          var row = d.createElement('div');
          row.className = 'vp-mcard';
          row.style.borderLeft = '4px solid ' + (s.isMiss ? '#475569' : (s.isCpn ? '#10b981' : '#f59e0b'));
          var tag = s.isMiss
            ? '<span class="vp-tag" style="background:#334155;color:#94a3b8;">未中獎</span>'
            : (s.isCpn ? '<span class="vp-tag" style="background:#059669;color:#fff;">折價券</span>' : '<span class="vp-tag" style="background:#f59e0b;color:#000;">🏆 大獎</span>');
          row.innerHTML =
            '<div style="flex:1;"><div style="font-size:12.5px;font-weight:800;color:' + (s.isMiss ? '#94a3b8' : '#fff') + ';">' + s.nm + tag + '</div>' +
            '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">紀錄 #' + s.id + ' · 抽獎時間 <b style="color:#cbd5e1;">' + (s.gotAt || '') + '</b></div></div>';
          contentEl.appendChild(row);
        });
      }
    }

    function refreshTabBadge() {
      if (!tabEntry) return;
      var sm = getSummary(), fRem = getTotalFreeDrawsRemaining();
      var txt = fRem > 0 ? ('🎁券' + sm.rem + '·抽' + fRem) : ('🎁券·抽(' + sm.rem + ')');
      tabEntry.setLabel(txt);
    }

    // 透過 VP_CORE 標準 API 乾淨掛載分頁與事件（零輪詢、不掃描隱藏搶標頁）
    function initWithCore() {
      var C = window.VP_CORE;
      if (!C || tabEntry) return;

      tabEntry = C.registerTab('cpn', '🎁券·抽(0)', 40, function(sec) {
        secEl = sec;
        contentEl = d.createElement('div');
        sec.appendChild(contentEl);
      }, function() {
        state.sig = '';
        renderPanel();
        if (!state.synced && !state.syncing) fetchTrpcDirect(false);
      });

      refreshTabBadge();
      sanitizeStoredIntelNow();

      C.on('intelChange', function() {
        sanitizeStoredIntelNow();
        scheduleDomUnmask();
      });
      C.on('marketChange', function() {
        sanitizeStoredIntelNow();
        scheduleDomUnmask();
      });
      C.on('stageLoad', function(stg) {
        try {
          if (stg && stg.contentWindow) hookWin(stg.contentWindow);
          if (stg && stg.contentDocument) {
            shieldStageDoc(stg.contentDocument);
            setTimeout(function() { if (stg.contentDocument) shieldStageDoc(stg.contentDocument); }, 850);
          }
        } catch (e) {}
      });

      try {
        var initStg = C.getStageIframe();
        if (initStg && initStg.contentWindow) hookWin(initStg.contentWindow);
        if (initStg && initStg.contentDocument) shieldStageDoc(initStg.contentDocument);
      } catch (e) {}
    }

    hookWin(window);

    if (window.VP_CORE) {
      initWithCore();
    } else {
      window.addEventListener('vp-core-ready', initWithCore, { once: true });
      var wTicks = 0;
      var wt = setInterval(function() {
        if (window.VP_CORE || ++wTicks > 50) {
          clearInterval(wt);
          if (window.VP_CORE) initWithCore();
        }
      }, 250);
    }

    setTimeout(function() { fetchTrpcDirect(false); }, 500);

    // 降頻至 2000ms 省電檢查：僅同步抽卡橋接與可見舞台遮罩，絕不觸碰隱藏搶標 Iframe
    setInterval(function() {
      pollFastDrawBridge();
      if (isQuietSnipeNow()) return;
      var stg = (window.VP_CORE && window.VP_CORE.getStageIframe()) || d.getElementById('vp-stage-persist');
      if (stg && stg.contentWindow) hookWin(stg.contentWindow);
      if (stg && stg.contentDocument && (!window.VP_CORE || window.VP_CORE.isMini())) {
        shieldStageDoc(stg.contentDocument);
      }
      if (window.VP_CORE && !window.VP_CORE.isMini()) {
        patchVisibleMaskedDOM(d, true);
      }
    }, 2000);
  }

  if (window.wrappedJSObject && !window.__vpCpnPageWorld60) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpCpnPageWorld60=1;(' + VP_COUPON_MOD.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpCpnPageWorld60 === 1) return;
    } catch (e) {}
  }
  VP_COUPON_MOD();
})();

  } catch (e) { console.error('[VP 4_coupon_unmask.js]', e); }

  try {
// ==UserScript==
// @name         CARDSVIZLATI PRO 模組1：核心搶標戰情室 v6.6.4 Step 4 Premium（頂級會員戰情室＋背景通知＋0.2 秒尾刀）
// @namespace    https://cards.vizlati.com/
// @version      6.6.7-step7-vvvip
// @description  Step 1 穩定骨架上恢復 v6.3 核心：登入跳轉 watchdog、完整 VP_CORE 橋接、openBidModal、主控台直出、背景監控、0.2 秒尾刀與原生通知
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
    var VERSION = '6.6.7-step7-vvvip';
    var BUILD = '2026-12-15-step7-vvvip';
    var existingState = window.__VP_CORE_STATE__;
    if (existingState && existingState.version === VERSION && typeof existingState.ensureMounted === 'function') {
      existingState.injectionCount = (existingState.injectionCount || 1) + 1;
      existingState.ensureMounted('reinject', true);
      if (typeof existingState.refreshDiagnostics === 'function') existingState.refreshDiagnostics();
      return;
    }
    if (existingState && typeof existingState.cleanup === 'function') {
      try { existingState.cleanup(); } catch (cleanupError) {}
    }
    window.__vpCoreVer = 6.62;

    try { localStorage.removeItem('vpro_code'); } catch (e) {}

    var d = document, ls = localStorage, NL = '\n';
    var state = {
      version: VERSION,
      build: BUILD,
      startedAt: Date.now(),
      injectionCount: 1,
      remountCount: 0,
      routeChangeCount: 0,
      lastRoute: location.href,
      errors: [],
      modules: {},
      root: null,
      styleEl: null,
      observer: null,
      healthTimer: null,
      ensureTimers: [],
      routeTimers: [],
      observedBody: null,
      observedHead: null,
      originalPushState: null,
      originalReplaceState: null,
      ui: {},
      ensureMounted: null,
      refreshDiagnostics: null,
      cleanup: null
    };
    window.__VP_CORE_STATE__ = state;

    function vpNowTime() {
      var dt = new Date();
      function pad(n) { return (n < 10 ? '0' : '') + n; }
      return pad(dt.getHours()) + ':' + pad(dt.getMinutes()) + ':' + pad(dt.getSeconds());
    }
    function vpNormalizeError(error) {
      if (!error) return 'Unknown error';
      if (typeof error === 'string') return error;
      if (error.message) return String(error.message);
      try { return String(error); } catch (e) { return 'Unknown error'; }
    }
    function vpReportError(moduleName, error) {
      var message = vpNormalizeError(error);
      var now = Date.now();
      var last = state.errors.length ? state.errors[state.errors.length - 1] : null;
      if (last && last.module === moduleName && last.message === message && now - last.at < 10000) {
        last.count += 1;
        last.at = now;
        last.time = vpNowTime();
      } else {
        state.errors.push({
          module: moduleName || 'unknown',
          message: message,
          stack: error && error.stack ? String(error.stack).slice(0, 1200) : '',
          at: now,
          time: vpNowTime(),
          count: 1
        });
        if (state.errors.length > 30) state.errors.splice(0, state.errors.length - 30);
      }
      if (state.ui && typeof state.ui.renderErrors === 'function') {
        try { state.ui.renderErrors(); } catch (uiError) {}
      }
      try {
        if (window.VP_NATIVE && typeof window.VP_NATIVE.onJsError === 'function') {
          window.VP_NATIVE.onJsError(moduleName || 'vp-core', message, 0);
        }
      } catch (nativeError) {}
      return null;
    }
    function vpRunModule(moduleName, fn) {
      var started = Date.now();
      state.modules[moduleName] = { status: 'running', at: vpNowTime(), ms: 0 };
      try {
        var result = fn();
        state.modules[moduleName] = { status: 'ok', at: vpNowTime(), ms: Date.now() - started };
        return result;
      } catch (error) {
        state.modules[moduleName] = {
          status: 'error', at: vpNowTime(), ms: Date.now() - started,
          message: vpNormalizeError(error)
        };
        vpReportError(moduleName, error);
        return null;
      }
    }
    function vpLooksLikeOurError(text) {
      return /VP_CORE_BOOT|vpRunModule|registerTab|openBidModal|directBidFromConsole|coreTick|syncWorkers|1_core_snipe|__VP_CORE_STATE__/.test(String(text || ''));
    }
    function vpOnWindowError(event) {
      var probe = [event && event.message, event && event.filename, event && event.error && event.error.stack].join('\n');
      if (vpLooksLikeOurError(probe)) vpReportError('global', (event && event.error) || (event && event.message));
    }
    function vpOnUnhandledRejection(event) {
      var reason = event && event.reason;
      var probe = [vpNormalizeError(reason), reason && reason.stack].join('\n');
      if (vpLooksLikeOurError(probe)) vpReportError('global-promise', reason);
    }
    window.addEventListener('error', vpOnWindowError, true);
    window.addEventListener('unhandledrejection', vpOnUnhandledRejection, true);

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
      bgMonitor: ls.getItem('vp_bg_monitor') !== '0',
      newListingNotify: ls.getItem('vp_new_listing_notify') !== '0',
      newListingKeywords: ls.getItem('vp_new_listing_keywords') || '',
      antiSniper: ls.getItem('vp_anti_sniper') !== '0',
      skipShopeeCheckin: ls.getItem('vp_skip_shopee_checkin') !== '0',
      autoShareWin: ls.getItem('vp_auto_share_win') !== '0'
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
      ls.setItem('vp_bg_monitor', cfg.bgMonitor ? '1' : '0');
      ls.setItem('vp_new_listing_notify', cfg.newListingNotify ? '1' : '0');
      ls.setItem('vp_new_listing_keywords', cfg.newListingKeywords || '');
      ls.setItem('vp_anti_sniper', cfg.antiSniper ? '1' : '0');
      ls.setItem('vp_skip_shopee_checkin', cfg.skipShopeeCheckin ? '1' : '0');
      ls.setItem('vp_auto_share_win', cfg.autoShareWin ? '1' : '0');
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

    var listeners = { intelChange: [], marketChange: [], wlChange: [], stageLoad: [], routeChange: [] };
    function emit(evt, arg) {
      var arr = listeners[evt] || [];
      for (var i = 0; i < arr.length; i++) {
        try { arr[i](arg); } catch (e) { vpReportError('event-' + evt, e); }
      }
    }

    function pushIntelFeed(type, msg, id, p) {
      intelDB.feed.unshift({ t: nowTimeStr(), type: type, msg: msg, id: id || '', p: p || 0 });
      if (intelDB.feed.length > 55) intelDB.feed.pop();
      saveIntelLazy();
      emit('intelChange', 'feed');
    }

    function recordBidderAct(who, price, cardNm, isWin, isSnipe, auctionId, snipeSec, increment) {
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
      if (isSnipe) {
        b.snipes++;
        if (typeof snipeSec === 'number' && snipeSec >= 0 && snipeSec <= 10) {
          b.lastSnipeSec = snipeSec;
          b.avgSnipeSec = b.avgSnipeSec === undefined ? snipeSec : Math.round(((b.avgSnipeSec * (b.snipes - 1)) + snipeSec) / b.snipes * 10) / 10;
        }
        if (increment > 0) {
          b.lastIncrement = increment;
          b.avgIncrement = b.avgIncrement === undefined ? increment : Math.round(((b.avgIncrement * (b.snipes - 1)) + increment) / b.snipes);
        }
      }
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

    function rivalRisk(who) {
      var w = cleanWho(who);
      if (!w) return { score: 0, level: '低', bidder: null };
      var b = intelDB.bidders[w.toLowerCase()] || null;
      if (!b) return { score: 0, level: '低', bidder: null };
      var score = Math.min(100, (b.snipes || 0) * 24 + (b.wins || 0) * 4 + Math.min(16, b.bids || 0));
      var level = score >= 72 ? '極高' : (score >= 44 ? '高' : (score >= 20 ? '中' : '低'));
      return { score: score, level: level, bidder: b };
    }

    var badImgs = {}, cdnBases = {}, imgPrefixes = {};
    var marketMap = {}, workers = {};
    var marketStats = { synced: false, syncing: false, active: -1, ended: -1 };
    var intelBooted = Object.keys(intelDB.items).length > 0;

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
        pushIntelFeed('NEW', '🆕 新卡開標：' + nm + (price ? ' ($' + fmtNum(price) + ')' : ''), sid, price);
        showToast('🚨 發現新開標：' + nm.slice(0, 15), '#d97706');
        // 新品通知由原生背景服務統一發送，避免 App 開啟時與 JS 重複通知。
      }
      saveIntelLazy();
      emit('intelChange', 'item');
    }

    function parseQuantity(title) {
      var t = String(title || '').replace(/PSA\s*\d+|CGC\s*[\d.]+|BGS\s*[\d.]+|\d+\s*週年|\d+th|第\d+彈/gi, ' ');
      var cn = { '一': 1, '二': 2, '兩': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
      var m = t.match(/(\d+)\s*(盒|箱|組|入|包)/) || t.match(/一組\s*(\d+)\s*卡/) || t.match(/(\d+)\s*卡\s*(一組|套組)/);
      if (m) return Math.max(1, parseInt(m[1], 10) || 1);
      m = t.match(/([一二兩三四五六七八九十])\s*(盒|箱|組|入|包)/);
      if (m) return cn[m[1]] || 1;
      if (/原盒原膜|一盒|單盒/.test(t)) return 1;
      return 1;
    }

    function verifyPriceIdentity(title, imageAlt) {
      var qty = parseQuantity(title);
      var clean = String(title || '').replace(/【.*?】|\[.*?\]|\(.*?\)|（.*?）/g, ' ').trim();
      var alt = String(imageAlt || '').trim();
      var confidence = alt && clean && (alt.indexOf(clean.slice(0, 6)) !== -1 || clean.indexOf(alt.slice(0, 6)) !== -1) ? '高' : (alt ? '中' : '需人工確認圖片');
      var q = encodeURIComponent(clean);
      return {
        quantity: qty,
        confidence: confidence,
        query: clean,
        links: {
          wl: 'https://wlcardall.com/catalog/',
          snkrdunk: 'https://snkrdunk.com/search?keyword=' + q,
          collectr: 'https://app.getcollectr.com/search?q=' + q
        }
      };
    }

    var snkrdunkCache = {};
    function translateSnkrdunkQuery(query) {
      var q = String(query || '').replace(/[／：]/g, ' ').replace(/\s+/g, ' ').trim();
      var map = [
        [/30週年/g, '30th Anniversary ポケモン 30周年'], [/寶可夢/g, 'Pokemon ポケモン'],
        [/噴火龍/g, 'Charizard リザードン'], [/皮卡丘/g, 'Pikachu ピカチュウ'],
        [/耿鬼/g, 'Gengar ゲンガー'], [/暴鯉龍/g, 'Gyarados ギャラドス'],
        [/超級進化/g, 'Mega Evolution メガ進化'], [/原盒原膜|原盒/g, 'Booster Box'],
        [/日版/g, 'Japanese'], [/繁中/g, 'Chinese'], [/一盒|三盒|盒/g, 'Box']
      ];
      map.forEach(function(pair) { q = q.replace(pair[0], pair[1]); });
      return q;
    }
    function fetchSnkrdunkAvg(query) {
      var q = translateSnkrdunkQuery(query);
      if (!q) return Promise.resolve(null);
      var cached = snkrdunkCache[q.toLowerCase()];
      if (cached && Date.now() - cached.ts < 20 * 60 * 1000) return Promise.resolve(cached.data);
      var url = 'https://snkrdunk.com/search?keyword=' + encodeURIComponent(q);
      if (window.VP_NATIVE && typeof window.VP_NATIVE.fetchSnkrdunkPrices === 'function') {
        return Promise.resolve().then(function() {
          var prices = JSON.parse(window.VP_NATIVE.fetchSnkrdunkPrices(q) || '[]');
          if (!prices.length) return null;
          prices.sort(function(a, b) { return a - b; });
          var trim = prices.length >= 8 ? prices.slice(Math.floor(prices.length * 0.15), Math.ceil(prices.length * 0.85)) : prices;
          var avgJpy = Math.round(trim.reduce(function(a, b) { return a + b; }, 0) / trim.length);
          var jpyTwd = parseFloat(ls.getItem('vp_jpy_twd') || '0.21'); if (!jpyTwd || jpyTwd <= 0) jpyTwd = 0.21;
          var result = { source: 'SNKRDUNK', count: trim.length, avgJpy: avgJpy, avgTwd: Math.round(avgJpy * jpyTwd), jpyTwd: jpyTwd, minJpy: trim[0], maxJpy: trim[trim.length - 1], url: url };
          snkrdunkCache[q.toLowerCase()] = { ts: Date.now(), data: result };
          return result;
        });
      }
      return fetch(url, { credentials: 'omit', cache: 'no-store' })
        .then(function(r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(function(html) {
          var prices = [];
          var re = /¥([\d,]+)/g, m;
          while ((m = re.exec(html)) !== null) {
            var v = parseInt(m[1].replace(/,/g, ''), 10);
            if (v >= 300 && v <= 5000000) prices.push(v);
          }
          if (!prices.length) return null;
          prices.sort(function(a, b) { return a - b; });
          var trim = prices.length >= 8 ? prices.slice(Math.floor(prices.length * 0.15), Math.ceil(prices.length * 0.85)) : prices;
          var avgJpy = Math.round(trim.reduce(function(a, b) { return a + b; }, 0) / trim.length);
          var jpyTwd = parseFloat(ls.getItem('vp_jpy_twd') || '0.21'); if (!jpyTwd || jpyTwd <= 0) jpyTwd = 0.21;
          var result = {
            source: 'SNKRDUNK', count: trim.length, avgJpy: avgJpy,
            avgTwd: Math.round(avgJpy * jpyTwd), jpyTwd: jpyTwd,
            minJpy: trim[0], maxJpy: trim[trim.length - 1], url: url
          };
          snkrdunkCache[q.toLowerCase()] = { ts: Date.now(), data: result };
          return result;
        });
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
      if (/30週年|原盒|一盒|三盒|盒/.test(q) && !/皮卡丘|編號|一組|卡組/.test(q)) {
        matched = matched.filter(function(x) { return !/編號\s*1\s*[-~～]\s*30|皮卡丘編號|一組|單包|散包|1包|不含盒|拆盒|空盒/.test(x.nm || ''); });
      }
      matched.sort(function(a, b) { return (Number(b.id) || 0) - (Number(a.id) || 0); });

      var soldList = matched.filter(function(x) { return Boolean(cleanWho(x.who)); });
      var unsoldList = matched.filter(function(x) { return !cleanWho(x.who); });
      var displayList = includeUnsold ? matched : soldList;

      if (soldList.length === 0) {
        return { count: 0, unsoldCount: unsoldList.length, avg: 0, min: 0, max: 0, list: displayList };
      }
      soldList.forEach(function(x) {
        x.qty = parseQuantity(x.nm);
        x.unitP = Math.round(x.p / x.qty);
      });
      var sortedUnits = soldList.map(function(x) { return x.unitP; }).sort(function(a, b) { return a - b; });
      var medUnit = sortedUnits[Math.floor(sortedUnits.length / 2)] || 0;
      var robustList = soldList.length >= 8 ? soldList.filter(function(x) { return x.unitP >= medUnit / 5 && x.unitP <= medUnit * 5; }) : soldList;
      if (!robustList.length) robustList = soldList;
      var sum = 0, totalSum = 0, minP = Infinity, maxP = 0;
      robustList.forEach(function(x) {
        sum += x.unitP;
        totalSum += x.p;
        if (x.unitP < minP) minP = x.unitP;
        if (x.unitP > maxP) maxP = x.unitP;
      });
      soldList = robustList;
      return {
        count: soldList.length, unsoldCount: unsoldList.length,
        avg: Math.round(sum / soldList.length), totalAvg: Math.round(totalSum / soldList.length),
        median: (function() { var arr = soldList.map(function(x) { return x.unitP; }).sort(function(a, b) { return a - b; }); return arr.length ? arr[Math.floor(arr.length / 2)] : 0; })(),
        p25: (function() { var arr = soldList.map(function(x) { return x.unitP; }).sort(function(a, b) { return a - b; }); return arr.length ? arr[Math.floor(arr.length * 0.25)] : 0; })(),
        p75: (function() { var arr = soldList.map(function(x) { return x.unitP; }).sort(function(a, b) { return a - b; }); return arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.75))] : 0; })(),
        min: minP, max: maxP, list: displayList,
        queryQuantity: parseQuantity(rawQuery), verify: verifyPriceIdentity(rawQuery, '')
      };
    }

    // 原生 Android WebView 橋接器（倒數 90 秒內每秒即時更新通知列秒數）

    var lastNativeWatchSig = '';
    function syncNativeWatchlist() {
      if (!window.VP_NATIVE || (typeof window.VP_NATIVE.syncBackgroundMonitorJson !== 'function' && typeof window.VP_NATIVE.syncWatchlistJson !== 'function')) return;
      try {
        var activeItems = [];
        Object.keys(wl).forEach(function(k) {
          var it = wl[k];
          if (it && !it.snap && !it.isBgTest) {
            activeItems.push({ id: String(k), nm: String(it.nm || ''), m: Number(it.m) || 0, auto: it.auto !== false });
          }
        });
        var sig = JSON.stringify({ u: cfg.u || '', enabled: cfg.bgMonitor !== false, newListings: cfg.newListingNotify !== false, keywords: cfg.newListingKeywords || '', items: activeItems });
        if (sig === lastNativeWatchSig) return;
        lastNativeWatchSig = sig;
        if (typeof window.VP_NATIVE.syncBackgroundMonitorJson === 'function') {
          window.VP_NATIVE.syncBackgroundMonitorJson(sig);
        } else {
          window.VP_NATIVE.syncWatchlistJson(sig);
        }
      } catch (e) {}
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
      if (!window.VP_NATIVE || typeof window.VP_NATIVE.notifyEvent !== 'function') return;
      try { window.VP_NATIVE.notifyEvent(String(title || ''), String(msg || ''), Boolean(highPrio)); } catch (e) {}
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
      '.vp-root{position:fixed!important;top:0!important;left:0!important;right:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;pointer-events:none!important;display:block!important;visibility:visible!important;opacity:1!important;transform:none!important}' +
      '.vp-root,.vp-root *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent}' +
      '.vp-stage{display:none!important}' +
      '.vp-error-strip{position:fixed!important;top:42px;left:0;right:0;height:32px;z-index:2147483647!important;background:#7f1d1d;color:#fff;display:none;align-items:center;gap:6px;padding:0 8px 0 10px;font-size:11.5px;font-weight:800;pointer-events:auto!important}' +
      '.vp-error-text{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer}' +
      '.vp-root.has-error .vp-panel{top:74px!important}' +
      '.vp-bar{position:fixed!important;top:0;left:0;right:0;height:42px;z-index:2147483647!important;pointer-events:auto!important;visibility:visible!important;opacity:1!important;background:linear-gradient(90deg,#0f172a,#1e293b);color:#f8fafc;display:flex;align-items:center;justify-content:space-between;padding:0 10px;border-bottom:2px solid #f59e0b;box-shadow:0 3px 12px rgba(0,0,0,.65);font-size:12px;font-weight:700;user-select:none}' +
      '.vp-bar-left{display:flex;align-items:center;gap:6px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;cursor:pointer;flex:1}' +
      '.vp-panel{position:fixed!important;top:42px;left:0;right:0;bottom:auto;max-height:76vh;max-height:76dvh;z-index:2147483646!important;pointer-events:auto!important;background:#0b0f19;color:#f1f5f9;display:flex;flex-direction:column;border-bottom:2px solid #f59e0b;box-shadow:0 12px 30px rgba(0,0,0,.88)}' +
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
      '.vp-modal-bg{position:fixed!important;inset:0;z-index:2147483647!important;pointer-events:auto!important;background:rgba(0,0,0,.78);display:none;align-items:center;justify-content:center;padding:16px}' +
      '.vp-modal{width:100%;max-width:390px;max-height:88vh;overflow-y:auto;background:#1e293b;border:2px solid #f59e0b;border-radius:14px;padding:16px;color:#f8fafc;box-shadow:0 15px 35px rgba(0,0,0,.9)}' +
      '.vp-inp{width:100%;padding:10px 12px;font-size:16px;font-weight:800;border-radius:8px;border:1px solid #64748b;background:#0f172a;color:#fbbf24;outline:none}' +
      '.vp-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.vp-chip{padding:5px 9px;border-radius:6px;background:#334155;color:#e2e8f0;font-size:12px;font-weight:700;border:1px solid #475569;cursor:pointer;user-select:none}.vp-chip.sel{background:#f59e0b;color:#000;border-color:#f59e0b}' +
      '.vp-tag{display:inline-block;padding:1px 5px;border-radius:4px;font-size:10px;font-weight:800;margin-left:4px}' +
      '.vp-toast{position:fixed!important;bottom:74px;left:50%;transform:translateX(-50%);z-index:2147483647!important;background:#059669;color:#fff;padding:8px 16px;border-radius:99px;font-size:13px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.6);pointer-events:none;opacity:0;transition:opacity .25s;white-space:nowrap;max-width:92vw;overflow:hidden;text-overflow:ellipsis}' +
      '.vp-ifr{position:fixed!important;bottom:0;right:0;width:360px;height:640px;opacity:.001;pointer-events:none!important;z-index:-1;border:0}' +
      /* Step 4 Premium：頂級會員視覺、觸控、安全區與資訊層級 */
      '.vp-bar{height:calc(46px + env(safe-area-inset-top,0px))!important;padding:env(safe-area-inset-top,0px) 10px 0!important;background:linear-gradient(100deg,rgba(7,11,22,.97),rgba(24,32,54,.96) 55%,rgba(69,45,8,.96))!important;border-bottom:1px solid rgba(245,158,11,.75)!important;letter-spacing:.1px}' +
      '.vp-bar-left{font-size:12.5px;line-height:1.25;text-shadow:0 1px 8px rgba(0,0,0,.55)}' +
      '.vp-bar .vp-btn{min-height:34px;border-radius:999px;padding:7px 12px;box-shadow:0 4px 14px rgba(245,158,11,.28)}' +
      '.vp-error-strip{top:calc(46px + env(safe-area-inset-top,0px))!important}' +
      '.vp-panel{top:calc(46px + env(safe-area-inset-top,0px))!important;max-height:calc(100dvh - 118px - env(safe-area-inset-top,0px))!important;background:radial-gradient(120% 70% at 50% 0%,rgba(245,158,11,.13),transparent 52%),linear-gradient(180deg,#0d1426,#070b16)!important;border-bottom:1px solid rgba(245,158,11,.7)!important;border-radius:0 0 18px 18px;overflow:hidden;box-shadow:0 22px 55px rgba(0,0,0,.72)}' +
      '.vp-root.has-error .vp-panel{top:calc(78px + env(safe-area-inset-top,0px))!important}' +
      '.vp-tabs{gap:5px;padding:8px 8px 7px;background:rgba(13,20,38,.92);border-bottom:1px solid rgba(148,163,184,.16)}' +
      '.vp-tab{min-height:38px;display:flex;align-items:center;justify-content:center;border:1px solid transparent;border-radius:11px;font-size:11.5px;color:#9fb0c7;transition:all .16s ease}' +
      '.vp-tab.active{color:#111827;background:linear-gradient(135deg,#fde68a,#f59e0b);border-color:rgba(253,230,138,.8);box-shadow:0 6px 18px rgba(245,158,11,.30)}' +
      '.vp-body{padding:12px 11px calc(86px + env(safe-area-inset-bottom,0px));scrollbar-width:thin;scrollbar-color:#475569 transparent}' +
      '.vp-btn{min-height:36px;border-radius:10px;padding:8px 10px;font-size:12px;letter-spacing:.1px;transition:transform .12s ease,filter .12s ease,box-shadow .12s ease}' +
      '.vp-btn:active{transform:scale(.975);filter:brightness(1.08)}' +
      '.vp-btn-gold{background:linear-gradient(135deg,#fde68a,#f59e0b);color:#111827;box-shadow:0 6px 18px rgba(245,158,11,.24)}' +
      '.vp-btn-green{background:linear-gradient(135deg,#34d399,#059669);color:#fff}.vp-btn-blue{background:linear-gradient(135deg,#60a5fa,#2563eb);color:#fff}.vp-btn-purple{background:linear-gradient(135deg,#c084fc,#7c3aed);color:#fff}.vp-btn-red{background:linear-gradient(135deg,#fb7185,#dc2626);color:#fff}.vp-btn-slate{background:linear-gradient(180deg,#3b4a63,#273449);color:#f8fafc;border:1px solid rgba(148,163,184,.18)}' +
      '.vp-wcard,.vp-mcard{background:linear-gradient(160deg,rgba(35,48,76,.96),rgba(17,25,43,.98));border:1px solid rgba(148,163,184,.16);border-left:4px solid #f59e0b;border-radius:15px;padding:12px;margin-bottom:10px;box-shadow:0 10px 28px rgba(0,0,0,.34)}' +
      '.vp-wtitle{font-size:13.5px;line-height:1.38;letter-spacing:.1px}.vp-status{border-radius:999px;padding:3px 8px;line-height:1.35}' +
      '.vp-metrics{background:rgba(5,10,22,.72);border:1px solid rgba(148,163,184,.13);border-radius:12px;padding:9px}.vp-mval{font-size:14px}' +
      '.vp-statbar{background:rgba(5,10,22,.66);border-color:rgba(148,163,184,.16);border-radius:13px;padding:10px}' +
      '.vp-inp,.vp-dinp{min-height:42px;border-radius:11px;border-color:rgba(148,163,184,.38);background:rgba(5,10,22,.82);box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}' +
      '.vp-inp:focus,.vp-dinp:focus{border-color:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.18)}' +
      '.vp-chip{min-height:34px;display:inline-flex;align-items:center;border-radius:999px;padding:7px 11px}.vp-chip.sel{background:linear-gradient(135deg,#fde68a,#f59e0b);color:#111827}' +
      '.vp-modal-bg{padding:14px;background:rgba(2,6,16,.82);}' +
      '.vp-modal{border:1px solid rgba(245,158,11,.62);border-radius:20px;background:linear-gradient(165deg,#1c2945,#0d1528);box-shadow:0 26px 70px rgba(0,0,0,.72)}' +
      '.vp-toast{bottom:calc(84px + env(safe-area-inset-bottom,0px));padding:11px 17px;border:1px solid rgba(255,255,255,.18);box-shadow:0 14px 36px rgba(0,0,0,.48);}' +
      '.vp-premium-card{background:radial-gradient(110% 130% at 0% 0%,rgba(245,158,11,.28),transparent 48%),linear-gradient(145deg,#1c2945,#0a1122);border:1px solid rgba(245,158,11,.48);border-radius:17px;padding:14px;box-shadow:0 16px 38px rgba(0,0,0,.38)}' +
      '.vp-premium-title{font-size:16px;font-weight:900;color:#fff7d6;letter-spacing:.2px}.vp-premium-sub{font-size:11.5px;color:#b8c4d8;line-height:1.55;margin-top:3px}' +
      '.vp-premium-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px}.vp-premium-kpi{background:rgba(5,10,22,.58);border:1px solid rgba(148,163,184,.16);border-radius:12px;padding:9px 10px}' +
      '.vp-premium-kpi b{display:block;font-size:14px;color:#fde68a;margin-top:2px}.vp-premium-kpi span{font-size:10.5px;color:#94a3b8;font-weight:700}' +
      '#vp-fd-root{position:static!important;filter:none!important;transform:none!important}' +
      '#vp-fd-root>button{bottom:calc(84px + env(safe-area-inset-bottom,0px))!important;z-index:2147483640!important;min-height:42px!important;padding:10px 14px!important}' +
      '#vp-fd-root>div{bottom:calc(134px + env(safe-area-inset-bottom,0px))!important;z-index:2147483640!important}' +
      '@media (max-width:380px){.vp-tab{font-size:10.5px;padding-left:1px;padding-right:1px}.vp-bar-left{font-size:11.5px}.vp-body{padding-left:8px;padding-right:8px}}' +
      /* Step 4.2：Gemini 頂級會員細節 */
      '.vp-root,.vp-root *{font-variant-numeric:tabular-nums}' +
      '.vp-tabs{overflow:hidden;scrollbar-width:none;flex:0 0 auto!important;flex-shrink:0!important;position:relative;z-index:5}.vp-tabs::-webkit-scrollbar{display:none}.vp-body{min-height:0!important;flex:1 1 auto!important}.vp-panel{top:calc(54px + env(safe-area-inset-top,0px))!important}' +
      '.vp-bar{background:linear-gradient(100deg,rgba(7,11,22,.94),rgba(24,32,54,.92) 55%,rgba(69,45,8,.92))!important;}' +
      'body{padding-top:calc(46px + env(safe-area-inset-top,0px))!important}' +
      'header{margin-top:calc(46px + env(safe-area-inset-top,0px))!important;top:calc(46px + env(safe-area-inset-top,0px))!important}' +
      'html{scroll-padding-top:calc(52px + env(safe-area-inset-top,0px))!important}' +
      '.vp-panel{border-radius:18px!important;margin:6px!important;box-shadow:0 18px 48px rgba(0,0,0,.55)!important}' +
      '.vp-tabs{gap:6px!important;padding:8px!important}' +
      '.vp-tab{border-radius:999px!important;padding:8px 4px!important}' +
      '.vp-card{border-radius:14px!important}' +
      '.vp-panel{background:radial-gradient(120% 70% at 50% 0%,rgba(245,158,11,.12),transparent 52%),linear-gradient(180deg,rgba(13,20,38,.97),rgba(7,11,22,.98))!important}' +
      '.vp-body{overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch}' +
      '.vp-modal{max-height:82dvh}' +
      '.vp-vvvip{background:radial-gradient(120% 140% at 0% 0%,rgba(245,158,11,.42),transparent 50%),linear-gradient(145deg,#2a1d05,#0a1122 58%,#111827);border:1px solid rgba(253,224,71,.72);border-radius:20px;padding:16px;box-shadow:0 20px 48px rgba(0,0,0,.48)}' +
      '.vp-vvvip-title{font-size:19px;font-weight:950;color:#fef3c7;letter-spacing:.4px}.vp-vvvip-sub{font-size:11.5px;color:#d6c48a;line-height:1.55;margin-top:4px}' +
      '.vp-live-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#34d399;box-shadow:0 0 0 0 rgba(52,211,153,.55);margin-right:6px;animation:vpPulse 1.8s infinite}' +
      '@keyframes vpPulse{0%{box-shadow:0 0 0 0 rgba(52,211,153,.45)}70%{box-shadow:0 0 0 8px rgba(52,211,153,0)}100%{box-shadow:0 0 0 0 rgba(52,211,153,0)}}';
    if (!styleEl.parentNode) d.head.appendChild(styleEl);

    d.querySelectorAll('#vp-ui-wrap, .vp-root').forEach(function(oldUi) { oldUi.remove(); });

    var root = d.createElement('div');
    root.id = 'vp-ui-wrap';
    root.className = 'vp-root';

    var bar = d.createElement('div'); bar.className = 'vp-bar';
    var barLeft = d.createElement('div'); barLeft.className = 'vp-bar-left';
    var errorBadge = d.createElement('button');
    errorBadge.className = 'vp-btn vp-btn-red';
    errorBadge.style.display = 'none';
    errorBadge.textContent = '⚠ 0';
    var barToggleBtn = d.createElement('button'); barToggleBtn.className = 'vp-btn vp-btn-gold';
    bar.append(barLeft, errorBadge, barToggleBtn);

    var errorStrip = d.createElement('div'); errorStrip.className = 'vp-error-strip';
    var errorText = d.createElement('div'); errorText.className = 'vp-error-text';
    var clearErrorBtn = d.createElement('button');
    clearErrorBtn.className = 'vp-btn vp-btn-slate';
    clearErrorBtn.textContent = '清除';
    errorStrip.append(errorText, clearErrorBtn);

    var panel = d.createElement('div'); panel.className = 'vp-panel';
    var tabsBar = d.createElement('div'); tabsBar.className = 'vp-tabs';
    var bodyWrap = d.createElement('div'); bodyWrap.className = 'vp-body';
    panel.append(tabsBar, bodyWrap);

    var toast = d.createElement('div'); toast.className = 'vp-toast';
    var modalBg = d.createElement('div'); modalBg.className = 'vp-modal-bg';
    modalBg.onclick = function(e) { if (e.target === modalBg) modalBg.style.display = 'none'; };
    root.append(bar, errorStrip, panel, modalBg, toast);
    root.setAttribute('data-vp-version', VERSION);

    // Step 2 不再清空 body，也不建立全螢幕 stage iframe；原站直接在主文件運作。
    var legacyStage = d.getElementById('vp-stage-persist');
    if (legacyStage) legacyStage.remove();
    var stageIfr = null;
    state.root = root;
    state.styleEl = styleEl;
    d.documentElement.appendChild(root);

    var toastTimer = 0;
    function showToast(msg, bg) {
      toast.textContent = msg;
      toast.style.background = bg || '#059669';
      toast.style.opacity = '1';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(function() { toast.style.opacity = '0'; }, 2800);
    }

    function renderErrors() {
      var count = state.errors.length;
      if (root) {
        if (count) root.classList.add('has-error');
        else root.classList.remove('has-error');
      }
      if (errorBadge) {
        errorBadge.style.display = count ? 'inline-flex' : 'none';
        errorBadge.textContent = '⚠ ' + count;
      }
      if (errorStrip) errorStrip.style.display = count ? 'flex' : 'none';
      if (errorText && count) {
        var latest = state.errors[count - 1];
        errorText.textContent = '⚠ [' + latest.module + '] ' + latest.message +
          (latest.count > 1 ? ' ×' + latest.count : '') + '（點此查看）';
      }
    }
    state.ui.renderErrors = renderErrors;
    errorBadge.onclick = function() { setMini(false); switchTab('cfg'); };
    errorText.onclick = function() { setMini(false); switchTab('cfg'); };
    clearErrorBtn.onclick = function() {
      state.errors.length = 0;
      renderErrors();
      if (typeof state.refreshDiagnostics === 'function') state.refreshDiagnostics();
    };
    renderErrors();

    var isMini = ls.getItem('vp_panel_mini') !== '0', activeTab = ls.getItem('vp_active_tab') || 'watch';
    var regTabs = {};

    function registerTab(key, initLabel, order, buildFn, onShowFn) {
      if (regTabs[key]) {
        regTabs[key].onShow = onShowFn || regTabs[key].onShow;
        if (buildFn) vpRunModule('tab-build-' + key, function() { buildFn(regTabs[key].secEl); });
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
      if (buildFn) vpRunModule('tab-build-' + key, function() { buildFn(secEl); });
      if (activeTab === key) switchTab(key);
      return entry;
    }

    function switchTab(key) {
      if (!regTabs[key]) key = 'watch';
      activeTab = key;
      try { ls.setItem('vp_active_tab', key); } catch (e) {}
      Array.from(tabsBar.children).forEach(function(el) {
        var isTarget = el.dataset.tabKey === key;
        el.className = 'vp-tab' + (isTarget ? ' active' : '');
      });
      Array.from(bodyWrap.children).forEach(function(sec) {
        sec.style.display = (sec.dataset.secKey === key) ? 'block' : 'none';
      });
      if (regTabs[key] && regTabs[key].onShow && !isMini) {
        vpRunModule('tab-show-' + key, function() { regTabs[key].onShow(regTabs[key].secEl); });
      }
    }

    function setMini(val) {
      isMini = Boolean(val);
      try { ls.setItem('vp_panel_mini', isMini ? '1' : '0'); } catch (e) {}
      panel.style.display = isMini ? 'none' : 'flex';
      barToggleBtn.textContent = isMini ? '展開 ▾' : '收合 ▴';
      if (!isMini) switchTab(activeTab);
    }
    function vpHaptic() {
      try { if (navigator.vibrate) navigator.vibrate(10); } catch (e) {}
    }
    root.addEventListener('click', function(e) {
      if (e.target && e.target.closest && e.target.closest('.vp-tab,.vp-btn')) vpHaptic();
    }, true);
    barToggleBtn.onclick = function() { setMini(!isMini); };
    setMini(isMini);
    barLeft.onclick = function() { setMini(!isMini); };
    if (window.visualViewport) {
      var syncViewportHeight = function() {
        var h = window.visualViewport.height || window.innerHeight;
        // 只在軟鍵盤明顯開啟時縮小，避免捲動期間反覆改高度造成殘影。
        if (window.innerHeight - h > 120) {
          panel.style.maxHeight = Math.max(320, h - 118) + 'px';
        } else {
          panel.style.maxHeight = '';
        }
      };
      window.visualViewport.addEventListener('resize', syncViewportHeight);
      syncViewportHeight();
    }
    d.addEventListener('visibilitychange', function() {
      if (d.visibilityState === 'visible' && activeTab === 'cfg' && regTabs.cfg) {
        renderCfgTab(regTabs.cfg.secEl);
      }
    });

    function ensureMounted(reason, forcePaint) {
      if (!root || !styleEl) return false;
      var changed = false;
      // SPA 路由或重複注入偶爾留下舊頂列；只保留目前 root，避免雙層 PRO bar。
      d.querySelectorAll('#vp-ui-wrap, .vp-root').forEach(function(node) {
        if (node !== root) {
          node.remove();
          changed = true;
        }
      });
      d.querySelectorAll('.vp-bar').forEach(function(node) {
        if (!root.contains(node)) {
          node.remove();
          changed = true;
        }
      });
      if (!styleEl.isConnected) {
        (d.head || d.documentElement).appendChild(styleEl);
        changed = true;
      }
      if (!root.isConnected) {
        d.documentElement.appendChild(root);
        if (reason !== 'initial') state.remountCount += 1;
        changed = true;
      }
      // 登入跳轉時 React/WebView 可能留下節點但合成層未重繪；強制恢復關鍵樣式。
      root.style.setProperty('display', 'block', 'important');
      root.style.setProperty('visibility', 'visible', 'important');
      root.style.setProperty('opacity', '1', 'important');
      root.style.setProperty('z-index', '2147483647', 'important');
      if (bar) {
        bar.style.setProperty('display', 'flex', 'important');
        bar.style.setProperty('visibility', 'visible', 'important');
        bar.style.setProperty('opacity', '1', 'important');
      }
      if (panel && !isMini) {
        panel.style.setProperty('display', 'flex', 'important');
        panel.style.setProperty('visibility', 'visible', 'important');
        panel.style.setProperty('opacity', '1', 'important');
      }
      if (changed || forcePaint) {
        // 不使用 translateZ/backdrop-filter，避免 Android WebView 捲動殘影與雙重繪製。
        root.style.transform = 'none';
        void root.offsetHeight;
      }
      var fdRoot = d.getElementById('vp-fd-root');
      if (fdRoot && fdRoot.parentNode !== d.documentElement) {
        d.documentElement.appendChild(fdRoot);
        changed = true;
      }
      bindWatchdogTargets();
      return root.isConnected && styleEl.isConnected;
    }
    state.ensureMounted = ensureMounted;

    function scheduleEnsureMounted(delays, reason) {
      (delays || [0]).forEach(function(delay) {
        var timer = setTimeout(function() {
          vpRunModule('watchdog', function() { ensureMounted(reason || 'scheduled', true); });
        }, delay);
        state.ensureTimers.push(timer);
      });
    }

    function handleRouteChange(source) {
      var href = location.href;
      var changed = href !== state.lastRoute;
      var pathnameChanged = false;
      try { pathnameChanged = new URL(href).pathname !== new URL(state.lastRoute || href).pathname; } catch (e) {}
      if (changed) {
        state.lastRoute = href;
        state.routeChangeCount += 1;
        if (pathnameChanged && !isMini) setMini(true);
      }
      scheduleEnsureMounted([0, 50, 150, 400, 1000], source || 'route');
      [80, 350, 900].forEach(function(delay) {
        var timer = setTimeout(function() {
          vpRunModule('route-ui', function() {
            ensureMounted(source || 'route', true);
            dismissModalsLight(d, true, Date.now());
            injectDetailBanner(d);
          });
        }, delay);
        state.routeTimers.push(timer);
      });
      if (changed) emit('routeChange', { href: href, source: source || 'route' });
    }

    function bindWatchdogTargets() {
      if (!state.observer) return;
      if (state.observedBody === d.body && state.observedHead === d.head) return;
      state.observer.disconnect();
      // 只看 html/head/body 直接子節點，避免 React 高頻更新時 subtree observer 洗版耗電。
      try { state.observer.observe(d.documentElement, { childList: true, subtree: false }); } catch (e) {}
      if (d.head) {
        try { state.observer.observe(d.head, { childList: true, subtree: false }); } catch (e2) {}
      }
      if (d.body) {
        try { state.observer.observe(d.body, { childList: true, subtree: false }); } catch (e3) {}
      }
      state.observedBody = d.body;
      state.observedHead = d.head;
    }

    function installWatchdog() {
      if (typeof MutationObserver === 'function') {
        state.observer = new MutationObserver(function(mutations) {
          var needsMount = !root.isConnected || !styleEl.isConnected ||
            state.observedBody !== d.body || state.observedHead !== d.head;
          if (!needsMount) {
            for (var i = 0; i < mutations.length && !needsMount; i++) {
              var removed = mutations[i].removedNodes || [];
              for (var j = 0; j < removed.length; j++) {
                if (removed[j] === root || removed[j] === styleEl) {
                  needsMount = true;
                  break;
                }
              }
            }
          }
          if (needsMount) scheduleEnsureMounted([0, 50, 200], 'mutation');
        });
        bindWatchdogTargets();
      }

      window.addEventListener('vp-history-change', function(event) {
        handleRouteChange((event && event.detail && event.detail.source) || 'history');
      });
      if (!window.__vpHistoryPatched) {
        window.__vpHistoryPatched = true;
        var originalPushState = history.pushState;
        var originalReplaceState = history.replaceState;
        history.pushState = function() {
          var result = originalPushState.apply(this, arguments);
          setTimeout(function() {
            window.dispatchEvent(new CustomEvent('vp-history-change', { detail: { source: 'pushState' } }));
          }, 0);
          return result;
        };
        history.pushState.__vpPatched = true;
        history.replaceState = function() {
          var result = originalReplaceState.apply(this, arguments);
          setTimeout(function() {
            window.dispatchEvent(new CustomEvent('vp-history-change', { detail: { source: 'replaceState' } }));
          }, 0);
          return result;
        };
        history.replaceState.__vpPatched = true;
      }
      window.addEventListener('popstate', function() { handleRouteChange('popstate'); });
      window.addEventListener('hashchange', function() { handleRouteChange('hashchange'); });
      window.addEventListener('pageshow', function() { handleRouteChange('pageshow'); });
      window.addEventListener('focus', function() { scheduleEnsureMounted([0, 100], 'focus'); });
      window.addEventListener('online', function() { scheduleEnsureMounted([0, 100], 'online'); });
      d.addEventListener('visibilitychange', function() {
        if (d.visibilityState === 'visible') handleRouteChange('visibilitychange');
      });
      if (state.healthTimer) clearInterval(state.healthTimer);
      state.healthTimer = setInterval(function() {
        if (!root.isConnected || !styleEl.isConnected || location.href !== state.lastRoute) {
          handleRouteChange('health');
        } else {
          ensureMounted('health', false);
        }
      }, 250);
      ensureMounted('initial', true);
    }
    vpRunModule('watchdog-init', installWatchdog);

    function stageNavigate(path) {
      setMini(true);
      if (!path) return;
      var target = new URL(path, location.href);
      if (target.href !== location.href) location.href = target.href;
      else handleRouteChange('stageNavigate');
    }

    // 啟動 90 秒背景常駐與鎖屏震動測試卡（零網路請求、不污染資料庫，半夜 0 標也能實測）

    function triggerImmediateVibrateTest() {
      var title = '🔔 通知與震動測試（立即）';
      var msg = '如果你感受到震動並看到這則通知，代表高優先級震動通道運作正常！';
      showToast('🔔 已送出即時震動通知測試', '#16a34a');
      if (window.VP_NATIVE && typeof window.VP_NATIVE.notifyEvent === 'function') {
        try { window.VP_NATIVE.notifyEvent(title, msg, true); } catch (e) {}
      } else if ('vibrate' in navigator) {
        try { navigator.vibrate([320, 120, 360, 120, 450]); } catch (e) {}
      }
    }

    function triggerDelayedBgVibrateTest() {
      showToast('⏱️ 10 秒後台震動測試已排程！現在可切出畫面或滑掉後台測試', '#ea580c');
      if (window.VP_NATIVE && typeof window.VP_NATIVE.scheduleTestAlert === 'function') {
        try {
          window.VP_NATIVE.scheduleTestAlert(
            10,
            '⚡ 10秒後台震動測試抵達！',
            '即使離開戰情室或滑掉後台，系統仍能成功推播並觸發震動。'
          );
          return;
        } catch (e) {}
      }
      setTimeout(function() {
        notifyNative('⚡ 10秒震動測試抵達！', '前景/WebView 計時器測試完成', true);
      }, 10000);
    }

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
      switchTab(activeTab);
    setTimeout(function() {
      // 分享不是每日任務：只有得標產生配額時才分享，每筆得標只處理一次。
      if (cfg.autoShareWin) autoShareWin(false);
    }, 3500);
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
        ver: 6.3,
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
        var text = String(rawTxt || '').trim();
        if (!text) {
          showToast('⚠️ 請先選擇 .json 備份檔，或貼上備份文字', '#d97706');
          return;
        }
        try {
          var parsed = JSON.parse(text);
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

    function trpcCall(proc, input, isMutation) {
      var payload = {};
      payload['0'] = input === undefined
        ? { json: null, meta: { values: ['undefined'] } }
        : { json: input };
      var url = '/api/trpc/' + proc + '?batch=1';
      var opts = { credentials: 'include', cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } };
      if (isMutation) {
        opts.method = 'POST';
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(payload);
      } else {
        url += '&input=' + encodeURIComponent(JSON.stringify(payload));
      }
      return fetch(url, opts).then(function(r) { return r.json(); }).then(function(j) {
        var entry = Array.isArray(j) ? j[0] : j;
        if (entry && entry.error) throw new Error((entry.error.json && entry.error.json.message) || entry.error.message || '操作失敗');
        var data = entry && entry.result ? entry.result.data : entry;
        return data && data.json !== undefined ? data.json : data;
      });
    }

    function directDailyCheckin() {
      var today = new Date().toISOString().slice(0, 10);
      // 不用全域日期鎖，換帳號仍可簽到；是否重複由平台伺服器判定。
      var attempt = function(n) {
        return trpcCall('gacha.checkin', undefined, true).catch(function(e) {
          if (n < 2) return new Promise(function(res) { setTimeout(res, 1000); }).then(function() { return attempt(n + 1); });
          throw e;
        });
      };
      return attempt(0).then(function(res) {
        try { ls.setItem('vp_checkin_done_date', today + ':' + (cfg.u || 'current')); } catch (e) {}
        var msg = (res && res.message) || '簽到成功！已獲得免費抽獎機會';
        showToast('📅 ' + msg, res && res.success === false ? '#d97706' : '#059669');
        return res;
      }).catch(function(e) {
        showToast('📅 簽到失敗：' + (e.message || e), '#dc2626');
        throw e;
      });
    }

    var autoCheckinAttempted = false;
    setInterval(function() {
      try {
        var txt = (d.body && d.body.innerText) || '';
        if (/已簽到/.test(txt)) { autoCheckinAttempted = false; return; }
        if (!autoCheckinAttempted && /每日簽到/.test(txt) && /簽到獲得|立即簽到|免費抽獎機會/.test(txt)) {
          autoCheckinAttempted = true;
          directDailyCheckin().catch(function() { autoCheckinAttempted = false; });
        }
      } catch (e) {}
    }, 5000);

    var autoShareBusy = false;
    function autoShareWin(manual) {
      if (autoShareBusy) return Promise.resolve(null);
      autoShareBusy = true;
      return Promise.all([
        trpcCall('shares.getQuota', undefined, false),
        trpcCall('shares.getWonAuctions', undefined, false)
      ]).then(function(arr) {
        var quota = arr[0] || {}, won = Array.isArray(arr[1]) ? arr[1] : [];
        if (!quota.remainingQuota || quota.remainingQuota <= 0) {
          if (manual) showToast('📝 目前沒有可用的分享配額', '#d97706');
          return null;
        }
        var used = {};
        try { used = JSON.parse(ls.getItem('vp_shared_auction_ids') || '{}'); } catch (e) {}
        var target = won.filter(function(x) { return x && x.id && x.imageUrl && !used[x.id]; })[0] || won.filter(function(x) { return x && x.id && x.imageUrl; })[0];
        if (!target) {
          if (manual) showToast('📝 找不到可分享的得標商品', '#d97706');
          return null;
        }
        var phrases = ['讚！超愛平台，獲獎超開心！', '愛評台！這次得標很滿意！', '讚讚讚，平台體驗超棒！', '超愛平台，卡牌收到很喜歡！', '愛評台，競標過程很順利！'];
        var content = phrases[Math.floor(Math.random() * phrases.length)];
        return trpcCall('shares.create', { content: content, auctionItemId: target.id }, true).then(function(res) {
          used[target.id] = Date.now();
          try { ls.setItem('vp_shared_auction_ids', JSON.stringify(used)); } catch (e) {}
          showToast('📝 自動分享完成，獲得 ' + ((res && res.spinChancesAdded) || 2) + ' 次轉盤機會', '#059669');
          return res;
        });
      }).catch(function(e) {
        if (manual) showToast('📝 自動分享失敗：' + (e.message || e), '#dc2626');
        return null;
      }).then(function(res) {
        autoShareBusy = false;
        return res;
      });
    }

    // 每日簽到略過蝦皮跳轉：攔截簽到按鈕觸發的外部開啟，簽到 API 仍正常執行。
    if (!window.__vpCheckinShopeeBlock) {
      window.__vpCheckinShopeeBlock = true;
      var nativeOpen = window.open;
      var blockShopeeUntil = 0;
      d.addEventListener('click', function(e) {
        var btn = e.target && e.target.closest ? e.target.closest('button,a') : null;
        if (!btn || btn.closest('.vp-root')) return;
        var txt = (btn.textContent || '').trim();
        if (cfg.skipShopeeCheckin && /每日簽到|^簽到$/.test(txt) && txt.indexOf('已簽到') === -1) {
          blockShopeeUntil = Date.now() + 4000;
        }
      }, true);
      window.open = function(url) {
        if (Date.now() < blockShopeeUntil && /shopee|s\.shopee/i.test(String(url || ''))) {
          showToast('📅 已略過蝦皮跳轉，直接領取每日獎勵', '#059669');
          return null;
        }
        return nativeOpen.apply(window, arguments);
      };
    }

    var dailyRoutineBusy = 0;
    function runDailyRoutine() {
      if (dailyRoutineBusy && Date.now() - dailyRoutineBusy < 45000) return Promise.resolve(null);
      dailyRoutineBusy = Date.now();
      showToast('👑 VVVIP 每日管家執行中…', '#b45309');
      return directDailyCheckin()
        .catch(function() { return null; })
        .then(function() { return autoShareWin(true); })
        .then(function() {
          dailyRoutineBusy = 0;
          showToast('👑 每日管家完成：簽到已處理，分享依得標配額檢查', '#059669');
        });
    }

    function renderCfgTab(sec) {
      sec.innerHTML = '';
      var wrap = d.createElement('div');
      wrap.style.cssText = 'background:transparent;padding:0;display:flex;flex-direction:column;gap:10px;';

      var vvvipCard = d.createElement('div');
      vvvipCard.className = 'vp-vvvip';
      var topRival = Object.keys(intelDB.bidders || {}).map(function(k) { return intelDB.bidders[k]; })
        .filter(function(b) { return b && (b.snipes || 0) > 0; })
        .sort(function(a, b) { return (b.snipes || 0) - (a.snipes || 0); })[0];
      var healthScore = Math.max(0, 1000 - state.errors.length * 120);
      vvvipCard.innerHTML =
        '<div class="vp-vvvip-title">👑 VVVIP 指揮中心</div>' +
        '<div class="vp-vvvip-sub">競標、情報、反尾刀、每日獎勵與背景守護一站整合。所有操作維持正常帳號權限與平台配額，不使用刪文重發、管理員繞過或異常刷獎。</div>' +
        '<div class="vp-premium-grid">' +
          '<div class="vp-premium-kpi"><span>VVVIP 評分</span><b>' + healthScore + ' / 1000</b></div>' +
          '<div class="vp-premium-kpi"><span>尾刀校準</span><b>結標前 0.20 秒</b></div>' +
          '<div class="vp-premium-kpi"><span>背景守護</span><b>新品＋競標通知</b></div>' +
          '<div class="vp-premium-kpi"><span>跨平台</span><b>Android＋Windows</b></div>' +
          '<div class="vp-premium-kpi"><span>自動簽到</span><b>未簽到自動領取</b></div>' +
          '<div class="vp-premium-kpi"><span>行情校驗</span><b>平台＋鞋店分開</b></div>' +
          '<div class="vp-premium-kpi"><span>反尾刀雷達</span><b>對手風險分析</b></div>' +
          '<div class="vp-premium-kpi"><span>防封號守護</span><b>限流＋熔斷冷卻</b></div>' +
          '<div class="vp-premium-kpi"><span>資料安全</span><b>備份＋跨平台隔離</b></div>' +
          '<div class="vp-premium-kpi"><span>最高風險對手</span><b>' + (topRival ? topRival.name : '尚無資料') + '</b></div>' +
          '<div class="vp-premium-kpi"><span>反尾刀</span><b>' + (cfg.antiSniper ? '● 守護中' : '○ 已關閉') + '</b></div>' +
           '<div class="vp-premium-kpi"><span>每日管家</span><b>簽到＋得標分享</b></div>' +
        '</div>';
      var bDailyRoutine = d.createElement('button');
      bDailyRoutine.className = 'vp-btn vp-btn-gold';
      bDailyRoutine.style.cssText = 'padding:13px;font-size:13px;width:100%;margin-top:10px;';
      bDailyRoutine.textContent = '👑 一鍵每日管家：簽到＋檢查得標分享';
      bDailyRoutine.onclick = function() { runDailyRoutine(); };
      vvvipCard.appendChild(bDailyRoutine);

      var premiumCard = d.createElement('div');
      premiumCard.className = 'vp-premium-card';
      var watchCount = Object.keys(wl).filter(function(k) { return wl[k] && !wl[k].snap && !wl[k].isBgTest; }).length;
      var intelCount = intelDB && intelDB.items ? Object.keys(intelDB.items).filter(function(k) { return intelDB.items[k] && intelDB.items[k].ended && cleanWho(intelDB.items[k].who); }).length : 0;
      var notificationOk = true;
      try {
        if (window.VP_NATIVE && typeof window.VP_NATIVE.hasNotificationPermission === 'function') {
          notificationOk = Boolean(window.VP_NATIVE.hasNotificationPermission());
        }
      } catch (e) {}
      var monitorStatus = { running: cfg.bgMonitor, lastCheckMs: 0, activeCount: 0, error: '' };
      try {
        if (window.VP_NATIVE && typeof window.VP_NATIVE.getBackgroundMonitorStatusJson === 'function') {
          monitorStatus = JSON.parse(window.VP_NATIVE.getBackgroundMonitorStatusJson() || '{}');
        }
      } catch (e) {}
      var syncAgeSec = monitorStatus.lastCheckMs ? Math.max(0, Math.round((Date.now() - monitorStatus.lastCheckMs) / 1000)) : null;
      var syncText = syncAgeSec === null ? '等待首次同步' : (syncAgeSec <= 3 ? '剛剛同步' : syncAgeSec + ' 秒前同步');
      var batteryState = '待確認';
      try {
        if (window.VP_NATIVE && typeof window.VP_NATIVE.isIgnoringBatteryOptimizations === 'function') {
          batteryState = window.VP_NATIVE.isIgnoringBatteryOptimizations() ? '不受限制' : '需允許';
        }
      } catch (e) {}
      premiumCard.innerHTML =
        '<div class="vp-premium-title">👑 PRO Premium 戰情室</div>' +
        '<div class="vp-premium-sub"><span class="vp-live-dot"></span>' +
          (monitorStatus.running ? '背景服務運行中' : '背景服務待啟動') + ' · ' + syncText +
          (monitorStatus.error ? ' · 連線重試中' : '') +
        '</div>' +
        '<div class="vp-premium-sub">背景新品監控、競標常駐通知、情報庫與壓秒引擎集中管理。關閉 App 後仍由原生服務守護。</div>' +
        '<div class="vp-premium-grid">' +
          '<div class="vp-premium-kpi"><span>背景監控</span><b>' + (cfg.bgMonitor ? '● 守護中' : '○ 已關閉') + '</b></div>' +
          '<div class="vp-premium-kpi"><span>新品通知</span><b>' + (cfg.newListingNotify ? '每 15 秒檢查' : '已關閉') + '</b></div>' +
          '<div class="vp-premium-kpi"><span>關注競標</span><b>' + watchCount + ' 張</b></div>' +
          '<div class="vp-premium-kpi"><span>情報實價庫</span><b>' + intelCount + ' 筆</b></div>' +
          '<div class="vp-premium-kpi"><span>通知權限</span><b>' + (notificationOk ? '● 已允許' : '⚠ 需允許') + '</b></div>' +
          '<div class="vp-premium-kpi"><span>電池背景權限</span><b>' + batteryState + '</b></div>' +
          '<div class="vp-premium-kpi"><span>系統健康</span><b>' + (state.errors.length ? ('⚠ ' + state.errors.length + ' 個錯誤') : '● 正常') + '</b></div>' +
        '</div>' +
        (!notificationOk
          ? '<div style="margin-top:10px;font-size:11.5px;color:#fda4af;font-weight:800;">⚠ 點此卡片前往允許通知權限，否則鎖屏提醒不會顯示</div>'
          : (batteryState === '需允許'
            ? '<div style="margin-top:10px;font-size:11.5px;color:#fde68a;font-weight:800;">⚠ 點此卡片前往允許背景電池權限，確保鎖屏通知不被系統延遲</div>'
            : '<div style="margin-top:10px;font-size:11.5px;color:#86efac;font-weight:800;">● 背景守護條件完整，鎖屏與關閉 App 後仍持續監控</div>'));
      premiumCard.style.cursor = (!notificationOk || batteryState === '需允許') ? 'pointer' : 'default';
      premiumCard.onclick = function() {
        if (!notificationOk && window.VP_NATIVE && typeof window.VP_NATIVE.openNotificationSettings === 'function') {
          window.VP_NATIVE.openNotificationSettings();
        } else if (batteryState === '需允許' && window.VP_NATIVE && typeof window.VP_NATIVE.openBatteryOptimizationSettings === 'function') {
          window.VP_NATIVE.openBatteryOptimizationSettings();
        }
      };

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

      var bTestVibeNow = d.createElement('button');
      bTestVibeNow.className = 'vp-btn vp-btn-blue';
      bTestVibeNow.style.cssText = 'padding:11px;font-size:12.5px;';
      bTestVibeNow.textContent = '🔔 測試通知與震動（立即震動）';
      bTestVibeNow.onclick = triggerImmediateVibrateTest;

      var bTestVibeBg = d.createElement('button');
      bTestVibeBg.className = 'vp-btn vp-btn-gold';
      bTestVibeBg.style.cssText = 'padding:11px;font-size:12.5px;';
      bTestVibeBg.textContent = '⏱️ 測試 10 秒後台／離線通知震動';
      bTestVibeBg.onclick = triggerDelayedBgVibrateTest;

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
      guardSub.textContent = '尾刀固定結標前 0.20 秒（td=800）；同秒第 2/3 張錯位至 0.14/0.10 秒；已領先或超預算卡片不佔額度，優先保送「⭐優先」卡：';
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

      var bBgMonitor = d.createElement('button');
      bBgMonitor.className = 'vp-btn ' + (cfg.bgMonitor ? 'vp-btn-green' : 'vp-btn-slate'); bBgMonitor.style.padding = '10px';
      bBgMonitor.textContent = cfg.bgMonitor
        ? '🔔 背景常駐監控（關閉 App 仍顯示通知）：開啟中'
        : '🔕 背景常駐監控：已關閉';
      bBgMonitor.onclick = function() {
        cfg.bgMonitor = !cfg.bgMonitor;
        saveCfg();
        lastNativeWatchSig = '';
        syncNativeWatchlist();
        renderCfgTab(sec);
        showToast(cfg.bgMonitor ? '🔔 已開啟背景常駐監控' : '🔕 已關閉背景常駐監控', '#2563eb');
      };

      var bNewListing = d.createElement('button');
      bNewListing.className = 'vp-btn ' + (cfg.newListingNotify ? 'vp-btn-green' : 'vp-btn-slate'); bNewListing.style.padding = '10px';
      bNewListing.textContent = cfg.newListingNotify
        ? '🆕 新商品上架即時通知（每 15 秒檢查）：開啟中'
        : '🆕 新商品上架即時通知：已關閉';
      bNewListing.onclick = function() {
        cfg.newListingNotify = !cfg.newListingNotify;
        if (cfg.newListingNotify) cfg.bgMonitor = true;
        saveCfg();
        lastNativeWatchSig = '';
        syncNativeWatchlist();
        renderCfgTab(sec);
      };

      var keywordBox = d.createElement('div');
      keywordBox.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:8px;padding:10px;';
      var keywordLabel = d.createElement('div');
      keywordLabel.style.cssText = 'font-size:12px;color:#cbd5e1;margin-bottom:6px;font-weight:700;';
      keywordLabel.textContent = '新品通知關鍵字（空白＝全部通知，可用逗號分隔）：';
      var keywordInput = d.createElement('input');
      keywordInput.className = 'vp-inp';
      keywordInput.style.fontSize = '14px';
      keywordInput.placeholder = '例如：噴火龍, 皮卡丘, PSA 10';
      keywordInput.value = cfg.newListingKeywords || '';
      var keywordSave = d.createElement('button');
      keywordSave.className = 'vp-btn vp-btn-blue';
      keywordSave.style.cssText = 'width:100%;padding:9px;margin-top:7px;';
      keywordSave.textContent = '💾 儲存新品關鍵字';
      keywordSave.onclick = function() {
        cfg.newListingKeywords = (keywordInput.value || '').trim();
        saveCfg();
        lastNativeWatchSig = '';
        syncNativeWatchlist();
        showToast('✅ 新品通知關鍵字已儲存');
      };
      keywordBox.append(keywordLabel, keywordInput, keywordSave);

      var bBattery = d.createElement('button');
      bBattery.className = 'vp-btn vp-btn-gold'; bBattery.style.padding = '10px';
      var batteryOk = false;
      try {
        batteryOk = Boolean(window.VP_NATIVE && typeof window.VP_NATIVE.isIgnoringBatteryOptimizations === 'function' && window.VP_NATIVE.isIgnoringBatteryOptimizations());
      } catch (e) {}
      bBattery.textContent = batteryOk
        ? '🔋 背景電池最佳化：已允許不受限制'
        : '🔋 允許背景監控不受電池最佳化限制';
      bBattery.onclick = function() {
        if (window.VP_NATIVE && typeof window.VP_NATIVE.openBatteryOptimizationSettings === 'function') {
          window.VP_NATIVE.openBatteryOptimizationSettings();
        } else {
          showToast('此 APK 尚未包含 Step 3 原生背景監控', '#d97706');
        }
      };

      var antiCard = d.createElement('div');
      antiCard.className = 'vp-premium-card';
      var topRivals = Object.keys(intelDB.bidders || {}).map(function(k) { return intelDB.bidders[k]; })
        .filter(function(b) { return b && (b.snipes || 0) > 0; })
        .sort(function(a, b) { return (b.snipes || 0) - (a.snipes || 0); })
        .slice(0, 5);
      antiCard.innerHTML =
        '<div class="vp-premium-title">🛡️ 反尾刀雷達</div>' +
        '<div class="vp-premium-sub">依對手壓秒次數、得標與出價紀錄計算風險；高風險時自動隨機調整尾刀時間與加價幅度，仍嚴格不超過你的頂標。</div>' +
        (topRivals.length
          ? '<div style="margin-top:10px;display:flex;flex-direction:column;gap:6px;">' + topRivals.map(function(b) {
              var r = rivalRisk(b.name);
              return '<div style="display:flex;justify-content:space-between;gap:8px;background:rgba(5,10,22,.58);border:1px solid rgba(148,163,184,.16);border-radius:10px;padding:8px 10px;font-size:11.5px;">' +
                '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + b.name + '</span>' +
                '<b style="color:' + (r.score >= 72 ? '#fb7185' : (r.score >= 44 ? '#fbbf24' : '#86efac')) + ';">風險' + r.level + ' ' + r.score + ' · 壓秒' + (b.snipes || 0) + '次</b></div>';
            }).join('') + '</div>'
          : '<div class="vp-premium-sub" style="margin-top:10px;">目前尚無足夠壓秒對手資料，系統會在競標過程中自動學習。</div>');
      var bAntiSniper = d.createElement('button');
      bAntiSniper.className = 'vp-btn ' + (cfg.antiSniper ? 'vp-btn-green' : 'vp-btn-slate');
      bAntiSniper.style.padding = '11px';
      bAntiSniper.textContent = cfg.antiSniper ? '🛡️ 反尾刀自適應出價：開啟中' : '🛡️ 反尾刀自適應出價：已關閉';
      bAntiSniper.onclick = function() {
        cfg.antiSniper = !cfg.antiSniper;
        saveCfg();
        renderCfgTab(sec);
        showToast(cfg.antiSniper ? '🛡️ 已開啟反尾刀雷達' : '🛡️ 已關閉反尾刀雷達', '#2563eb');
      };

      var bDailyCheckin = d.createElement('button');
      bDailyCheckin.className = 'vp-btn vp-btn-gold';
      bDailyCheckin.style.padding = '11px';
      bDailyCheckin.textContent = '📅 直接領取每日簽到獎勵（略過蝦皮）';
      bDailyCheckin.onclick = function() { directDailyCheckin(); };
      var bAutoShare = d.createElement('button');
      bAutoShare.className = 'vp-btn vp-btn-purple';
      bAutoShare.style.padding = '11px';
      bAutoShare.textContent = '📝 自動分享獲獎心得（領 2 次轉盤）';
      bAutoShare.onclick = function() { autoShareWin(true); };

      var bSkipShopeeToggle = d.createElement('button');
      bSkipShopeeToggle.className = 'vp-btn ' + (cfg.skipShopeeCheckin ? 'vp-btn-green' : 'vp-btn-slate');
      bSkipShopeeToggle.style.padding = '11px';
      bSkipShopeeToggle.textContent = cfg.skipShopeeCheckin ? '🛍️ 簽到略過蝦皮跳轉：開啟中' : '🛍️ 簽到略過蝦皮跳轉：已關閉';
      bSkipShopeeToggle.onclick = function() { cfg.skipShopeeCheckin = !cfg.skipShopeeCheckin; saveCfg(); renderCfgTab(sec); };
      var bAutoShareToggle = d.createElement('button');
      bAutoShareToggle.className = 'vp-btn ' + (cfg.autoShareWin ? 'vp-btn-green' : 'vp-btn-slate');
      bAutoShareToggle.style.padding = '11px';
      bAutoShareToggle.textContent = cfg.autoShareWin ? '📝 得標後自動分享心得：開啟中' : '📝 得標後自動分享心得：已關閉';
      bAutoShareToggle.onclick = function() { cfg.autoShareWin = !cfg.autoShareWin; saveCfg(); renderCfgTab(sec); };

      var bPremiumTestNotify = d.createElement('button');
      bPremiumTestNotify.className = 'vp-btn vp-btn-gold';
      bPremiumTestNotify.style.padding = '11px';
      bPremiumTestNotify.textContent = '🔔 發送測試通知（立即驗證鎖屏提醒）';
      bPremiumTestNotify.onclick = function() {
        notifyNative('🔔 PRO Premium 測試通知', '背景通知通道正常，鎖屏提醒已啟用。', true);
        showToast('🔔 已發送測試通知');
      };
      wrap.append(vvvipCard, premiumCard, antiCard, bAntiSniper, bDailyCheckin, bAutoShare, bSkipShopeeToggle, bAutoShareToggle, bBgMonitor, bNewListing, bPremiumTestNotify, keywordBox, bBattery, bBackup, basicDiv, bSave, guardBox, bHuman, bQuiet, bSkipSign, bSkipWon, bReloadAll, bTestBg);
      wrap.appendChild(bTestVibeNow);
      wrap.appendChild(bTestVibeBg);

      var diagBox = d.createElement('div');
      diagBox.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:8px;padding:10px;font-size:11.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;color:#cbd5e1;';
      function refreshDiagnostics() {
        var moduleLines = Object.keys(state.modules).map(function(name) {
          var item = state.modules[name];
          return name + '：' + item.status + ' @ ' + item.at + (item.message ? ' - ' + item.message : '');
        }).join('\n');
        var errorLines = state.errors.length
          ? state.errors.slice().reverse().map(function(item) {
              return item.time + ' [' + item.module + '] ' + item.message + (item.count > 1 ? ' ×' + item.count : '');
            }).join('\n')
          : '目前沒有錯誤。';
        diagBox.textContent =
          'PRO Premium 啟動自檢\n' +
          '版本：' + VERSION + '（' + BUILD + '）\n' +
          '注入次數：' + state.injectionCount + '｜自動重新掛載：' + state.remountCount + '｜路由變化：' + state.routeChangeCount + '\n' +
          '根節點：' + (root && root.isConnected ? '已連接' : '未連接') + '｜樣式：' + (styleEl && styleEl.isConnected ? '已連接' : '未連接') + '\n' +
          'VP_NATIVE：' + (window.VP_NATIVE ? typeof window.VP_NATIVE : '不存在') + '\n' +
          '路由：' + location.pathname + location.search + '\n\n模組狀態\n' + moduleLines + '\n\n最近錯誤\n' + errorLines;
      }
      state.refreshDiagnostics = refreshDiagnostics;
      refreshDiagnostics();

      var diagActions = d.createElement('div');
      diagActions.className = 'vp-actions';
      var bDiagRefresh = d.createElement('button');
      bDiagRefresh.className = 'vp-btn vp-btn-blue';
      bDiagRefresh.textContent = '刷新自檢';
      bDiagRefresh.onclick = function() { ensureMounted('diagnostic', true); refreshDiagnostics(); };
      var bDiagError = d.createElement('button');
      bDiagError.className = 'vp-btn vp-btn-red';
      bDiagError.textContent = '測試錯誤條';
      bDiagError.onclick = function() {
        vpRunModule('diagnostic-test', function() { throw new Error('Premium 故意觸發的測試錯誤'); });
        refreshDiagnostics();
      };
      var bDiagRemount = d.createElement('button');
      bDiagRemount.className = 'vp-btn vp-btn-purple';
      bDiagRemount.textContent = '測試自動掛回';
      bDiagRemount.onclick = function() {
        if (root) root.remove();
        setTimeout(refreshDiagnostics, 350);
      };
      diagActions.append(bDiagRefresh, bDiagError, bDiagRemount);
      wrap.append(diagBox, diagActions);
      sec.appendChild(wrap);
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
            } else if (tStr.indexOf('出價必須高於目前價格') !== -1) {
              showToast('⚠️ 網站仍判定出價未高於目前價格（請至原頁確認金額）', '#d97706');
            } else {
              showToast('⚡ 主控台已送出出價 $' + fmtNum(targetBid) + ' (#' + sid + ')', '#059669');
              pushIntelFeed('MY', '⚡ 主控台直出：' + item.nm.slice(0, 14) + ' 出價 $' + fmtNum(targetBid), sid, targetBid);
            }
          });
          return;
        }

        if (attempts < 24) {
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

      var intelHint = d.createElement('div');
      intelHint.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:7px;padding:7px 9px;margin-bottom:10px;font-size:11px;line-height:1.45;';
      if (refStat && refStat.count > 0) {
        intelHint.innerHTML = '📡 <b style="color:#38bdf8;">情報站真實成交參考 (' + refStat.count + '筆)：</b>均價 <b style="color:#fbbf24;">NT$ ' + fmtNum(refStat.avg) + '</b>（最低 $' + fmtNum(refStat.min) + ' ~ 最高 $' + fmtNum(refStat.max) + '）';
      } else {
        intelHint.innerHTML = '📡 <span style="color:#94a3b8;">情報站尚無同款真實成交紀錄（已自動排除無人出價流標品）</span>';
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
        try { injectDetailBanner(d); } catch (e) {}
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
          try { injectDetailBanner(d); } catch (e) {}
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
      d.documentElement.appendChild(ifr);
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
        if (w && w.ifr && !w.ifr.isConnected) {
          w.ifr = null;
          w.inpEl = null;
          w.btnEl = null;
        }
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
            td: 800,
            r: 1, cacheKey: ''
          };
          setThumbSrc(tb.img, mkt.domImg || item.img || mkt.img, wObj);
        } else {
          w.s1 = (w.sec <= 1 ? 1 : 0); w.s2 = 0; w.st1 = 0;
          w.hd = 60 + Math.floor(Math.random() * 440);
          w.td = 800;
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

    bindStageSignObserver(d);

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

      if (now - lastStageCheckTs >= 800) {
        lastStageCheckTs = now;
        try {
          if (location.href !== lastStageHref) {
            lastStageHref = location.href;
            bindStageSignObserver(d);
            handleRouteChange('coreTick');
          }
          if (d.body) {
            dismissModalsLight(d, true, now);
            injectDetailBanner(d);
          }
        } catch (e) { vpReportError('core-tick-route', e); }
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
              recordBidderAct(who, p, item.nm, false, sniped, k, sec, p - prevP);
              pushIntelFeed(
                sniped ? 'SNIPE' : (isMe ? 'MY' : 'BID'),
                (sniped ? '⚡壓秒偷襲！' : '📈出價異動：') + item.nm.slice(0, 12) + ' 升至 $' + fmtNum(p) + ' (+' + (p - prevP) + ' · ' + who + '｜剩' + cd + ')',
                k, p
              );
              if (!isMe && isAuto && p >= item.m) {
                notifyNative('⚠️ 對手出價已達頂標上限', item.nm + ' 目前 NT$ ' + fmtNum(p) + ' (' + who + ')', true);
              }
            }
          }
        }

        var riskNow = (!isMe && cfg.antiSniper) ? rivalRisk(who) : { score: 0, level: '低', bidder: null };
        if (!o.antiExtra && sec <= 15 && riskNow.score >= 44) {
          o.antiExtra = riskNow.score >= 72
            ? 61 + Math.floor(Math.random() * 90)
            : 11 + Math.floor(Math.random() * 50);
        }
        var nextBid = Math.min(p + o.r + (o.antiExtra || 0), item.m), addAmt = nextBid - p;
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
            if (isMe) notifyNative('🎉 恭喜成功得標！', item.nm + ' 得標價 NT$ ' + fmtNum(p), true);
          }
          if (now - o.endTick > 1800 && o.ifr) {
            item.snap = { p: p, who: who === '尚無出價' ? '' : who };
            saveWl();
            unmountWorkerIframe(o);
          }
        } else {
          syncCardActionMode(o, 'active');
          activeCnt++;
          if (isAuto && sec <= 45) hasNearSnipe = true;
          if (sec < minSec) { minSec = sec; minCdStr = cd; }
          if (sec <= 15) urgentAlert = '🔥 ' + item.nm.slice(0, 9) + ' 倒數 ' + cd + ' ($' + fmtNum(p) + ')';

          o.needSlot = Boolean(isAuto && !isMe && !o.s2 && (p + 1 <= item.m));
          var wg = o.needSlot ? evalWaveGuard(k, sec) : { blocked: false, slotIdx: 0, peersCnt: 1 };

          var effHd = wg.slotIdx === 0 ? o.hd : (wg.slotIdx === 1 ? Math.min(760, o.hd + 340) : Math.min(890, o.hd + 590));
          if (!o.adaptiveTd && cfg.antiSniper && riskNow.score >= 44) {
              o.adaptiveTd = riskNow.score >= 72
                ? 700 + Math.floor(Math.random() * 121)
                : 740 + Math.floor(Math.random() * 101);
            }
            var baseTd = o.adaptiveTd || o.td;
            var effTd = wg.slotIdx === 0 ? baseTd : (wg.slotIdx === 1 ? Math.min(860, baseTd + 40) : Math.min(900, baseTd + 80));
            if (o.adaptiveTd) effTd = Math.max(650, Math.min(820, effTd));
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

        var sniperWarn = (!isMe && riskNow.score > 0) ? (' 🛡️反尾刀中·風險' + riskNow.level + ' ' + riskNow.score) : '';
        var ck = [p, who, sniperWarn, cd, item.m, nextBid, statusTxt, isAuto, isPrio].join('|');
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

      if (!isTypingInUi && now - lastSortTs >= 1500 && keys.length > 1) {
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
      var barTxt = urgentAlert || ('👑 VVVIP v6.6.7 ｜ 搶標 ' + activeCnt + ' 張' + (minCdStr ? (' ｜ 最近: ' + minCdStr) : ' ｜ 實價庫 ' + soldTotal + ' 筆'));
      if (barLeft.textContent !== barTxt) barLeft.textContent = barTxt;

      syncNativeWatchlist();
            syncNativeService(activeCnt, minSec, barTxt);

      var nextMs = 600;
      if (minSec <= 10) nextMs = 25;
      else if (minSec <= 45) nextMs = 90;
      else if (minSec <= cfg.lazySec + 15) nextMs = 240;

      window.__vpCoreTimer = setTimeout(coreTick, nextMs);
    }

    window.VP_CORE = {
      ver: 6.62,
      version: VERSION,
      build: BUILD,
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
      rivalRisk: rivalRisk,
      calcPriceStats: calcPriceStats,
      parseQuantity: parseQuantity,
      verifyPriceIdentity: verifyPriceIdentity,
      fetchSnkrdunkAvg: fetchSnkrdunkAvg,
      saveIntelLazy: saveIntelLazy,
      showToast: showToast,
      notifyNative: notifyNative,
      isAuctionEnded: isAuctionEnded,
      openBidModal: openBidModal,
      directBidFromConsole: directBidFromConsole,
      stageNavigate: stageNavigate,
      getStageIframe: function() { return null; },
      getRoot: function() { return root; },
      ensureMounted: ensureMounted,
      reportError: vpReportError,
      runModule: vpRunModule,
      syncNativeService: syncNativeService,
      syncNativeWatchlist: syncNativeWatchlist,
      getModalBg: function() { return modalBg; },
      registerTab: registerTab,
      switchTab: switchTab,
      setMini: setMini,
      isMini: function() { return isMini; },
      getActiveTab: function() { return activeTab; },
      on: function(evt, fn) {
        if (!listeners[evt]) listeners[evt] = [];
        if (typeof fn === 'function') listeners[evt].push(fn);
      },
      emit: emit
    };
    state.api = window.VP_CORE;
    state.cleanup = function() {
      if (state.healthTimer) clearInterval(state.healthTimer);
      (state.ensureTimers || []).forEach(function(timer) { clearTimeout(timer); });
      (state.routeTimers || []).forEach(function(timer) { clearTimeout(timer); });
      if (state.observer) state.observer.disconnect();
      if (window.__vpCoreTimer) clearTimeout(window.__vpCoreTimer);
      if (root) root.remove();
      if (styleEl) styleEl.remove();
      if (window.VP_CORE && window.VP_CORE.version === VERSION) delete window.VP_CORE;
      if (window.__VP_CORE_STATE__ === state) delete window.__VP_CORE_STATE__;
    };

    window.VP_SHOW = function() { setMini(!isMini); };

    barLeft.textContent = '👑 VVVIP v6.6.7 啟動中...';
    vpRunModule('sync-workers-init', syncWorkers);
    vpRunModule('sleeper-poll-init', function() { pollActiveApiForSleepers(true); });
    switchTab('watch');
    vpRunModule('core-tick-init', coreTick);
    ensureMounted('ready', true);
    emit('stageLoad', null);
    try { window.dispatchEvent(new CustomEvent('vp-core-ready')); } catch (e) { vpReportError('core-ready', e); }
    scheduleEnsureMounted([50, 200, 600], 'ready');
  }

  try {
    var bootState = window.__VP_CORE_STATE__;
    if (bootState) {
      bootState.cleanup = function() {
        if (bootState.healthTimer) clearInterval(bootState.healthTimer);
        (bootState.ensureTimers || []).forEach(function(timer) { clearTimeout(timer); });
        (bootState.routeTimers || []).forEach(function(timer) { clearTimeout(timer); });
        if (bootState.observer) bootState.observer.disconnect();
        if (window.__vpCoreTimer) clearTimeout(window.__vpCoreTimer);
        if (bootState.root) bootState.root.remove();
        if (bootState.styleEl) bootState.styleEl.remove();
        if (window.VP_CORE && window.VP_CORE.version === bootState.version) delete window.VP_CORE;
        if (window.__VP_CORE_STATE__ === bootState) delete window.__VP_CORE_STATE__;
      };
    }
  } catch (cleanupSetupError) {}

  if (window.wrappedJSObject && !window.__vpCorePage662) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpCorePage662=1;(' + VP_CORE_BOOT.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpCorePage662 === 1) return;
    } catch (e) {}
  }
  VP_CORE_BOOT();
})();

  } catch (e) { console.error('[VP 1_core_snipe.js]', e); }

  try {
// ==UserScript==
// @name         CARDSVIZLATI PRO 模組2：市場秒速同步與實價情報站 v6.2 (已結標防呆＋競標頁全卡直點設標版)
// @namespace    https://cards.vizlati.com/
// @version      6.2
// @description  已結標商品自動隱藏設頂標並改為查看結標、支援競標市場與首頁所有React/DOM商品卡直接一鍵設頂標、零延遲DOM監聽
// @match        https://cards.vizlati.com/*
// @run-at       document-end
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
  'use strict';
  if (window.top !== window.self) return;

  function VP_MARKET_INTEL_BOOT() {
    if ((window.__vpMktIntelVer || 0) >= 6.2) return;

    function initWithCore() {
      var C = window.VP_CORE;
      if (!C || (window.__vpMktIntelVer || 0) >= 6.2) return;
      window.__vpMktIntelVer = 6.2;

      var d = document, NL = '\n';
      var mktAbortCtrl = null, mktRefreshTimer = 0, patrolTimer = 0;
      var stageScanTimer = 0, stageMutObs = null, observedBody = null;
      var showEndedMarket = false, filterKw = '', lastMktSig = '';
      var mktRows = {}, mktListBox = null, mktEmptyBox = null, mktPillAct = null, mktPillEnd = null;
      var intelSub = 'price', intelKw = '', showUnsoldIntel = false, lastIntelSig = '';
      var intelContentBox = null, pPrice = null, pFeed = null, pRival = null;

      var tabMarketObj = null, tabIntelObj = null;

      function sortIdsDesc(arr) {
        return arr.sort(function(a, b) { return (Number(b) || 0) - (Number(a) || 0); });
      }

      function getActiveMarketIds() {
        if (C.marketStats.active === 0) return [];
        return sortIdsDesc(Object.keys(C.marketMap).filter(function(id) {
          return !C.marketMap[id].ended;
        }));
      }

      function getEndedMarketIds() {
        var base = C.marketStats.active === 0
          ? Object.keys(C.marketMap)
          : Object.keys(C.marketMap).filter(function(id) { return Boolean(C.marketMap[id].ended); });
        return sortIdsDesc(base);
      }

      function updateTabBadges() {
        if (tabMarketObj) {
          var actIds = getActiveMarketIds();
          var mLabel = C.marketStats.active >= 0 ? C.marketStats.active : actIds.length;
          tabMarketObj.setLabel('🔥 市場(' + mLabel + ')');
        }
        if (tabIntelObj) {
          var items = C.intelDB.items || {};
          var soldCount = Object.keys(items).filter(function(k) {
            var it = items[k];
            return it && it.ended && C.cleanWho(it.who);
          }).length;
          var iCount = soldCount || Object.keys(items).length;
          tabIntelObj.setLabel('📡 情報(' + iCount + ')');
        }
      }

      function scheduleStageScan(delayMs) {
        if (stageScanTimer) return;
        stageScanTimer = setTimeout(function() {
          stageScanTimer = 0;
          try {
            var stg = C.getStageIframe();
            if (stg && stg.contentDocument) scanStageDoc(stg.contentDocument);
          } catch (e) {}
        }, delayMs || 150);
      }

      function scheduleRefresh() {
        if (mktRefreshTimer) return;
        mktRefreshTimer = setTimeout(function() {
          mktRefreshTimer = 0;
          updateTabBadges();
          if (!C.isMini()) {
            var cur = C.getActiveTab();
            if (cur === 'market') renderMarketListOnly();
            else if (cur === 'intel') renderIntelBody();
          } else {
            scheduleStageScan(120);
          }
        }, 70);
      }

      function pickNodeWinner(node) {
        if (!node || typeof node !== 'object') return '';
        var cands = [
          node.winnerUsername, node.winnerName, node.winner_name,
          node.winner && (node.winner.username || node.winner.displayName || node.winner.name || node.winner),
          node.highestBidderUsername, node.highestBidderName, node.highest_bidder_name,
          node.highestBidder && (node.highestBidder.username || node.highestBidder.displayName || node.highestBidder.name || node.highestBidder),
          node.currentBidder, node.buyerUsername, node.buyerName
        ];
        for (var i = 0; i < cands.length; i++) {
          if (typeof cands[i] === 'string' && C.cleanWho(cands[i])) return C.cleanWho(cands[i]);
        }
        return '';
      }

      function pickNodeImg(node, subDepth) {
        if (!node || typeof node !== 'object') return '';
        var fields = [
          'imageUrl', 'image_url', 'images', 'imageUrls', 'image_urls', 'image',
          'cardImage', 'card_image', 'productImage', 'product_image', 'coverImage',
          'cover_image', 'coverUrl', 'cover', 'thumbnail', 'photoUrl', 'photos',
          'picture', 'fileUrl', 'mediaUrl'
        ];
        for (var i = 0; i < fields.length; i++) {
          if (node[fields[i]] != null) {
            var u = C.resolveImg(node[fields[i]]);
            if (u && !C.badImgs[u]) return u;
          }
        }
        var nks = Object.keys(node);
        for (var j = 0; j < nks.length; j++) {
          var k = nks[j], val = node[k];
          if (/img|image|pic|photo|cover|thumb|media|avatar/i.test(k) && !/user|seller|winner/i.test(k)) {
            var u2 = C.resolveImg(val);
            if (u2 && !C.badImgs[u2]) return u2;
          }
          if (typeof val === 'string' && (
            /^data:image\//i.test(val) ||
            /\.(jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(val) ||
            /\/objects\/|\/uploads\/|imgur|cloudinary|supabase|r2\.dev|googleusercontent/i.test(val)
          )) {
            var u3 = C.resolveImg(val);
            if (u3 && !C.badImgs[u3]) return u3;
          }
        }
        if (!subDepth) {
          var subs = ['card', 'product', 'item', 'asset', 'listing'];
          for (var s0 = 0; s0 < subs.length; s0++) {
            if (node[subs[s0]] && typeof node[subs[s0]] === 'object') {
              var su = pickNodeImg(node[subs[s0]], 1);
              if (su) return su;
            }
          }
        }
        return '';
      }

      function unwrapTrpc(entry) {
        if (!entry || typeof entry !== 'object') return entry;
        if (entry.error) return { __trpcErr: entry.error };
        var d0 = (entry.result && entry.result.data !== undefined) ? entry.result.data : entry;
        return (d0 && typeof d0 === 'object' && d0.json !== undefined) ? d0.json : d0;
      }

      function extractApiItems(node, depth) {
        if (!node || typeof node !== 'object' || depth > 7) return;
        if (Array.isArray(node)) {
          for (var i = 0; i < node.length; i++) extractApiItems(node[i], depth + 1);
          return;
        }
        var id = node.id || node.auctionId || node.auction_id;
        var nm = node.title || node.name || node.itemName || node.productName;
        var hasT = Boolean(node.endTime || node.end_time || node.endsAt || node.endAt || node.startTime || node.start_time);
        var hasP = (
          node.currentPrice !== undefined || node.current_price !== undefined ||
          node.startPrice !== undefined || node.start_price !== undefined ||
          node.startingPrice !== undefined || node.finalPrice !== undefined ||
          node.final_price !== undefined
        );
        var isRwd = (node.probability !== undefined || node.weight !== undefined || node.rewardType !== undefined || node.reward_type !== undefined);

        if (id && nm && /^\d+$/.test(String(id)) && typeof nm === 'string' && nm.length >= 2 && hasT && hasP && !isRwd) {
          var trimNm = nm.trim();
          if (!/^(Test Reward|New Sync Test Reward|再接再厲)$/i.test(trimNm)) {
            var sid = String(id), prev = C.marketMap[sid];
            var rawP = node.currentPrice ?? node.current_price ?? node.finalPrice ?? node.final_price ?? node.price ?? node.startPrice ?? node.start_price ?? 0;
            var pr = Math.ceil(parseFloat(String(rawP).replace(/,/g, '')) || 0);
            var im = pickNodeImg(node, 0);
            var who = pickNodeWinner(node) || (prev ? C.cleanWho(prev.who) : '');
            var stStr = String(node.status || node.state || node.auctionStatus || '').toLowerCase();
            var rawEnd = node.endTime || node.end_time || node.endsAt || node.endAt || '';
            var endTs = typeof rawEnd === 'number' ? (rawEnd < 1e12 ? rawEnd * 1000 : rawEnd) : Date.parse(rawEnd);
            var isEnd = Boolean(
              node.isEnded === true || node.ended === true ||
              /end|close|finish|complete|sold|paid|ship|expire|cancel|won|settle|已結束|結標|流標/.test(stStr) ||
              (endTs && endTs < Date.now())
            );
            var bestImg = (prev && prev.domImg) ? prev.domImg : (im || (prev && !C.badImgs[prev.img] ? prev.img : ''));
            C.marketMap[sid] = {
              id: sid, nm: trimNm, img: bestImg, domImg: prev ? prev.domImg : '',
              price: pr || (prev ? prev.price : 0), who: who, ended: isEnd,
              endTs: endTs || (prev ? prev.endTs : 0) || 0
            };
            C.recordIntelItem(sid, trimNm, pr || (prev ? prev.price : 0), who, isEnd, bestImg);
            if (C.wl[sid] && bestImg && (!C.workers[sid] || !C.workers[sid].imgOk)) {
              C.wl[sid].img = bestImg;
              if (C.workers[sid]) C.setThumbSrc(C.workers[sid].imgEl, bestImg, C.workers[sid]);
            }
            if (C.workers[sid] && endTs && !C.workers[sid].ifr) {
              C.workers[sid].apiEndTs = endTs;
              C.workers[sid].lp = pr || C.workers[sid].lp;
              C.workers[sid].apiWho = who || C.workers[sid].apiWho;
            }
            C.marketStats.synced = true;
            scheduleRefresh();
          }
        }
        var ks = Object.keys(node);
        for (var j = 0; j < ks.length; j++) {
          var k = ks[j];
          if (k !== 'user' && k !== 'bids' && k !== 'seller' && k !== 'rewards' && k !== 'prizes' && typeof node[k] === 'object') {
            extractApiItems(node[k], depth + 1);
          }
        }
      }

      function hookAuctionNet(win) {
        if (!win || !win.fetch) return;
        try {
          if (win.__vpMktFetchHook62) return;
          win.__vpMktFetchHook62 = true;
          var badRe = /reward|prize|coupon|wheel|spin|draw|gacha|pool|ad/i;
          var origF = win.fetch.bind(win);
          win.fetch = function() {
            var a0 = arguments[0];
            var reqUrl = typeof a0 === 'string' ? a0 : (a0 && a0.url ? String(a0.url) : '');
            var p = origF.apply(win, arguments);
            if (reqUrl && /auction/i.test(reqUrl) && !badRe.test(reqUrl)) {
              p.then(function(r) {
                if (r && r.ok) {
                  r.clone().json().then(function(j) {
                    extractApiItems(j, 0);
                    scheduleStageScan(120);
                  }).catch(function() {});
                }
              }).catch(function() {});
            }
            return p;
          };
        } catch (e) {}
      }

      function syncMarketBg(isManual) {
        if (C.marketStats.syncing && !isManual) return;
        if (!isManual && C.isQuietSnipe()) return;

        if (mktAbortCtrl) {
          try { mktAbortCtrl.abort(); } catch (e) {}
          mktAbortCtrl = null;
        }
        C.marketStats.syncing = true;
        if (isManual) C.showToast('⚡ 正在秒速刷新競標市場與實價情報...', '#2563eb');
        lastMktSig = '';
        if (!C.isMini() && C.getActiveTab() === 'market') renderMarketListOnly();

        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        mktAbortCtrl = ctrl;
        var timeoutId = setTimeout(function() {
          if (ctrl) { try { ctrl.abort(); } catch (e) {} }
          if (C.marketStats.syncing) {
            C.marketStats.syncing = false;
            lastMktSig = ''; lastIntelSig = '';
            scheduleRefresh();
          }
        }, 8000);

        var uNull = { json: null, meta: { values: ['undefined'] } };
        var uAct = '/api/trpc/auction.getActive?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uNull }));
        var uPagAll = '/api/trpc/auction.getPaginated?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: { page: 1, limit: 100 } } }));
        var uPagEnd = '/api/trpc/auction.getPaginated?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": { json: { page: 1, limit: 100, status: 'ended' } } }));

        var fetchOpt = {
          credentials: 'include',
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
          signal: ctrl ? ctrl.signal : undefined
        };

        var gotActiveOk = false;
        var pAct = fetch(uAct, fetchOpt)
          .then(function(r) { if (!r.ok) throw new Error('HTTP'); return r.json(); })
          .then(function(j) {
            var pay = unwrapTrpc(Array.isArray(j) ? j[0] : j);
            if (pay && !pay.__trpcErr) {
              var actArr = Array.isArray(pay) ? pay : (Array.isArray(pay.data) ? pay.data : null);
              if (actArr) {
                gotActiveOk = true;
                var liveSet = {};
                actArr.forEach(function(it) { if (it && it.id) liveSet[String(it.id)] = 1; });
                Object.keys(C.marketMap).forEach(function(id) {
                  if (!liveSet[id]) C.marketMap[id].ended = true;
                });
                extractApiItems(actArr, 0);
                C.marketStats.active = actArr.length;
                C.marketStats.synced = true;
              }
            }
          }).catch(function() {});

        var pPag1 = fetch(uPagAll, fetchOpt)
          .then(function(r) { if (!r.ok) throw new Error('HTTP'); return r.json(); })
          .then(function(j) {
            var pay = unwrapTrpc(Array.isArray(j) ? j[0] : j);
            if (pay && !pay.__trpcErr) {
              extractApiItems(pay, 0);
              C.marketStats.synced = true;
            }
          }).catch(function() {});

        var pPag2 = fetch(uPagEnd, fetchOpt)
          .then(function(r) { if (!r.ok) throw new Error('HTTP'); return r.json(); })
          .then(function(j) {
            var pay = unwrapTrpc(Array.isArray(j) ? j[0] : j);
            if (pay && !pay.__trpcErr) {
              extractApiItems(pay, 0);
              var list = Array.isArray(pay.data) ? pay.data : (Array.isArray(pay) ? pay : []);
              if (list.length > 0) C.marketStats.ended = Math.max(C.marketStats.ended, list.length);
              C.marketStats.synced = true;
            }
          }).catch(function() {});

        Promise.all([pAct, pPag1, pPag2]).finally(function() {
          clearTimeout(timeoutId);
          if (mktAbortCtrl === ctrl) mktAbortCtrl = null;
          if (!gotActiveOk && C.marketStats.active < 0) {
            C.marketStats.active = Object.keys(C.marketMap).filter(function(id) { return !C.marketMap[id].ended; }).length;
          }
          C.marketStats.syncing = false;
          C.marketStats.synced = true;
          C.markIntelBooted();
          lastMktSig = '';
          lastIntelSig = '';
          try {
            var stg = C.getStageIframe();
            if (stg && stg.contentDocument) scanStageDoc(stg.contentDocument);
          } catch (e) {}
          scheduleRefresh();
          if (isManual) {
            var cnt = getActiveMarketIds().length;
            var soldCnt = Object.keys(C.intelDB.items).filter(function(k) {
              var it = C.intelDB.items[k];
              return it && it.ended && C.cleanWho(it.who);
            }).length;
            C.showToast('✅ 已秒速刷新！進行中 ' + cnt + ' 筆 ｜ 實價庫 ' + soldCnt + ' 筆');
          }
        });
      }

      // === 競標頁面全商品卡片智慧偵測引擎 (支援 React Fiber div 卡片、a 連結卡片與無圖卡片) ===
      function isAuctionListingPath(winPath) {
        var p = String(winPath || '/');
        if (/^\/auction\/\d+/.test(p)) return false;
        return p === '/' || /^\/(auction-market|auctions?|market)\b/i.test(p);
      }

      function stripInlineBtnText(el) {
        if (!el) return '';
        var raw = el.innerText || el.textContent || '';
        var btn = el.querySelector && el.querySelector('.vp-inline-btn');
        if (btn && btn.textContent) {
          raw = raw.replace(btn.textContent, '');
        }
        return raw.trim();
      }

      function getFiberAuction(el) {
        if (!el || typeof el !== 'object') return null;
        try {
          var rawEl = el.wrappedJSObject || el;
          var fk = Object.keys(rawEl).find(function(k) {
            return k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0;
          });
          if (!fk) return null;
          var cur = rawEl[fk];
          var hostChain = [];
          for (var d0 = 0; cur && d0 < 14; d0++) {
            if (cur.stateNode && cur.stateNode.nodeType === 1) {
              hostChain.push(cur.stateNode);
            }
            var keyStr = cur.key != null ? String(cur.key) : '';
            var km = keyStr.match(/^(?:auction[-_]?|item[-_]?)?(\d+)$/i);
            if (km && (C.marketMap[km[1]] || C.intelDB.items[km[1]])) {
              var kid = km[1];
              var base = C.marketMap[kid] || C.intelDB.items[kid];
              return {
                id: kid,
                nm: base.nm || '',
                img: base.img || '',
                who: base.who || '',
                price: base.price || base.p || 0,
                ended: Boolean(base.ended),
                endTs: base.endTs || 0,
                cardNode: hostChain[hostChain.length - 1] || null
              };
            }
            var p = cur.memoizedProps || cur;
            var cands = [p, p && p.auction, p && p.item, p && p.product, p && p.data, p && p.listing];
            for (var j = 0; j < cands.length; j++) {
              var c = cands[j];
              if (c && typeof c === 'object' && !Array.isArray(c) && (c.id || c.auctionId || c.auction_id)) {
                var rid = String(c.auctionId || c.auction_id || c.id);
                var rnm = c.title || c.name || c.itemName || c.productName;
                var hasT = Boolean(c.endTime || c.end_time || c.endsAt || c.endAt || c.startTime || c.start_time);
                var hasP = (
                  c.currentPrice !== undefined || c.current_price !== undefined ||
                  c.startPrice !== undefined || c.finalPrice !== undefined || c.price !== undefined
                );
                if (/^\d+$/.test(rid) && rnm && typeof rnm === 'string' && (hasT || hasP || C.marketMap[rid])) {
                  var stStr = String(c.status || c.state || c.auctionStatus || '').toLowerCase();
                  var rawEnd = c.endTime || c.end_time || c.endsAt || c.endAt || '';
                  var endTs = typeof rawEnd === 'number' ? (rawEnd < 1e12 ? rawEnd * 1000 : rawEnd) : Date.parse(rawEnd);
                  var isEnd = Boolean(
                    c.isEnded === true || c.ended === true ||
                    /end|close|finish|complete|sold|paid|ship|expire|cancel|won|settle|已結束|結標|流標/.test(stStr) ||
                    (endTs && endTs < Date.now())
                  );
                  return {
                    id: rid,
                    nm: rnm.trim(),
                    img: pickNodeImg(c, 0),
                    who: pickNodeWinner(c),
                    price: Math.ceil(parseFloat(String(c.currentPrice ?? c.current_price ?? c.finalPrice ?? c.price ?? c.startPrice ?? 0).replace(/,/g, '')) || 0),
                    ended: isEnd,
                    endTs: endTs || 0,
                    cardNode: hostChain[hostChain.length - 1] || null
                  };
                }
              }
            }
            cur = cur.return;
          }
        } catch (e) {}
        return null;
      }

      function matchMarketIdByTitle(txt, endedHint) {
        if (!txt) return '';
        var lines = String(txt).split(NL).map(function(s) { return s.trim(); }).filter(function(s) {
          if (s.length < 3) return false;
          if (/^(普通|官方|熱門|精選|最終價|最終價格|目前價|目前價格|起標價|狀態|得標者|最高出價者|目前最高出價者|結束時間|已結束|已截止|進行中|分享|點此設頂標|設頂標|搶標中|看盤)/.test(s)) return false;
          if (s.indexOf('$') !== -1 || /^NT/i.test(s) || /^\d+\s*[dhms]/i.test(s)) return false;
          return true;
        });
        if (!lines.length) return '';
        var t0 = lines[0].replace(/(?:\.\.\.|…)+$/, '').trim();
        if (t0.length < 3) return '';

        var p0 = C.extractPrice(txt);
        var bestId = '', bestScore = -999999;
        var allIds = Object.keys(C.marketMap);
        for (var i = 0; i < allIds.length; i++) {
          var id = allIds[i], it = C.marketMap[id];
          if (!it || !it.nm) continue;
          if (it.nm === t0 || it.nm.indexOf(t0) !== -1 || t0.indexOf(it.nm.slice(0, 10)) !== -1) {
            var score = 100;
            if (it.nm === t0) score += 50;
            if (endedHint !== null && endedHint !== undefined) {
              score += (Boolean(it.ended) === Boolean(endedHint)) ? 40 : -40;
            }
            if (p0 > 0 && it.price > 0) {
              var diff = Math.abs(it.price - p0);
              if (diff === 0) score += 60;
              else if (diff <= 5) score += 35;
              else score -= Math.min(80, Math.floor(diff / 20));
            }
            if (score > bestScore) {
              bestScore = score;
              bestId = id;
            }
          }
        }
        return bestScore >= 60 ? bestId : '';
      }

      function countPriceBearingChildren(el) {
        if (!el || !el.children) return 0;
        var cnt = 0;
        for (var i = 0; i < el.children.length; i++) {
          var ch = el.children[i];
          if (ch.classList && ch.classList.contains('vp-inline-btn')) continue;
          var t = ch.textContent || '';
          if ((/NT\$|\$\s*\d|目前價|最終價|起標價/.test(t)) && t.length >= 6) cnt++;
          if (cnt >= 2) return cnt;
        }
        return cnt;
      }

      function countDistinctAuctionIdsInLinks(el) {
        if (!el || !el.querySelectorAll) return 0;
        var links = el.querySelectorAll('a[href*="/auction/"]');
        if (links.length <= 1) return links.length;
        var map = {}, cnt = 0;
        for (var i = 0; i < links.length; i++) {
          var m = (links[i].getAttribute('href') || '').match(/\/auction\/(\d+)/);
          if (m && !map[m[1]]) { map[m[1]] = 1; cnt++; if (cnt >= 2) return cnt; }
        }
        return cnt;
      }

      function isMultiCardWrapper(el) {
        if (!el || el.nodeType !== 1) return true;
        var tag = el.tagName;
        if (tag === 'BODY' || tag === 'HTML' || tag === 'MAIN' || tag === 'SECTION') return true;
        var cls = String(el.className || '');
        if (/\bgrid-cols-|\bflex-wrap\b/.test(cls)) return true;
        if (countDistinctAuctionIdsInLinks(el) >= 2) return true;
        if (countPriceBearingChildren(el) >= 2) return true;
        if ((el.textContent || '').length > 680) return true;
        return false;
      }

      function findSingleCardContainer(startEl, doc) {
        var cur = startEl, best = null;
        for (var up = 0; cur && cur !== doc.body && up < 7; up++) {
          if (cur.closest && (cur.closest('.vp-root') || cur.closest('nav') || cur.closest('header'))) return null;
          if (isMultiCardWrapper(cur)) break;
          var txt = cur.textContent || '';
          if (txt.length >= 8 && txt.length <= 650 && (/NT\$|\$\s*\d|目前價|最終價|起標價/.test(txt))) {
            best = cur;
          }
          cur = cur.parentElement;
        }
        return best;
      }

      function isEndedTabSelectedOnPage(doc) {
        if (!doc || !doc.body) return false;
        try {
          var btns = Array.from(doc.querySelectorAll('button, [role="tab"]'));
          var bAct = btns.find(function(b) { return /^進行中\s*[（(]/.test((b.textContent || '').trim()); });
          var bEnd = btns.find(function(b) { return /^已結束\s*[（(]/.test((b.textContent || '').trim()); });
          if (!bEnd) return false;
          if (bEnd.getAttribute('data-state') === 'active' || bEnd.getAttribute('aria-selected') === 'true') return true;
          if (bAct && doc.defaultView && doc.defaultView.getComputedStyle) {
            var bgEnd = doc.defaultView.getComputedStyle(bEnd).backgroundColor || '';
            var bgAct = doc.defaultView.getComputedStyle(bAct).backgroundColor || '';
            // 黃橘色高亮代表該分頁目前為選取狀態 (例如 rgb(245, 158, 11) / rgb(234, 179, 8))
            if (bgEnd !== bgAct && /rgb\(\s*(2[2-5]\d),\s*(1[3-9]\d|2\d\d)/.test(bgEnd)) return true;
          }
        } catch (e) {}
        return false;
      }

      function pickMountTargetInsideCard(cardEl) {
        if (!cardEl || !cardEl.children) return cardEl;
        // 優先掛載於卡片內的文字資訊區（同時完美相容上下垂直卡片與左右橫向列表卡片）
        for (var i = cardEl.children.length - 1; i >= 0; i--) {
          var ch = cardEl.children[i];
          if (!ch || (ch.classList && ch.classList.contains('vp-inline-btn'))) continue;
          if (ch.tagName === 'DIV' && !ch.querySelector('img') && (/NT\$|\$\s*\d|目前價|起標價/.test(ch.textContent || ''))) {
            return ch;
          }
        }
        return cardEl;
      }

      function decoratePageCards(doc) {
        if (!doc || !doc.body) return;
        var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '/';
        if (!isAuctionListingPath(winPath)) return;

        var endedTabActive = isEndedTabSelectedOnPage(doc);

        Array.from(doc.querySelectorAll('[data-vp-aid]')).forEach(function(el) {
          if (el.closest('[role="dialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]')) return;
          var id = el.dataset.vpAid;
          if (!id) return;

          var mIt = C.marketMap[id], iIt = C.intelDB.items[id];
          var cardRawTxt = stripInlineBtnText(el);
          var textSaysEnded = /已結束|已截止|不在進行中|流標|最終價格|最終價/.test(cardRawTxt);
          var isCardEnded = Boolean(
            endedTabActive ||
            textSaysEnded ||
            el.dataset.vpEnded === '1' ||
            (mIt && mIt.ended) ||
            (!mIt && iIt && iIt.ended)
          );

          var existBtn = el.querySelector('.vp-inline-btn');

          // 已結標商品：絕不顯示「設頂標」按鈕（若剛截止則自動移除按鈕）
          if (isCardEnded) {
            if (existBtn) existBtn.remove();
            return;
          }

          var mountBox = pickMountTargetInsideCard(el);
          if (!existBtn) {
            existBtn = doc.createElement('button');
            existBtn.type = 'button';
            existBtn.className = 'vp-inline-btn';
            var hasPad = false;
            try {
              var cs = doc.defaultView.getComputedStyle(mountBox);
              hasPad = (parseFloat(cs.paddingLeft) || 0) >= 6 || mountBox !== el;
            } catch (e) {}
            existBtn.style.cssText = (hasPad
              ? 'display:block;width:100%;margin:8px 0 2px;'
              : 'display:block;width:calc(100% - 14px);margin:6px auto 8px;') +
              'padding:8px 8px;border-radius:7px;border:0;font-size:12px;font-weight:900;cursor:pointer;text-align:center;position:relative;z-index:15;line-height:1.25;box-shadow:0 2px 8px rgba(0,0,0,.38);';

            // 阻斷觸控與點擊冒泡，防止觸發父層 React 卡片跳轉頁面
            ['pointerdown', 'mousedown', 'touchstart'].forEach(function(evType) {
              existBtn.addEventListener(evType, function(ev) { ev.stopPropagation(); }, { passive: true });
            });
            existBtn.addEventListener('click', function(ev) {
              ev.preventDefault();
              ev.stopPropagation();
              if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
              var curInfo = C.marketMap[id] || C.intelDB.items[id] || {
                nm: el.dataset.vpTitle || ('商品 #' + id),
                img: el.dataset.vpImg || '',
                price: Number(el.dataset.vpPrice || 0)
              };
              C.openBidModal(id, curInfo.nm, curInfo.domImg || curInfo.img, curInfo.price || curInfo.p || 0);
            });
            mountBox.appendChild(existBtn);
          }

          var watched = C.wl[id];
          var nextBg = watched ? (watched.auto !== false ? '#059669' : '#2563eb') : '#f59e0b';
          var nextCol = watched ? '#fff' : '#000';
          var nextTxt = watched
            ? (watched.auto !== false ? ('🎯 搶標中：頂 $' + C.fmtNum(watched.m) + ' (修改)') : '👁️ 純看盤監控中 (修改)')
            : '⚡ 點此設頂標・自動壓秒';

          if (existBtn.style.background !== nextBg) existBtn.style.background = nextBg;
          if (existBtn.style.color !== nextCol) existBtn.style.color = nextCol;
          if (existBtn.textContent !== nextTxt) existBtn.textContent = nextTxt;
        });
      }

      function registerDiscoveredCard(cardEl, id, nm, pr, who, domSrc, isEnd) {
        if (!cardEl || !id) return false;
        var prev = C.marketMap[id];
        var nextImg = domSrc || (prev ? prev.img : '');
        var finalNm = (nm && !/^競標商品 #/.test(nm)) ? nm : ((prev && prev.nm) || nm || ('競標商品 #' + id));
        var finalP = pr || (prev ? prev.price : 0);
        var finalWho = who || (prev ? prev.who : '');
        var finalEnd = Boolean(isEnd || (prev && prev.ended));

        if (domSrc) {
          delete C.badImgs[domSrc];
          C.recordCdnOrigin(domSrc);
        }

        var changed = Boolean(!prev || prev.img !== nextImg || prev.price !== finalP || prev.ended !== finalEnd);
        C.marketMap[id] = {
          id: id, nm: finalNm, img: nextImg,
          domImg: domSrc || (prev ? prev.domImg : ''),
          price: finalP, who: finalWho,
          ended: finalEnd, endTs: prev ? prev.endTs : 0
        };
        C.recordIntelItem(id, finalNm, finalP, finalWho, finalEnd, nextImg);

        if (C.wl[id] && domSrc && (!C.workers[id] || !C.workers[id].imgOk)) {
          C.wl[id].img = domSrc;
          C.saveWl();
          if (C.workers[id]) C.setThumbSrc(C.workers[id].imgEl, domSrc, C.workers[id]);
        }

        cardEl.dataset.vpAid = id;
        cardEl.dataset.vpEnded = finalEnd ? '1' : '0';
        cardEl.dataset.vpTitle = finalNm;
        if (finalP) cardEl.dataset.vpPrice = String(finalP);
        if (nextImg) cardEl.dataset.vpImg = nextImg;
        return changed;
      }

      var lastNeedSyncTrigger = 0;
      function scanStageDoc(doc) {
        if (!doc || !doc.body) return;
        try {
          var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '/';
          var changed = false;

          // 1. 單一競標商品內頁 (/auction/123)
          var curMatch = winPath.match(/\/auction\/(\d+)/);
          if (curMatch) {
            var cid = curMatch[1], bTxt = doc.body.innerText || '';
            var cTitle = ((bTxt.split('分享這個')[0] || '').trim().split(NL).pop() || '').trim();
            var pk = bTxt.indexOf('目前價格') !== -1 ? '目前價格' : '最終價格';
            var cPrice = C.extractPrice((bTxt.split(pk)[1] || '').slice(0, 40));
            var cEnded = bTxt.indexOf('不在進行中') !== -1 || bTxt.indexOf('立即出價') === -1;
            var cWho = C.extractWinnerFromTxt(bTxt);
            var realSrc = C.findProductImg(doc);
            if (cTitle && cTitle.indexOf('CARDSVIZLATI') === -1) {
              var prev0 = C.marketMap[cid] || {};
              C.marketMap[cid] = {
                id: cid, nm: cTitle,
                img: realSrc || prev0.img || '', domImg: realSrc || prev0.domImg || '',
                price: cPrice || prev0.price || 0, who: cWho || prev0.who || '',
                ended: cEnded, endTs: prev0.endTs || 0
              };
              C.recordIntelItem(cid, cTitle, cPrice, cWho, cEnded, realSrc);
              changed = true;
            }
            return;
          }

          // 2. 競標市場與首頁列表頁
          if (!isAuctionListingPath(winPath)) return;
          if (doc.documentElement) doc.documentElement.removeAttribute('data-vp-nonmkt');

          var bodyTextLight = doc.body.textContent || '';
          if (winPath.indexOf('auction') !== -1) {
            var mAct = bodyTextLight.match(/進行中\s*[（(]\s*(\d+)\s*[)）]/);
            var mEnd = bodyTextLight.match(/已結束\s*[（(]\s*(\d+)\s*[)）]/);
            if (mAct) {
              var av = parseInt(mAct[1], 10);
              if (C.marketStats.active !== av) { C.marketStats.active = av; changed = true; }
              C.marketStats.synced = true;
            }
            if (mEnd) C.marketStats.ended = parseInt(mEnd[1], 10);
            if (bodyTextLight.indexOf('目前沒有進行中的競標') !== -1 && C.marketStats.active !== 0) {
              C.marketStats.active = 0; C.marketStats.synced = true; changed = true;
            }
          }

          var endedTabActive = isEndedTabSelectedOnPage(doc);
          var pageAllEnded = Boolean(endedTabActive || (C.marketStats.active === 0 && winPath.indexOf('auction') !== -1));
          var seenIds = {};
          var unmatchedCards = 0;

          // 第一層：掃描所有 <a href*="/auction/"> 卡片
          Array.from(doc.querySelectorAll('a[href*="/auction/"]')).forEach(function(a) {
            if (a.closest('.vp-root') || a.closest('nav') || a.closest('header')) return;
            var m = (a.getAttribute('href') || '').match(/\/auction\/(\d+)/);
            if (!m) return;
            var id = m[1];
            if (seenIds[id]) return;

            var cardEl = findSingleCardContainer(a, doc) || a;
            var cTxt = stripInlineBtnText(cardEl);
            var lines = cTxt.split(NL).map(function(s) { return s.trim(); }).filter(Boolean);
            var bestNm = lines.find(function(s) {
              return s.length > 2 && s.indexOf('NT$') !== 0 && s.indexOf('$') !== 0 && !/^\d+\s*[dhms]/i.test(s) && !/^(普通|官方|目前|最終|已結束|進行中|點此設頂標)/.test(s);
            }) || lines[0] || '';
            var pr = C.extractPrice(cTxt);
            if (!bestNm && !pr && !C.marketMap[id]) return;

            var imEl = cardEl.querySelector('img');
            var domSrc = imEl ? (imEl.currentSrc || imEl.getAttribute('src') || imEl.src || '') : '';
            var who = C.extractWinnerFromTxt(cTxt);
            var isEnd = Boolean(pageAllEnded || /已結束|已截止|不在進行中|流標|最終價/.test(cTxt));

            seenIds[id] = cardEl;
            if (registerDiscoveredCard(cardEl, id, bestNm.slice(0, 48), pr, who, domSrc, isEnd)) changed = true;
          });

          // 第二層：掃描所有 React <div> 商品圖片卡片（透過 React Fiber + 標題比對）
          Array.from(doc.querySelectorAll('img')).forEach(function(imEl) {
            if (imEl.closest('.vp-root') || imEl.closest('nav') || imEl.closest('header')) return;
            var domSrc = imEl.currentSrc || imEl.getAttribute('src') || imEl.src || '';
            if (domSrc && (/^data:image\/svg/i.test(domSrc) || /logo|avatar|icon|banner/i.test(domSrc))) return;
            if (imEl.closest('[data-vp-aid]')) {
              var exId = imEl.closest('[data-vp-aid]').dataset.vpAid;
              if (exId && seenIds[exId]) return;
            }

            var fb = getFiberAuction(imEl);
            var domCard = findSingleCardContainer(imEl, doc);
            var cardEl = null;
            if (fb && fb.cardNode && fb.cardNode !== imEl && fb.cardNode.contains(imEl) && !isMultiCardWrapper(fb.cardNode)) {
              cardEl = fb.cardNode;
            } else {
              cardEl = domCard;
            }
            if (!cardEl) return;

            var cTxt = stripInlineBtnText(cardEl);
            if (!/NT\$|\$\s*\d|目前價|最終價|起標價/.test(cTxt)) return;

            var txtEnded = Boolean(pageAllEnded || /已結束|已截止|不在進行中|流標|最終價/.test(cTxt));
            var matchedId = (fb && fb.id) ? fb.id : matchMarketIdByTitle(cTxt, txtEnded);
            if (!matchedId) {
              unmatchedCards++;
              return;
            }
            if (seenIds[matchedId]) return;
            seenIds[matchedId] = cardEl;

            var pr = C.extractPrice(cTxt) || (fb && fb.price) || 0;
            var who = C.extractWinnerFromTxt(cTxt) || (fb && fb.who) || '';
            var isEnd = Boolean(txtEnded || (fb && fb.ended));
            var nm = (fb && fb.nm) || '';

            if (registerDiscoveredCard(cardEl, matchedId, nm, pr, who, domSrc || (fb && fb.img) || '', isEnd)) {
              changed = true;
            }
          });

          // 第三層：無圖或懶載入圖片之 React 網格商品卡補漏
          if (winPath.indexOf('auction') !== -1) {
            Array.from(doc.querySelectorAll('[class*="grid"] > div, [class*="card"]')).forEach(function(box) {
              if (box.closest('.vp-root') || box.dataset.vpAid || box.querySelector('[data-vp-aid]')) return;
              if (isMultiCardWrapper(box)) return;
              var cTxt = stripInlineBtnText(box);
              if (cTxt.length < 10 || cTxt.length > 620 || !/NT\$|\$\s*\d|目前價|最終價|起標價/.test(cTxt)) return;
              var txtEnded = Boolean(pageAllEnded || /已結束|已截止|不在進行中|流標|最終價/.test(cTxt));
              var fb = getFiberAuction(box);
              var matchedId = (fb && fb.id) ? fb.id : matchMarketIdByTitle(cTxt, txtEnded);
              if (!matchedId || seenIds[matchedId]) {
                if (!matchedId) unmatchedCards++;
                return;
              }
              seenIds[matchedId] = box;
              var pr = C.extractPrice(cTxt) || (fb && fb.price) || 0;
              var who = C.extractWinnerFromTxt(cTxt) || (fb && fb.who) || '';
              var isEnd = Boolean(txtEnded || (fb && fb.ended));
              if (registerDiscoveredCard(box, matchedId, (fb && fb.nm) || '', pr, who, (fb && fb.img) || '', isEnd)) {
                changed = true;
              }
            });
          }

          decoratePageCards(doc);

          // 若頁面上有未匹配卡片且距離上次同步超過 10 秒，自動觸發一次背景 API 對齊編號
          if (unmatchedCards > 0 && !C.marketStats.syncing && (Date.now() - lastNeedSyncTrigger > 10000)) {
            lastNeedSyncTrigger = Date.now();
            syncMarketBg(false);
          }

          if (changed) scheduleRefresh();
          else updateTabBadges();
        } catch (e) {}
      }

      // 綁定舞台 DOM 即時監聽器（切換至競標頁、篩選排序或滑動載入新卡時 0.16 秒極速掛載設頂標鈕）
      function bindStageMarketObserver(doc) {
        if (!doc || !doc.body || observedBody === doc.body) return;
        try {
          if (stageMutObs) { stageMutObs.disconnect(); stageMutObs = null; }
          observedBody = doc.body;
          stageMutObs = new MutationObserver(function(muts) {
            var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '/';
            if (!isAuctionListingPath(winPath)) return;
            var relevant = false;
            for (var i = 0; i < muts.length; i++) {
              var mt = muts[i].target;
              if (!mt || mt.nodeType !== 1) continue;
              if (mt.classList && (mt.classList.contains('vp-inline-btn') || mt.id === 'vp-detail-hook')) continue;
              var marked = mt.closest && mt.closest('[data-vp-aid]');
              if (marked && marked.querySelector('.vp-inline-btn')) continue;
              relevant = true;
              break;
            }
            if (relevant) scheduleStageScan(160);
          });
          stageMutObs.observe(doc.body, { childList: true, subtree: true });
        } catch (e) {}
      }

      // 建構「🔥 市場」分頁介面
      function buildMarketTab(sec) {
        sec.innerHTML = '';
        mktRows = {}; lastMktSig = '';

        var toolRow = d.createElement('div');
        toolRow.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        var sInp = d.createElement('input');
        sInp.className = 'vp-inp';
        sInp.style.cssText = 'padding:7px 10px;font-size:13px;font-weight:600;color:#fff;';
        sInp.placeholder = '🔍 搜尋卡片名稱或編號...';
        sInp.value = filterKw;
        sInp.oninput = function() { filterKw = sInp.value.trim().toLowerCase(); renderMarketListOnly(); };

        var bSync = d.createElement('button');
        bSync.className = 'vp-btn vp-btn-gold';
        bSync.textContent = '🔄 同步市場';
        bSync.onclick = function() {
          try {
            var stg = C.getStageIframe();
            if (stg && stg.contentDocument) scanStageDoc(stg.contentDocument);
          } catch (e) {}
          syncMarketBg(true);
        };

        var bManual = d.createElement('button');
        bManual.className = 'vp-btn vp-btn-slate';
        bManual.textContent = '+ 編號';
        bManual.onclick = function() {
          var raw = prompt('請貼上進行中的商品網址或輸入競標編號：');
          if (!raw) return;
          var m = raw.trim().match(/(\d+)\s*$/);
          if (m) C.openBidModal(m[1], '', '', 0);
          else C.showToast('找不到有效的數字編號', '#dc2626');
        };

        toolRow.append(sInp, bSync, bManual);

        var filterBar = d.createElement('div');
        filterBar.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
        mktPillAct = d.createElement('span');
        mktPillAct.onclick = function() { if (showEndedMarket) { showEndedMarket = false; renderMarketListOnly(); } };
        mktPillEnd = d.createElement('span');
        mktPillEnd.onclick = function() { if (!showEndedMarket) { showEndedMarket = true; renderMarketListOnly(); } };
        filterBar.append(mktPillAct, mktPillEnd);

        mktEmptyBox = d.createElement('div');
        mktEmptyBox.style.cssText = 'text-align:center;padding:24px 12px;color:#cbd5e1;font-size:13px;line-height:1.7;background:#161f33;border-radius:10px;display:none;';
        mktListBox = d.createElement('div');

        sec.append(toolRow, filterBar, mktEmptyBox, mktListBox);
      }

      function renderMarketListOnly() {
        if (!mktListBox) return;
        var actIds = getActiveMarketIds(), endIds = getEndedMarketIds();
        var actDisp = C.marketStats.active >= 0 ? C.marketStats.active : actIds.length;

        mktPillAct.className = 'vp-chip' + (!showEndedMarket ? ' sel' : '');
        mktPillAct.textContent = '🟢 進行中 (' + actDisp + ')';
        mktPillEnd.className = 'vp-chip' + (showEndedMarket ? ' sel' : '');
        mktPillEnd.textContent = '⚪ 已結束預覽 (' + endIds.length + ')';

        var targetIds = (showEndedMarket ? endIds : actIds).filter(function(id) {
          return !filterKw || (C.marketMap[id].nm || '').toLowerCase().indexOf(filterKw) !== -1 || id.indexOf(filterKw) !== -1;
        });

        var sig = [
          showEndedMarket ? 1 : 0, C.marketStats.syncing ? 1 : 0, C.marketStats.synced ? 1 : 0,
          actDisp, endIds.length, filterKw,
          targetIds.map(function(id) {
            var it = C.marketMap[id], w = C.wl[id];
            return id + ':' + (it.ended ? 'E' : 'A') + ':' + it.price + ':' + (it.img || '') + ':' + (it.who || '') + ':' + (w ? (w.m + '_' + (w.auto !== false ? 1 : 0)) : '');
          }).join(',')
        ].join('|');

        if (sig === lastMktSig) return;
        lastMktSig = sig;

        if (targetIds.length === 0) {
          mktListBox.style.display = 'none';
          mktEmptyBox.style.display = 'block';
          if (C.marketStats.syncing && !C.marketStats.synced) {
            mktEmptyBox.innerHTML = '⏳ <b>正在秒速連線「競標市場」同步情報...</b>';
          } else if (!showEndedMarket && (C.marketStats.active === 0 || C.marketStats.synced)) {
            var capStr = C.cfg.maxSim >= 99 ? '不限' : (C.cfg.maxSim + '張');
            mktEmptyBox.innerHTML = '✅ <b>目前「進行中 (0)」｜同秒防抓包上限：' + capStr + '</b><br><span style="color:#94a3b8;">有新卡上架時將自動通知！可點上方<b>「⚪ 已結束預覽」</b>查看歷史標場，或至<b>「📡 情報」</b>查詢成交均價。</span>';
          } else {
            mktEmptyBox.innerHTML = '尚未抓到符合條件的競標商品。<br>請點右上角<b>「🔄 同步市場」</b>立即抓取！';
          }
          return;
        }

        mktEmptyBox.style.display = 'none';
        mktListBox.style.display = 'block';

        var keepMap = {};
        targetIds.forEach(function(id) { keepMap[id] = 1; });
        Object.keys(mktRows).forEach(function(id) {
          if (!keepMap[id]) { mktRows[id].row.remove(); delete mktRows[id]; }
        });

        targetIds.forEach(function(id, idx) {
          var it = C.marketMap[id], watched = C.wl[id], r = mktRows[id];
          if (!r) {
            var row = d.createElement('div'); row.className = 'vp-mcard';
            var left = d.createElement('div');
            left.style.cssText = 'display:flex;align-items:center;gap:10px;flex:1;overflow:hidden;cursor:pointer;';
            left.onclick = function() { C.stageNavigate('/auction/' + id); };
            var tb = C.createThumbBox(42);
            var tx = d.createElement('div'); tx.style.cssText = 'flex:1;min-width:0;';
            var nmEl = d.createElement('div'); nmEl.style.cssText = 'font-size:13px;font-weight:700;color:#fff;line-height:1.35;';
            var subEl = d.createElement('div'); subEl.style.cssText = 'font-size:11px;margin-top:2px;';
            tx.append(nmEl, subEl); left.append(tb.box, tx);

            var act = d.createElement('button');
            act.onclick = function(e) {
              e.stopPropagation();
              var curIt = C.marketMap[id];
              if (!curIt) return;
              if (curIt.ended) {
                C.stageNavigate('/auction/' + id);
                return;
              }
              C.openBidModal(id, curIt.nm, curIt.domImg || curIt.img, curIt.price);
            };
            row.append(left, act);
            r = mktRows[id] = { row: row, img: tb.img, nmEl: nmEl, subEl: subEl, act: act, imgOk: false };
          }

          if (r.nmEl.textContent !== it.nm) r.nmEl.textContent = it.nm;
          var cleanW = C.cleanWho(it.who);
          var subTxt = (it.price ? 'NT$ ' + C.fmtNum(it.price) + ' · ' : '') + '#' + id + (cleanW ? ' · ' + cleanW : (it.ended ? ' · 流標' : '')) + (it.ended ? ' (已結束)' : '');
          var subCol = it.ended ? '#94a3b8' : '#fbbf24';
          if (r.subEl.textContent !== subTxt) r.subEl.textContent = subTxt;
          if (r.subEl.style.color !== subCol) r.subEl.style.color = subCol;

          var actCls, actTxt;
          if (it.ended) {
            var isMeWon = Boolean(C.cfg.u && cleanW && cleanW.toLowerCase().indexOf(C.cfg.u.toLowerCase()) !== -1);
            actCls = 'vp-btn ' + (isMeWon ? 'vp-btn-green' : 'vp-btn-slate');
            actTxt = isMeWon ? '🏆 已得標 ▸' : (cleanW ? '🏁 已結標 ▸' : '⚪ 已流標 ▸');
          } else {
            actCls = 'vp-btn ' + (watched ? (watched.auto !== false ? 'vp-btn-green' : 'vp-btn-blue') : 'vp-btn-gold');
            actTxt = watched ? (watched.auto !== false ? ('✓ 頂 $' + C.fmtNum(watched.m)) : '👁️ 看盤中') : '⚡ 設頂標';
          }
          if (r.act.className !== actCls) r.act.className = actCls;
          if (r.act.textContent !== actTxt) r.act.textContent = actTxt;

          C.setThumbSrc(r.img, it.domImg || it.img, r);
          if (mktListBox.children[idx] !== r.row) mktListBox.insertBefore(r.row, mktListBox.children[idx] || null);
        });
      }

      // 建構「📡 情報」分頁介面
      function syncIntelPills() {
        if (!pPrice) return;
        pPrice.className = 'vp-chip' + (intelSub === 'price' ? ' sel' : ''); pPrice.textContent = '💰 行情查價';
        pFeed.className = 'vp-chip' + (intelSub === 'feed' ? ' sel' : ''); pFeed.textContent = '🔔 即時戰況';
        pRival.className = 'vp-chip' + (intelSub === 'rival' ? ' sel' : ''); pRival.textContent = '🕵️ 對手雷達';
      }

      function buildIntelTab(sec) {
        sec.innerHTML = '';
        var subBar = d.createElement('div');
        subBar.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;align-items:center;justify-content:space-between;';
        var pills = d.createElement('div'); pills.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;';
        pPrice = d.createElement('span');
        pFeed = d.createElement('span');
        pRival = d.createElement('span');

        pPrice.onclick = function() { intelSub = 'price'; syncIntelPills(); lastIntelSig = ''; renderIntelBody(); };
        pFeed.onclick = function() { intelSub = 'feed'; syncIntelPills(); lastIntelSig = ''; renderIntelBody(); };
        pRival.onclick = function() { intelSub = 'rival'; syncIntelPills(); lastIntelSig = ''; renderIntelBody(); };
        syncIntelPills();
        pills.append(pPrice, pFeed, pRival);

        var bSync = d.createElement('button');
        bSync.className = 'vp-btn vp-btn-gold';
        bSync.textContent = '🔄 更新情報';
        bSync.onclick = function() { syncMarketBg(true); };
        subBar.append(pills, bSync);

        intelContentBox = d.createElement('div');
        sec.append(subBar, intelContentBox);
      }

      function renderIntelBody() {
        if (!intelContentBox) return;
        var sig = [
          intelSub, intelKw, showUnsoldIntel ? 1 : 0,
          Object.keys(C.intelDB.items).length, C.intelDB.feed.length,
          Object.keys(C.intelDB.bidders).length, C.cfg.autoPatrol ? 1 : 0
        ].join('|');
        if (sig === lastIntelSig) return;
        lastIntelSig = sig;
        intelContentBox.innerHTML = '';

        if (intelSub === 'price') {
          var sInp = d.createElement('input');
          sInp.className = 'vp-inp';
          sInp.style.cssText = 'padding:8px 10px;font-size:13px;font-weight:600;color:#fff;margin-bottom:6px;';
          sInp.placeholder = '🔍 輸入卡名或買家查真實成交行情（如：皮卡丘、PSA10、30週年）...';
          sInp.value = intelKw;

          var qTags = d.createElement('div'); qTags.className = 'vp-chips'; qTags.style.marginBottom = '8px';
          ['全部', 'PSA10', '皮卡丘', '30週年', '噴火龍', '耿鬼', '暴鯉龍'].forEach(function(tg) {
            var kwVal = tg === '全部' ? '' : tg;
            var c = d.createElement('span');
            c.className = 'vp-chip' + (intelKw === kwVal ? ' sel' : '');
            c.style.fontSize = '11px';
            c.textContent = tg;
            c.onclick = function() { intelKw = kwVal; lastIntelSig = ''; renderIntelBody(); };
            qTags.appendChild(c);
          });

          var unsoldChip = d.createElement('span');
          unsoldChip.className = 'vp-chip' + (showUnsoldIntel ? ' sel' : '');
          unsoldChip.style.fontSize = '11px';
          unsoldChip.onclick = function() { showUnsoldIntel = !showUnsoldIntel; lastIntelSig = ''; renderIntelBody(); };
          qTags.appendChild(unsoldChip);

          var resWrap = d.createElement('div');
          function updatePriceView() {
            resWrap.innerHTML = '';
            var st = C.calcPriceStats(intelKw, false, showUnsoldIntel);
            unsoldChip.textContent = (showUnsoldIntel ? '✓ 含流標(' : '⚪ 顯示流標(') + st.unsoldCount + ')';

            var isBoxQuery = /盒/.test(intelKw || '') || (/30週年/.test(intelKw || '') && !/PSA|皮卡丘|噴火龍|耿鬼|暴鯉龍|卡/.test(intelKw || ''));
            var unitLabel = isBoxQuery ? '盒' : '張';
            var statBar = d.createElement('div'); statBar.className = 'vp-statbar';
            statBar.innerHTML =
              '<div>平台平均成交價<div class="vp-mval" style="color:#4ade80;">NT$' + C.fmtNum(st.avg) + '</div></div>' +
              '<div>鞋店平均成交價<div class="vp-mval" id="vp-snkr-avg">讀取中…</div></div>' +
              '<div>平台單' + unitLabel + '最低 ~ 最高<div class="vp-mval" style="font-size:11px;color:#38bdf8;">$' + C.fmtNum(st.min) + ' ~ $' + C.fmtNum(st.max) + '</div></div>';
            var genericQuery = !intelKw || /^(PSA\s*10|PSA10|全部)$/i.test(intelKw.trim());
            if (genericQuery) {
              var labels = statBar.querySelectorAll('div');
              // PSA10 每張卡價值不同，平均無意義：改顯示中位數與分布。
              statBar.innerHTML =
                '<div>真實成交樣本<div class="vp-mval" style="color:#4ade80;">' + st.count + ' 筆</div></div>' +
                '<div>同卡分組<div class="vp-mval">見下方</div></div>' +
                '<div>成交最低 ~ 最高<div class="vp-mval" style="font-size:11px;color:#38bdf8;">$' + C.fmtNum(st.min) + ' ~ $' + C.fmtNum(st.max) + '</div></div>';
            }
            resWrap.appendChild(statBar);
            if (intelKw && !/^(PSA\s*10|PSA10|全部)$/i.test(intelKw.trim()) && C.fetchSnkrdunkAvg) {
              var snkrBox = d.createElement('div');
              snkrBox.style.cssText = 'background:#111827;border:1px solid #f59e0b;border-radius:8px;padding:8px;margin-bottom:8px;font-size:11.5px;color:#fde68a;';
              snkrBox.textContent = '👟 正在讀取 SNKRDUNK 鞋店成交/掛牌均價…';
              resWrap.appendChild(snkrBox);
              var snkrReqId = (window.__vpSnkrReqId = (window.__vpSnkrReqId || 0) + 1); C.fetchSnkrdunkAvg(intelKw).then(function(sn) { if (snkrReqId !== window.__vpSnkrReqId) return;
                if (!sn) { snkrBox.textContent = '👟 SNKRDUNK 暫無報價，請點下方連結人工核對圖片與數量。'; var ae = statBar.querySelector('#vp-snkr-avg'); if (ae) ae.textContent = '暫無報價'; return; }
                snkrBox.innerHTML = '👟 SNKRDUNK 鞋店均價：<b>NT$' + C.fmtNum(sn.avgTwd) + '</b>（¥' + C.fmtNum(sn.avgJpy) + ' · 樣本 ' + sn.count + ' · ¥' + C.fmtNum(sn.minJpy) + '～¥' + C.fmtNum(sn.maxJpy) + '）<br><span style="color:#94a3b8;">與平台平均成交價分開顯示；鞋店以英文／日文關鍵字查詢，下單前仍須核對圖片卡名與盒數。</span>';
                var avgEl = statBar.querySelector('#vp-snkr-avg');
                if (avgEl) avgEl.textContent = 'NT$' + C.fmtNum(sn.avgTwd);
              }).catch(function() { if (snkrReqId !== window.__vpSnkrReqId) return;
                snkrBox.textContent = '👟 SNKRDUNK 直接讀取受瀏覽器跨站限制，請點下方 SNKRDUNK 連結核對；目前先顯示平台單盒均價。';
              });
            }
            var verifyBox = d.createElement('div');
            verifyBox.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:8px;padding:8px;margin-bottom:8px;font-size:11px;color:#cbd5e1;line-height:1.55;';
            verifyBox.innerHTML = '🔎 價格校驗：查詢數量 <b style="color:#fbbf24;">' + (st.queryQuantity || 1) + ' ' + unitLabel + '</b>，已用單' + unitLabel + '價計算，避免 3 ' + unitLabel + '誤認 1 ' + unitLabel + '。合理區間 P25～P75：NT$' + C.fmtNum(st.p25 || st.min) + '～NT$' + C.fmtNum(st.p75 || st.max) + (st.count < 3 ? ' · 樣本偏少，僅供參考' : '') + '。請先核對圖片卡名與數量，再看外部成交價。';
            var linkRow = d.createElement('div');
            linkRow.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-top:6px;';
            [['WL 圖鑑', st.verify.links.wl], ['SNKRDUNK', st.verify.links.snkrdunk], ['Collectr', st.verify.links.collectr]].forEach(function(pair) {
              var a = d.createElement('a');
              a.href = pair[1]; a.target = '_blank'; a.rel = 'noopener noreferrer';
              a.className = 'vp-btn vp-btn-blue'; a.textContent = pair[0];
              linkRow.appendChild(a);
            });
            verifyBox.appendChild(linkRow);
            resWrap.appendChild(verifyBox);

            if (st.list.length === 0) {
              var emp = d.createElement('div');
              emp.style.cssText = 'text-align:center;padding:20px 10px;color:#94a3b8;font-size:12px;line-height:1.6;background:#161f33;border-radius:8px;';
              emp.innerHTML = C.marketStats.syncing
                ? '⏳ 正在背景同步歷史成交紀錄...'
                : ('查無「' + (intelKw || '全部') + '」的真實成交紀錄' + (st.unsoldCount > 0 ? '<br>（另有 ' + st.unsoldCount + ' 筆流標未售，可點上方「⚪ 顯示流標」查看起標價）' : '，請換個關鍵字或點右上「🔄 更新情報」'));
              resWrap.appendChild(emp);
              return;
            }

            var groups = {};
            st.list.forEach(function(it) {
              if (!C.cleanWho(it.who)) return;
              var key = String(it.nm || '').replace(/\s+/g, ' ').trim();
              if (!groups[key]) groups[key] = [];
              groups[key].push(it.unitP || it.p);
            });
            Object.keys(groups).filter(function(k) { return groups[k].length >= 2; }).slice(0, 20).forEach(function(k) {
              var arr = groups[k].slice().sort(function(a, b) { return a - b; });
              var med = arr[Math.floor(arr.length / 2)]; arr = arr.filter(function(v) { return v >= med / 5 && v <= med * 5; });
              var grow = d.createElement('div');
              grow.style.cssText = 'background:#0f172a;border:1px solid #334155;border-radius:8px;padding:8px;margin-bottom:6px;font-size:11.5px;color:#e2e8f0;';
              grow.innerHTML = '🃏 同卡行情：<b>' + k + '</b><br>樣本 ' + arr.length + ' 筆 · 中位 NT$' + C.fmtNum(med) + ' · NT$' + C.fmtNum(arr[0]) + '～NT$' + C.fmtNum(arr[arr.length - 1]);
              resWrap.appendChild(grow);
            });

            st.list.slice(0, 50).forEach(function(it) {
              var mIt = C.marketMap[it.id] || {};
              var bestImg = mIt.domImg || it.img || mIt.img || '';
              var soldWho = C.cleanWho(it.who);

              var row = d.createElement('div'); row.className = 'vp-mcard';
              row.style.cursor = 'pointer';
              row.onclick = function() { C.stageNavigate('/auction/' + it.id); };

              var left = d.createElement('div');
              left.style.cssText = 'display:flex;align-items:center;gap:10px;flex:1;overflow:hidden;min-width:0;';
              var tb = C.createThumbBox(40);
              C.setThumbSrc(tb.img, bestImg, null);

              var tx = d.createElement('div');
              tx.style.cssText = 'flex:1;min-width:0;';
              var isMeWon = Boolean(C.cfg.u && soldWho && soldWho.toLowerCase().indexOf(C.cfg.u.toLowerCase()) !== -1);
              tx.innerHTML =
                '<div style="font-size:12px;font-weight:700;color:#fff;line-height:1.35;">' + it.nm + '</div>' +
                '<div style="font-size:11px;color:#94a3b8;margin-top:2px;">#' + it.id + ' · ' +
                (soldWho
                  ? ('得標: <b style="color:' + (isMeWon ? '#38bdf8' : '#cbd5e1') + ';">' + soldWho + (isMeWon ? '(你)' : '') + '</b>')
                  : '<span style="color:#f87171;">無人出價流標（不計入均價）</span>') + '</div>';

              left.append(tb.box, tx);

              var right = d.createElement('div');
              right.style.cssText = 'text-align:right;flex-shrink:0;';
              right.innerHTML =
                '<div style="font-size:13px;font-weight:800;color:' + (soldWho ? '#fbbf24' : '#64748b') + ';">NT$' + C.fmtNum(it.p) + '</div>' +
                 '<div style="font-size:10px;font-weight:700;color:' + (soldWho ? '#10b981' : '#94a3b8') + ';margin-top:2px;">' + (soldWho ? '✓ 實價成交' : '⚪ 流標價') + ((it.qty || C.parseQuantity(it.nm)) > 1 ? (' · ' + (it.qty || C.parseQuantity(it.nm)) + '盒 · 單盒NT$' + C.fmtNum(it.unitP || Math.round(it.p / (it.qty || C.parseQuantity(it.nm))))) : '') + '</div>';

              row.append(left, right);
              resWrap.appendChild(row);
            });
          }

          var priceDebounce = 0; sInp.oninput = function() { intelKw = sInp.value; clearTimeout(priceDebounce); priceDebounce = setTimeout(updatePriceView, 250); };
          intelContentBox.append(sInp, qTags, resWrap);
          updatePriceView();
        } else if (intelSub === 'feed') {
          var pBtn = d.createElement('button');
          pBtn.className = 'vp-btn ' + (C.cfg.autoPatrol ? 'vp-btn-green' : 'vp-btn-slate');
          pBtn.style.cssText = 'width:100%;padding:9px;margin-bottom:8px;';
          pBtn.textContent = C.cfg.autoPatrol
            ? ('🛰️ 背景自動巡邏新開標：開啟中' + (C.cfg.quietSnipe ? '（結標前45秒自動靜默）' : ''))
            : '🛰️ 背景自動巡邏新開標：已關閉（點此開啟）';
          pBtn.onclick = function() { C.cfg.autoPatrol = !C.cfg.autoPatrol; C.saveCfg(); lastIntelSig = ''; renderIntelBody(); };
          intelContentBox.appendChild(pBtn);

          if (C.intelDB.feed.length === 0) {
            var empF = d.createElement('div');
            empF.style.cssText = 'text-align:center;padding:22px 12px;color:#94a3b8;font-size:12px;line-height:1.6;background:#161f33;border-radius:8px;';
            empF.innerHTML = '目前尚無即時異動紀錄。<br>當監控卡片有人出價、壓秒偷襲或平台有<b>新卡上架開標</b>時，會自動即時顯示於此！';
            intelContentBox.appendChild(empF);
            return;
          }
          C.intelDB.feed.forEach(function(f) {
            var row = d.createElement('div'); row.className = 'vp-mcard';
            var col = f.type === 'SNIPE' ? '#f87171' : (f.type === 'NEW' ? '#fbbf24' : (f.type === 'MY' ? '#4ade80' : '#e2e8f0'));
            var left = d.createElement('div'); left.style.cssText = 'font-size:12px;line-height:1.45;flex:1;';
            left.innerHTML = '<span style="color:#64748b;font-family:monospace;margin-right:6px;">[' + f.t + ']</span><span style="color:' + col + ';font-weight:700;">' + f.msg + '</span>';
            row.appendChild(left);
            if (f.id) {
              var mIt = C.marketMap[f.id], iIt = C.intelDB.items[f.id];
              var isEndFeed = Boolean(
                (C.isAuctionEnded && C.isAuctionEnded(f.id)) ||
                (mIt && mIt.ended) ||
                (!mIt && iIt && iIt.ended) ||
                /結標紀錄|恭喜得標|流標未售/.test(f.msg || '')
              );
              var watched = C.wl[f.id];
              var bGo = d.createElement('button');
              if (isEndFeed) {
                bGo.className = 'vp-btn vp-btn-slate';
                bGo.textContent = '🏁 已結標 ▸';
                bGo.onclick = function() { C.stageNavigate('/auction/' + f.id); };
              } else {
                bGo.className = 'vp-btn ' + (watched ? 'vp-btn-green' : 'vp-btn-gold');
                bGo.textContent = watched ? ('✓ 頂 $' + C.fmtNum(watched.m)) : '⚡ 設頂標';
                bGo.onclick = function() {
                  var ref = mIt || iIt || {};
                  C.openBidModal(f.id, ref.nm || '', ref.domImg || ref.img || '', ref.price || ref.p || 0);
                };
              }
              row.appendChild(bGo);
            }
            intelContentBox.appendChild(row);
          });
        } else if (intelSub === 'rival') {
          var list = Object.keys(C.intelDB.bidders).map(function(k) { return C.intelDB.bidders[k]; }).filter(function(b) {
            return b && C.cleanWho(b.name);
          }).sort(function(a, b) {
            return (b.snipes * 5 + b.wins * 2 + b.bids) - (a.snipes * 5 + a.wins * 2 + a.bids) || (b.maxP - a.maxP);
          });
          if (list.length === 0) {
            var empR = d.createElement('div');
            empR.style.cssText = 'text-align:center;padding:22px 12px;color:#94a3b8;font-size:12px;line-height:1.6;background:#161f33;border-radius:8px;';
            empR.innerHTML = '尚無對手出價統計。<br>隨著你監控標場與同步已結束商品，系統將自動建立真實買家出手金額與<b>壓秒慣犯</b>檔案！';
            intelContentBox.appendChild(empR);
            return;
          }
          list.slice(0, 50).forEach(function(b) {
            var row = d.createElement('div'); row.className = 'vp-mcard';
            row.style.cursor = 'pointer';
            row.onclick = function() {
              intelKw = b.name; intelSub = 'price'; syncIntelPills(); lastIntelSig = ''; renderIntelBody();
            };
            var tags = '';
            if (b.snipes > 0) tags += '<span class="vp-tag" style="background:#dc2626;color:#fff;">⚡壓秒慣犯(' + b.snipes + ')</span>';
            if (b.maxP >= 10000) tags += '<span class="vp-tag" style="background:#f59e0b;color:#000;">🐋大戶</span>';
            if (b.wins >= 3) tags += '<span class="vp-tag" style="background:#2563eb;color:#fff;">🏆常勝(' + b.wins + '標)</span>';
            var info = d.createElement('div'); info.style.cssText = 'flex:1;min-width:0;';
            info.innerHTML =
              '<div style="font-size:13px;font-weight:800;color:#fff;">' + b.name + tags + '</div>' +
              '<div style="font-size:11px;color:#94a3b8;margin-top:3px;">最高出手 <b style="color:#fbbf24;">$' + C.fmtNum(b.maxP) + '</b> · 得標 ' + b.wins + ' 次' + (b.lastNm ? ' · 近期: ' + b.lastNm : '') + '</div>';
            var bCheck = d.createElement('span');
            bCheck.style.cssText = 'font-size:11px;color:#38bdf8;font-weight:700;flex-shrink:0;';
            bCheck.textContent = '查戰績 ▸';
            row.append(info, bCheck);
            intelContentBox.appendChild(row);
          });
        }
      }

      // 掛載分頁至 VP_CORE 主面板
      tabMarketObj = C.registerTab('market', '🔥 市場(0)', 20, buildMarketTab, function() {
        try {
          var stg = C.getStageIframe();
          if (stg && stg.contentDocument) scanStageDoc(stg.contentDocument);
        } catch (e) {}
        lastMktSig = '';
        renderMarketListOnly();
        if (!C.marketStats.synced && !C.marketStats.syncing) syncMarketBg(false);
      });

      tabIntelObj = C.registerTab('intel', '📡 情報(0)', 30, buildIntelTab, function() {
        syncIntelPills();
        lastIntelSig = '';
        renderIntelBody();
        if (!C.marketStats.synced && !C.marketStats.syncing) syncMarketBg(false);
      });

      // 綁定核心事件連動
      C.on('wlChange', function() {
        lastMktSig = '';
        lastIntelSig = '';
        scheduleRefresh();
        try {
          var stg = C.getStageIframe();
          if (stg && stg.contentDocument) decoratePageCards(stg.contentDocument);
        } catch (e) {}
      });

      C.on('intelChange', function() {
        lastIntelSig = '';
        scheduleRefresh();
      });

      C.on('marketChange', function() {
        lastMktSig = '';
        scheduleRefresh();
        scheduleStageScan(150);
      });

      C.on('stageLoad', function(stg) {
        try {
          if (stg && stg.contentWindow) hookAuctionNet(stg.contentWindow);
          if (stg && stg.contentDocument) {
            bindStageMarketObserver(stg.contentDocument);
            scanStageDoc(stg.contentDocument);
            setTimeout(function() { if (stg.contentDocument) scanStageDoc(stg.contentDocument); }, 650);
            setTimeout(function() { if (stg.contentDocument) scanStageDoc(stg.contentDocument); }, 1500);
          }
        } catch (e) {}
      });

      hookAuctionNet(window);
      try {
        var initStg = C.getStageIframe();
        if (initStg && initStg.contentWindow) hookAuctionNet(initStg.contentWindow);
        if (initStg && initStg.contentDocument) {
          bindStageMarketObserver(initStg.contentDocument);
          scanStageDoc(initStg.contentDocument);
        }
      } catch (e) {}

      // 輔助巡檢：確保單頁式路由切換與剛結標卡片狀態即時更新
      var lastStagePath = '';
      setInterval(function() {
        try {
          var stg = C.getStageIframe();
          if (!stg) return;
          if (stg.contentWindow) hookAuctionNet(stg.contentWindow);
          var sDoc = stg.contentDocument;
          if (!sDoc) return;
          bindStageMarketObserver(sDoc);
          var p = (stg.contentWindow && stg.contentWindow.location && stg.contentWindow.location.pathname) || '/';
          if (p !== lastStagePath) {
            lastStagePath = p;
            scanStageDoc(sDoc);
          } else if (isAuctionListingPath(p) && C.isMini()) {
            scanStageDoc(sDoc);
          }
        } catch (e) {}
      }, 1500);

      // 每 45 秒背景巡邏新開標（進入壓秒前 45 秒自動靜默）
      patrolTimer = setInterval(function() {
        if (C.cfg.autoPatrol && !C.marketStats.syncing && !C.isQuietSnipe()) {
          syncMarketBg(false);
        }
      }, 45000);

      updateTabBadges();
      syncMarketBg(false);

      if (Object.keys(C.wl).length === 0) {
        C.switchTab('market');
      }
    }

    if (window.VP_CORE) {
      initWithCore();
    } else {
      window.addEventListener('vp-core-ready', initWithCore, { once: true });
      var waitTicks = 0;
      var wt = setInterval(function() {
        if (window.VP_CORE || ++waitTicks > 40) {
          clearInterval(wt);
          if (window.VP_CORE) initWithCore();
        }
      }, 250);
    }
  }

  if (window.wrappedJSObject && !window.__vpMktPage62) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpMktPage62=1;(' + VP_MARKET_INTEL_BOOT.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpMktPage62 === 1) return;
    } catch (e) {}
  }
  VP_MARKET_INTEL_BOOT();
})();

  } catch (e) { console.error('[VP 2_market_intel.js]', e); }

  try {
// ==UserScript==
// @name         CARDSVIZLATI PRO 模組3：快速抽卡與轉盤助手 v6.0 (App WebView + VM 雙棲輕量版)
// @namespace    https://cards.vizlati.com/
// @version      6.0
// @description  移除120ms全頁重排掃描、按需局部偵測首頁卡池、秒抽簽到免費池與免費轉盤、跨模組抽卡紀錄即時直通橋接
// @match        https://cards.vizlati.com/*
// @run-at       document-end
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
  'use strict';
  if (window.top !== window.self) return;

  function VP_FASTDRAW_BOOT() {
    if (!document.body || !document.head) {
      document.addEventListener('DOMContentLoaded', VP_FASTDRAW_BOOT, { once: true });
      return;
    }
    if ((window.__vpFastDrawVer || 0) >= 6.0) return;
    window.__vpFastDrawVer = 6.0;

    var d = document, ls = localStorage;
    var TPL_KEY = 'vp_fd_gacha_tpl_v1';
    var SPIN_TPL_KEY = 'vp_fd_spin_tpl_v1';
    var BRIDGE_KEY = 'vp_fd_drawn_bridge';

    var st = {
      running: false,
      syncingCnt: false,
      suppressModal: false,
      packId: 1380001,
      freeRem: -1,
      spinRem: 0,
      statusTxt: '',
      results: [],
      panelOpen: false
    };

    var learnWaiter = null, fabEl = null, popEl = null, modalCloseTimer = 0;

    function sleep(ms) {
      return new Promise(function(res) { setTimeout(res, ms); });
    }

    function getStageIframe() {
      if (window.VP_CORE && typeof window.VP_CORE.getStageIframe === 'function') {
        return window.VP_CORE.getStageIframe();
      }
      return d.getElementById('vp-stage-persist');
    }

    function getStageWin() {
      var ifr = getStageIframe();
      return (ifr && ifr.contentWindow) ? ifr.contentWindow : window;
    }

    function getStageDoc() {
      var ifr = getStageIframe();
      return (ifr && ifr.contentDocument) ? ifr.contentDocument : d;
    }

    function isQuietSnipeNow() {
      return Boolean(window.VP_CORE && typeof window.VP_CORE.isQuietSnipe === 'function' && window.VP_CORE.isQuietSnipe());
    }

    function showToast(msg, bg) {
      if (window.VP_CORE && typeof window.VP_CORE.showToast === 'function') {
        window.VP_CORE.showToast(msg, bg);
        return;
      }
      var t = d.querySelector('#vp-ui-wrap .vp-toast') || d.getElementById('vp-fd-toast');
      if (!t && d.body) {
        t = d.createElement('div');
        t.id = 'vp-fd-toast';
        t.style.cssText = 'position:fixed;bottom:76px;left:50%;transform:translateX(-50%);z-index:1000005;color:#fff;padding:8px 16px;border-radius:99px;font-size:13px;font-weight:700;box-shadow:0 4px 14px rgba(0,0,0,.65);pointer-events:none;transition:opacity .25s;white-space:nowrap;';
        d.body.appendChild(t);
      }
      if (!t) return;
      t.textContent = msg;
      t.style.background = bg || '#059669';
      t.style.opacity = '1';
      clearTimeout(t.__fdTimer);
      t.__fdTimer = setTimeout(function() { t.style.opacity = '0'; }, 2800);
    }

    function unwrapTrpc(entry) {
      if (!entry || typeof entry !== 'object') return entry;
      if (entry.error) return { __err: entry.error };
      var d0 = (entry.result && entry.result.data !== undefined) ? entry.result.data : entry;
      return (d0 && typeof d0 === 'object' && d0.json !== undefined) ? d0.json : d0;
    }

    function extractErrorMsg(raw) {
      try {
        var item = Array.isArray(raw) ? raw[0] : raw;
        if (item && item.error) return String((item.error.json || item.error).message || '次數不足或伺服器拒絕');
      } catch (e) {}
      return '';
    }

    function extractCardsFromResp(node, out, rawOut, depth) {
      if (!node || typeof node !== 'object' || (depth || 0) > 6) return;
      if (Array.isArray(node)) {
        for (var i = 0; i < node.length; i++) extractCardsFromResp(node[i], out, rawOut, (depth || 0) + 1);
        return;
      }
      if (typeof node.drawsRemaining === 'number') st.freeRem = Math.max(0, node.drawsRemaining);
      if (typeof node.remainingDraws === 'number') st.freeRem = Math.max(0, node.remainingDraws);

      var nm = node.cardName || node.rewardName || (
        (node.cardRarity !== undefined || node.psaGrade !== undefined || node.gachaCardId !== undefined || node.cardType !== undefined)
          ? (node.name || node.title)
          : ''
      );
      if (nm && typeof nm === 'string') {
        var psa = (node.psaGrade !== undefined && node.psaGrade !== null && String(node.psaGrade) !== '' && String(node.psaGrade) !== '0')
          ? ('PSA ' + node.psaGrade)
          : '';
        var rarity = String(node.cardRarity || node.rarity || node.cardType || '').trim();
        var trimNm = nm.trim();
        var isCommon = !psa && (/^(隨機普卡|普卡|一般普卡|普通卡|隨機普通卡)$|再接再厲|銘謝惠顧/i.test(trimNm));
        out.push({ nm: trimNm, tag: psa || rarity || '裸卡', isHit: !isCommon, id: node.id || '' });
        if (rawOut) rawOut.push(node);
        return;
      }
      Object.keys(node).forEach(function(k) {
        if (node[k] && typeof node[k] === 'object') extractCardsFromResp(node[k], out, rawOut, (depth || 0) + 1);
      });
    }

    // 雙通道即時橋接：寫入 localStorage 並派發 CustomEvent 給模組4（折價券與抽卡紀錄庫）
    function emitDrawnCards(rawNodes) {
      if (!rawNodes || !rawNodes.length) return;
      var nonce = Date.now() + '_' + Math.random().toString(36).slice(2, 10);
      var payload = { ts: Date.now(), nonce: nonce, cards: rawNodes };
      try {
        ls.setItem(BRIDGE_KEY, JSON.stringify(payload));
      } catch (e) {}
      try {
        window.dispatchEvent(new CustomEvent('vp-fd-drawn', { detail: JSON.stringify(payload) }));
      } catch (e) {}
    }

    function notifyCouponModuleSync() {
      try { ls.setItem('vp_fd_sync_ping', String(Date.now())); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('vp-fd-sync-now')); } catch (e) {}
    }

    function parseGetCountsJson(u, j) {
      var m = String(u || '').match(/\/api\/trpc\/([^?]+)/);
      var procs = (m ? m[1] : '').split(',');
      var arr = Array.isArray(j) ? j : [j];
      var changed = false;
      procs.forEach(function(pn, idx) {
        var pay = unwrapTrpc(arr[idx]);
        if (!pay || pay.__err) return;
        if (/gacha\.getUserFreeDraws/i.test(pn) && Array.isArray(pay)) {
          if (pay.length === 0) st.freeRem = 0;
          else {
            st.packId = pay[0].packId || st.packId;
            st.freeRem = Math.max(0, parseInt(pay[0].drawsRemaining ?? 0, 10) || 0);
          }
          changed = true;
        } else if (/spin\.getChances/i.test(pn)) {
          var ipRem = Math.min(Number(pay.ipDailyRemaining ?? 99), Number(pay.ipHourlyRemaining ?? 99));
          if (pay.remainingChances != null && isFinite(Number(pay.remainingChances))) st.spinRem = Math.max(0, Number(pay.remainingChances)); st.spinIpRem = ipRem;
          changed = true;
        }
      });
      if (changed) renderAllUI();
    }

    // 輕量攔截抽卡與轉盤路由（僅處理 gacha / spin，不碰其他請求）
    function hookTargetWin(win) {
      if (!win || !win.fetch) return;
      try {
        if (win.__vpFdHook60) return;
        win.__vpFdHook60 = true;
        var origF = win.fetch.bind(win);
        win.fetch = function() {
          var a0 = arguments[0], a1 = arguments[1];
          var u = typeof a0 === 'string' ? a0 : (a0 && a0.url ? String(a0.url) : '');
          var p = origF.apply(win, arguments);

          if (!u || !/\/api\/trpc\/.*(gacha|spin)/i.test(u)) return p;

          var method = String((a1 && a1.method) || (a0 && a0.method) || 'GET').toUpperCase();
          var bodyStr = (a1 && typeof a1.body === 'string') ? a1.body : '';

          if (method === 'GET' && /gacha\.getUserFreeDraws|spin\.getChances/i.test(u)) {
            p.then(function(r) {
              if (r && r.ok) r.clone().json().then(function(j) { parseGetCountsJson(u, j); }).catch(function() {});
            }).catch(function() {});
          } else if (method === 'POST' && /gacha\./i.test(u) && !/checkin|checkCheckin/i.test(u)) {
            var saveTpl = function(bTxt) {
              var tpl = { url: u.replace(location.origin, ''), body: bTxt || '' };
              try { ls.setItem(TPL_KEY, JSON.stringify(tpl)); } catch (e) {}
              return tpl;
            };
            if (!bodyStr && a0 && typeof a0.clone === 'function') {
              a0.clone().text().then(function(t) { bodyStr = t; saveTpl(t); }).catch(function() {});
            } else {
              saveTpl(bodyStr);
            }
            p.then(function(r) {
              if (!r) return;
              r.clone().json().then(function(j) {
                if (learnWaiter) {
                  var cb = learnWaiter;
                  learnWaiter = null;
                  cb({ tpl: saveTpl(bodyStr), resp: j });
                } else if (!st.running) {
                  // 使用者手動單抽時同步更新剩餘次數
                  var tmpOut = [], tmpRaw = [];
                  extractCardsFromResp(unwrapTrpc(Array.isArray(j) ? j[0] : j), tmpOut, tmpRaw, 0);
                  if (tmpOut.length > 0 && st.freeRem > 0) st.freeRem = Math.max(0, st.freeRem - tmpOut.length);
                  renderAllUI();
                }
              }).catch(function() {});
            }).catch(function() {});
          } else if (method === 'POST' && /spin\.useSpin/i.test(u)) {
            try { ls.setItem(SPIN_TPL_KEY, JSON.stringify({ url: u.replace(location.origin, ''), body: bodyStr || '' })); } catch (e) {}
            if (!st.running && st.spinRem > 0) {
              st.spinRem = Math.max(0, st.spinRem - 1);
              renderAllUI();
            }
          }
          return p;
        };
      } catch (e) {}
    }

    // 直連無快取讀取免費抽卡與轉盤剩餘次數
    function syncCountsFast(isManual) {
      if (st.syncingCnt && !isManual) return Promise.resolve();
      if (!isManual && isQuietSnipeNow()) return Promise.resolve();
      st.syncingCnt = true;
      renderAllUI();

      var uArg = { json: null, meta: { values: ['undefined'] } };
      var url = '/api/trpc/gacha.getUserFreeDraws,spin.getChances?batch=1&input=' + encodeURIComponent(JSON.stringify({ "0": uArg, "1": uArg }));
      var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tid = ctrl ? setTimeout(function() { try { ctrl.abort(); } catch (e) {} }, 6000) : 0;

      return fetch(url, {
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache', 'Pragma': 'no-cache' },
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function(r) {
          if (tid) clearTimeout(tid);
          if (!r.ok) throw new Error('HTTP');
          return r.json();
        })
        .then(function(j) {
          var arr = Array.isArray(j) ? j : [j];
          var fPay = unwrapTrpc(arr[0]), sPay = unwrapTrpc(arr[1]);
          if (Array.isArray(fPay)) {
            if (fPay.length === 0) st.freeRem = 0;
            else {
              st.packId = fPay[0].packId || st.packId;
              st.freeRem = Math.max(0, parseInt(fPay[0].drawsRemaining ?? 0, 10) || 0);
            }
          }
          if (sPay && !sPay.__err) {
            var ipRem = Math.min(Number(sPay.ipDailyRemaining ?? 99), Number(sPay.ipHourlyRemaining ?? 99));
            if (sPay.remainingChances != null && isFinite(Number(sPay.remainingChances))) st.spinRem = Math.max(0, Number(sPay.remainingChances)); st.spinIpRem = ipRem;
          }
          try {
            var bodyTxt = (document.body && document.body.innerText) || '';
            var dm = bodyTxt.match(/轉盤機會\s*(\d+)\s*次/);
            if (dm) st.spinRem = Math.max(st.spinRem, parseInt(dm[1], 10) || 0);
          } catch (e) {}
          if (isManual) showToast('✅ 已刷新！免費抽 ' + Math.max(0, st.freeRem) + ' 次 ｜ 轉盤 ' + st.spinRem + ' 次');
        })
        .catch(function() {
          if (tid) clearTimeout(tid);
          if (isManual) showToast('⚠️ 讀取次數逾時，請再試一次', '#d97706');
        })
        .finally(function() {
          st.syncingCnt = false;
          renderAllUI();
        });
    }

    // 使用 textContent 不觸發頁面重排（僅在連抽進行期間啟動短暫抑制）
    function closeDrawModalInDoc(doc) {
      if (!doc || !doc.body) return;
      try {
        var dialogs = doc.querySelectorAll('[role="dialog"], .fixed');
        var scopeList = dialogs.length > 0 ? Array.from(dialogs) : [doc.body];
        for (var i = 0; i < scopeList.length; i++) {
          var sc = scopeList[i];
          if (sc.id === 'vp-ui-wrap' || sc.id === 'vp-fd-root') continue;
          var txt = sc.textContent || '';
          if (!/抽卡結果|撕開卡包|向右滑動/.test(txt)) continue;
          var btns = Array.from(sc.querySelectorAll('button, [role="button"]'));
          var closeBtn = btns.find(function(b) {
            if (b.closest('.vp-root') || b.closest('#vp-fd-root') || b.closest('#vp-fd-inline')) return false;
            var t = (b.textContent || '').replace(/\s+/g, ' ').trim();
            if (/再抽|抽\s*\d|免費抽|購買|儲值|前往|分享|聊聊|轉盤/.test(t)) return false;
            return /關閉|收下卡牌|收下|返回/.test(t) || t === '×' || t === '✕' || t === 'X';
          });
          if (closeBtn) { closeBtn.click(); return; }
        }
      } catch (e) {}
    }

    function setModalSuppressor(active) {
      st.suppressModal = Boolean(active);
      if (modalCloseTimer) { clearInterval(modalCloseTimer); modalCloseTimer = 0; }
      if (active) {
        modalCloseTimer = setInterval(function() {
          closeDrawModalInDoc(getStageDoc());
        }, 140);
      }
    }

    function isHomeStage(win) {
      try {
        var p = (win && win.location && win.location.pathname) || '/';
        return p === '/' || p === '';
      } catch (e) { return false; }
    }

    function findDraw1Button(doc) {
      if (!doc || !doc.body) return null;
      var btns = doc.querySelectorAll('button');
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        if (b.id === 'vp-fd-btn-all' || b.id === 'vp-fd-btn-one') continue;
        if (b.closest('.vp-root') || b.closest('#vp-fd-root') || b.closest('#vp-fd-inline')) continue;
        var t = (b.textContent || '').replace(/\s+/g, ' ').trim();
        if (/抽\s*1\s*次/.test(t)) return b;
      }
      return null;
    }

    function readDomFreeCountLight(containerEl) {
      if (!containerEl) return -1;
      var scope = containerEl.parentElement && containerEl.parentElement.parentElement
        ? containerEl.parentElement.parentElement
        : containerEl;
      var txt = scope.textContent || '';
      var m = txt.match(/(\d+)\s*次免費抽/) || txt.match(/免費\s*抽卡\s*[：:]\s*(\d+)\s*次/);
      return m ? parseInt(m[1], 10) : -1;
    }

    function updateDomFreeBadge(doc, newCnt) {
      if (!doc || !doc.body) return;
      var els = doc.querySelectorAll('div, span, p, button');
      for (var i = 0; i < els.length; i++) {
        var el = els[i];
        if (el.children.length <= 1 && !el.closest('.vp-root') && !el.closest('#vp-fd-inline')) {
          var tx = el.textContent || '';
          if (/^\s*(?:🎁\s*)?\d+\s*次免費抽\s*$/.test(tx)) {
            el.textContent = tx.replace(/\d+(\s*次免費抽)/, newCnt + '$1');
          } else if (/免費[\s\S]{0,4}抽卡\s*[：:]\s*\d+\s*次/.test(tx)) {
            el.textContent = tx.replace(/\d+(\s*次)/, newCnt + '$1');
          }
        }
      }
    }

    function adaptBodyPackId(rawBody, packId) {
      if (!rawBody) return JSON.stringify({ "0": { json: { packId: Number(packId) || 1380001, count: 1 } } });
      try {
        var obj = JSON.parse(rawBody);
        var j = (obj && obj["0"] && obj["0"].json) ? obj["0"].json : obj;
        if (j && typeof j === 'object') {
          if (j.packId !== undefined) j.packId = Number(packId) || j.packId;
          if (j.count !== undefined) j.count = 1;
        }
        return JSON.stringify(obj);
      } catch (e) { return rawBody; }
    }

    async function ensureFirstDrawButtonOnHome() {
      var sWin = getStageWin(), sDoc = getStageDoc();
      var btn1 = findDraw1Button(sDoc);
      if (btn1) return btn1;

      if (!isHomeStage(sWin)) {
        var ifr = getStageIframe();
        if (ifr) {
          st.statusTxt = '⚡ 首次對準封包，正在自動切回首頁卡池...';
          renderAllUI();
          ifr.src = '/';
          for (var w = 0; w < 15; w++) {
            await sleep(250);
            sDoc = getStageDoc();
            if (sDoc && sDoc.body && /抽獎卡池/.test(sDoc.body.textContent || '')) break;
          }
        }
      }

      sDoc = getStageDoc();
      if (sDoc && sDoc.body) {
        var hdr = Array.from(sDoc.querySelectorAll('h2,h3,div,span,button')).find(function(x) {
          return x.children.length <= 2 && /抽獎卡池/.test(x.textContent || '');
        });
        if (hdr) {
          hdr.click();
          await sleep(380);
        }
      }
      return findDraw1Button(getStageDoc());
    }

    async function runFastGacha(maxDrawsToRun) {
      if (st.running) return;
      st.running = true;
      st.results = [];
      st.statusTxt = '⚡ 正在無快取讀取免費次數...';
      renderAllUI();

      await syncCountsFast(false);

      var sDoc = getStageDoc();
      var btnCheck = isHomeStage(getStageWin()) ? findDraw1Button(sDoc) : null;
      var domCnt = btnCheck ? readDomFreeCountLight(btnCheck) : -1;
      var avail = st.freeRem >= 0 ? st.freeRem : domCnt;
      if (avail <= 0) {
        st.running = false;
        st.statusTxt = '⚠️ 目前剩餘 0 次免費抽（絕不動用付費點數）';
        renderAllUI();
        showToast('目前沒有剩餘免費抽卡次數！', '#d97706');
        return;
      }

      var targetTotal = Math.min(avail, maxDrawsToRun || avail);
      var completed = 0;
      var tpl = null;
      try { tpl = JSON.parse(ls.getItem(TPL_KEY) || 'null'); } catch (e) { tpl = null; }

      setModalSuppressor(true);

      try {
        if (!tpl || !tpl.url) {
          var btn1 = await ensureFirstDrawButtonOnHome();
          if (!btn1) throw new Error('首次對準請先展開首頁「抽獎卡池」再按一次！');

          sDoc = getStageDoc();
          hookTargetWin(getStageWin());
          st.statusTxt = '⚡ 正在對準並執行第 1 / ' + targetTotal + ' 抽...';
          renderAllUI();

          var learned = await new Promise(function(resolve) {
            learnWaiter = resolve;
            btn1.click();
            setTimeout(function() {
              if (learnWaiter) { learnWaiter = null; resolve(null); }
            }, 6000);
          });

          await sleep(70);
          closeDrawModalInDoc(getStageDoc());

          if (learned && learned.tpl) {
            tpl = learned.tpl;
            var err1 = extractErrorMsg(learned.resp);
            if (err1) throw new Error(err1);
            completed++;
            st.freeRem = Math.max(0, avail - completed);
            var raw1 = [];
            extractCardsFromResp(unwrapTrpc(Array.isArray(learned.resp) ? learned.resp[0] : learned.resp), st.results, raw1, 0);
            emitDrawnCards(raw1);
            renderAllUI();
          } else {
            throw new Error('未攔截到抽卡封包，請確認首頁「抽獎卡池」已展開後重試！');
          }
        }

        while (completed < targetTotal) {
          st.statusTxt = '🚀 極速連抽中：第 ' + (completed + 1) + ' / ' + targetTotal + ' 抽...';
          renderAllUI();

          if (completed > 0) await sleep(230 + Math.floor(Math.random() * 140));

          var resp = await fetch(tpl.url, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: adaptBodyPackId(tpl.body, st.packId)
          });

          if (!resp.ok) {
            if (resp.status === 404 || resp.status === 400) ls.removeItem(TPL_KEY);
            throw new Error('伺服器回應 HTTP ' + resp.status);
          }

          var rJson = await resp.json();
          var rErr = extractErrorMsg(rJson);
          if (rErr) { st.statusTxt = '🛑 已停火：' + rErr; break; }

          completed++;
          st.freeRem = Math.max(0, avail - completed);
          var rawBatch = [];
          extractCardsFromResp(unwrapTrpc(Array.isArray(rJson) ? rJson[0] : rJson), st.results, rawBatch, 0);
          emitDrawnCards(rawBatch);
          if (isHomeStage(getStageWin())) updateDomFreeBadge(getStageDoc(), st.freeRem);
          renderAllUI();
        }

        closeDrawModalInDoc(getStageDoc());
        if (isHomeStage(getStageWin())) updateDomFreeBadge(getStageDoc(), st.freeRem);
        var hitCnt = st.results.filter(function(x) { return x.isHit; }).length;
        st.statusTxt = '✅ 已秒速完成 ' + completed + ' 抽！（剩餘免費 ' + st.freeRem + ' 抽）';
        showToast(
          hitCnt > 0 ? ('🎉 恭喜出貨！完成 ' + completed + ' 抽，中 ' + hitCnt + ' 張特殊卡！') : ('✅ ' + completed + ' 次免費抽已瞬間抽完！'),
          hitCnt > 0 ? '#d97706' : '#059669'
        );
        if (hitCnt > 0 && window.VP_CORE && typeof window.VP_CORE.notifyNative === 'function') {
          window.VP_CORE.notifyNative('🎉 簽到免費池出貨通知！', '本次連抽共中 ' + hitCnt + ' 張特殊/PSA卡！', true);
        }
        syncCountsFast(false);
        notifyCouponModuleSync();
      } catch (err) {
        st.statusTxt = '⚠️ ' + (err && err.message ? err.message : '抽卡中斷');
        showToast(st.statusTxt, '#dc2626');
      } finally {
        setTimeout(function() {
          closeDrawModalInDoc(getStageDoc());
          setModalSuppressor(false);
        }, 380);
        st.running = false;
        renderAllUI();
      }
    }

    async function runFastSpinAll() {
      if (st.running) return;
      st.running = true;
      st.results = [];
      st.statusTxt = '⚡ 正在檢查免費轉盤次數...';
      renderAllUI();

      await syncCountsFast(false);
      if (st.spinRem > 0 && st.spinIpRem === 0) {
        st.running = false;
        st.statusTxt = '⏳ 本小時轉盤已達上限，剩餘 ' + st.spinRem + ' 次保留到下一小時';
        renderAllUI();
        showToast('⏳ 本小時已達上限，剩餘 ' + st.spinRem + ' 次保留', '#d97706');
        return;
      }
      if (st.spinRem <= 0) {
        st.running = false;
        st.statusTxt = '⚠️ 目前沒有可用的免費轉盤次數';
        renderAllUI();
        showToast('目前無免費轉盤次數！', '#d97706');
        return;
      }

      var target = st.spinRem, done = 0, sTpl = null;
      try { sTpl = JSON.parse(ls.getItem(SPIN_TPL_KEY) || 'null'); } catch (e) {}
      var url = (sTpl && sTpl.url) || '/api/trpc/spin.useSpin?batch=1';
      var body = (sTpl && sTpl.body) || JSON.stringify({ "0": { json: null, meta: { values: ['undefined'] } } });

      try {
        while (done < target) {
          st.statusTxt = '🎡 極速轉盤中：第 ' + (done + 1) + ' / ' + target + ' 次...';
          renderAllUI();
          if (done > 0) await sleep(250 + Math.floor(Math.random() * 130));

          var r = await fetch(url, {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: body
          });
          var j = await r.json(), err = extractErrorMsg(j);
          if (err) {
            if (done === 0 && !sTpl) {
              body = JSON.stringify({ "0": { json: {} } });
              sTpl = { url: url, body: body };
              continue;
            }
            st.statusTxt = /Hourly limit/i.test(err) ? '⏳ 本小時轉盤已達上限，剩餘次數保留' : '🛑 轉盤停火：' + err;
            break;
          }
          done++;
          st.spinRem = Math.max(0, target - done);
          var pay = unwrapTrpc(Array.isArray(j) ? j[0] : j);
          var rNm = (pay && (pay.rewardName || pay.name || (pay.reward && (pay.reward.name || pay.reward.rewardName)))) || '轉盤結果';
          var isMiss = /再接再厲|銘謝惠顧|未中獎/.test(rNm);
          st.results.push({ nm: rNm, tag: isMiss ? '未中獎' : '🎁 中獎', isHit: !isMiss, id: '' });
          renderAllUI();
        }
        syncCountsFast(false);
        notifyCouponModuleSync();
        if (done > 0) {
          st.statusTxt = '✅ 已秒速轉完 ' + done + ' 次免費轉盤！';
          showToast('✅ 免費轉盤 ' + done + ' 次已秒轉完畢！');
        }
      } catch (e) {
        st.statusTxt = '⚠️ 轉盤連線異常';
      } finally {
        st.running = false;
        renderAllUI();
      }
    }

    function buildSummaryHtml() {
      if (!st.statusTxt && st.results.length === 0) return '';
      var map = {}, hits = [];
      st.results.forEach(function(r) {
        var k = r.nm + (r.tag && r.tag !== '裸卡' ? (' [' + r.tag + ']') : '');
        map[k] = (map[k] || 0) + 1;
        if (r.isHit && hits.indexOf(k) === -1) hits.push(k);
      });
      var sumParts = Object.keys(map).map(function(k) {
        var isH = hits.indexOf(k) !== -1;
        return '<span style="display:inline-block;padding:2px 7px;border-radius:5px;margin:2px 4px 2px 0;font-size:11.5px;font-weight:800;' +
          (isH ? 'background:#f59e0b;color:#000;' : 'background:#1e293b;color:#e2e8f0;border:1px solid #334155;') + '">' +
          (isH ? '🏆 ' : '') + k + ' × ' + map[k] + '</span>';
      });
      return '<div style="margin-top:8px;background:#090d16;border:1px solid ' + (hits.length ? '#f59e0b' : '#334155') + ';border-radius:8px;padding:8px 10px;text-align:left;">' +
        (st.statusTxt ? ('<div style="font-size:12px;font-weight:800;color:#fbbf24;margin-bottom:' + (sumParts.length ? '5px' : '0') + ';">' + st.statusTxt + '</div>') : '') +
        (sumParts.length ? ('<div>' + sumParts.join('') + '</div>') : '') + '</div>';
    }

    // 僅在首頁且卡池展開時局部掛載內嵌快抽鈕（零全頁掃描）
    function mountInlineCardUI(doc) {
      if (!doc || !doc.body || !isHomeStage(doc.defaultView || window)) return;

      var box = doc.getElementById('vp-fd-inline');
      if (!box || !box.isConnected) {
        var btn1 = findDraw1Button(doc);
        if (!btn1 || !btn1.parentElement) return;
        if (st.freeRem < 0) {
          var domCnt = readDomFreeCountLight(btn1);
          if (domCnt >= 0) st.freeRem = domCnt;
        }
        box = doc.createElement('div');
        box.id = 'vp-fd-inline';
        box.style.cssText = 'margin-top:10px;padding-top:10px;border-top:1px dashed rgba(245,158,11,.45);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;';
        var actRow = doc.createElement('div');
        actRow.style.cssText = 'display:flex;gap:8px;';

        var bAll = doc.createElement('button');
        bAll.id = 'vp-fd-btn-all';
        bAll.style.cssText = 'flex:1.6;border:0;border-radius:8px;padding:10px 12px;font-size:13.5px;font-weight:900;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.4);';
        bAll.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); runFastGacha(999); });

        var bOne = doc.createElement('button');
        bOne.id = 'vp-fd-btn-one';
        bOne.style.cssText = 'flex:1;border:1px solid #475569;border-radius:8px;padding:10px 8px;font-size:12.5px;font-weight:800;background:#1e293b;color:#f8fafc;cursor:pointer;';
        bOne.addEventListener('click', function(e) { e.preventDefault(); e.stopPropagation(); runFastGacha(1); });

        actRow.append(bAll, bOne);
        var logArea = doc.createElement('div');
        logArea.id = 'vp-fd-inline-log';
        box.append(actRow, logArea);
        btn1.parentElement.insertAdjacentElement('afterend', box);
      }

      var dispRem = Math.max(0, st.freeRem);
      var bAllEl = doc.getElementById('vp-fd-btn-all');
      var bOneEl = doc.getElementById('vp-fd-btn-one');
      var logEl = doc.getElementById('vp-fd-inline-log');

      if (bAllEl) {
        var allTxt = st.running ? '⏳ 極速連抽中...' : (dispRem > 0 ? ('🚀 一鍵快速抽完 (剩 ' + dispRem + ' 抽)') : '✅ 免費抽已抽完 (0)');
        if (bAllEl.textContent !== allTxt) bAllEl.textContent = allTxt;
        bAllEl.style.background = st.running ? '#d97706' : (dispRem > 0 ? 'linear-gradient(90deg,#10b981,#f59e0b)' : '#334155');
        bAllEl.style.color = dispRem > 0 && !st.running ? '#000' : '#cbd5e1';
        bAllEl.disabled = st.running || dispRem <= 0;
      }
      if (bOneEl) {
        bOneEl.textContent = '⚡ 速抽 1 次';
        bOneEl.style.opacity = (st.running || dispRem <= 0) ? '0.45' : '1';
        bOneEl.disabled = st.running || dispRem <= 0;
      }
      if (logEl) {
        var html = buildSummaryHtml();
        if (logEl.__lastH !== html) { logEl.__lastH = html; logEl.innerHTML = html; }
      }
    }

    function mountFloatingUI() {
      if (!d.body) return;
      var root = d.getElementById('vp-fd-root');
      if (!root) {
        root = d.createElement('div');
        root.id = 'vp-fd-root';
        root.style.cssText = 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-tap-highlight-color:transparent;';
        fabEl = d.createElement('button');
        fabEl.style.cssText = 'position:fixed;right:12px;bottom:68px;z-index:999986;border:1.5px solid #f59e0b;border-radius:99px;padding:7px 12px;font-size:12px;font-weight:900;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.7);display:flex;align-items:center;gap:4px;user-select:none;';
        fabEl.addEventListener('click', function() {
          st.panelOpen = !st.panelOpen;
          if (st.panelOpen) syncCountsFast(false);
          renderAllUI();
        });
        popEl = d.createElement('div');
        popEl.style.cssText = 'position:fixed;right:12px;bottom:108px;width:298px;max-width:calc(100vw - 24px);z-index:999987;background:#0f172a;border:1.5px solid #f59e0b;border-radius:12px;padding:12px;color:#f8fafc;box-shadow:0 12px 28px rgba(0,0,0,.88);display:none;';
        root.append(fabEl, popEl);
        d.body.appendChild(root);
      }

      var fCnt = Math.max(0, st.freeRem), totalAvail = fCnt + Math.max(0, st.spinRem);
      if (fabEl) {
        var fTxt = st.running ? '⏳ 秒抽中...' : (totalAvail > 0 ? ('🎰 快抽 (' + totalAvail + ')') : '🎰 快抽');
        if (fabEl.textContent !== fTxt) fabEl.textContent = fTxt;
        fabEl.style.background = totalAvail > 0 ? 'linear-gradient(135deg,#0f172a,#1e293b)' : 'rgba(15,23,42,.72)';
        fabEl.style.color = totalAvail > 0 ? '#fbbf24' : '#94a3b8';
        fabEl.style.borderColor = totalAvail > 0 ? '#f59e0b' : '#475569';
        fabEl.style.opacity = (totalAvail > 0 || st.panelOpen || st.running) ? '1' : '0.58';
      }

      if (popEl) {
        popEl.style.display = st.panelOpen ? 'block' : 'none';
        if (st.panelOpen) {
          var pSig = [st.running ? 1 : 0, st.syncingCnt ? 1 : 0, fCnt, st.spinRem, st.statusTxt, st.results.length].join('|');
          if (popEl.__sig !== pSig) {
            popEl.__sig = pSig;
            popEl.innerHTML =
              '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
              '<span style="font-size:13px;font-weight:900;color:#fbbf24;">🎰 快速抽卡專屬面板 v6.0</span>' +
              '<div style="display:flex;align-items:center;gap:6px;">' +
              '<button id="vp-fd-refresh" style="border:1px solid #475569;background:#1e293b;color:#e2e8f0;border-radius:6px;padding:3px 8px;font-size:11px;font-weight:700;cursor:pointer;">' + (st.syncingCnt ? '⏳' : '🔄刷新') + '</button>' +
              '<span id="vp-fd-close" style="cursor:pointer;color:#94a3b8;font-size:14px;padding:2px 6px;">✕</span></div></div>' +
              '<div style="display:flex;flex-direction:column;gap:7px;">' +
              '<button id="vp-fd-pop-gacha" style="width:100%;border:0;border-radius:8px;padding:9px 10px;font-size:12.5px;font-weight:900;cursor:pointer;background:' + (fCnt > 0 ? '#f59e0b' : '#334155') + ';color:' + (fCnt > 0 ? '#000' : '#94a3b8') + ';">' +
              (st.running ? '⏳ 極速執行中...' : ('🎁 秒抽完「簽到卡池」 (剩 ' + fCnt + ' 抽)')) + '</button>' +
              '<button id="vp-fd-pop-spin" style="width:100%;border:0;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:800;cursor:pointer;background:' + (st.spinRem > 0 ? '#2563eb' : '#1e293b') + ';color:' + (st.spinRem > 0 ? '#fff' : '#64748b') + ';border:1px solid #334155;">' +
              '🎡 秒轉完「免費轉盤」 (剩 ' + st.spinRem + ' 次)</button></div>' + buildSummaryHtml();

            popEl.querySelector('#vp-fd-refresh').addEventListener('click', function() { syncCountsFast(true); });
            popEl.querySelector('#vp-fd-close').addEventListener('click', function() { st.panelOpen = false; renderAllUI(); });
            var bgBtn = popEl.querySelector('#vp-fd-pop-gacha');
            bgBtn.disabled = st.running || fCnt <= 0;
            bgBtn.addEventListener('click', function() { runFastGacha(999); });
            var spBtn = popEl.querySelector('#vp-fd-pop-spin');
            spBtn.disabled = st.running || st.spinRem <= 0;
            spBtn.addEventListener('click', function() { runFastSpinAll(); });
          }
        }
      }
    }

    function renderAllUI() {
      mountInlineCardUI(getStageDoc());
      mountFloatingUI();
    }

    function bindCoreEvents() {
      if (window.VP_CORE && !window.__vpFdCoreBound) {
        window.__vpFdCoreBound = true;
        window.VP_CORE.on('stageLoad', function(stg) {
          if (stg && stg.contentWindow) hookTargetWin(stg.contentWindow);
          setTimeout(function() { renderAllUI(); }, 450);
        });
      }
    }

    hookTargetWin(window);
    bindCoreEvents();
    window.addEventListener('vp-core-ready', bindCoreEvents, { once: true });

    mountFloatingUI();
    setTimeout(function() { syncCountsFast(false); }, 450);

    // 降頻至 900ms 省電檢查（僅在首頁檢查卡池按鈕，徹底消除舊版 120ms 全頁掉幀問題）
    document.addEventListener('visibilitychange', function() { if (!document.hidden) setTimeout(function() { syncCountsFast(false); }, 800); });
    setInterval(function() {
      var sWin = getStageWin();
      if (sWin) hookTargetWin(sWin);
      if (isHomeStage(sWin)) mountInlineCardUI(getStageDoc());
      if (!fabEl || !fabEl.isConnected) mountFloatingUI();
    }, 900);
  }

  if (window.wrappedJSObject && !window.__vpFastDrawPage60) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpFastDrawPage60=1;(' + VP_FASTDRAW_BOOT.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpFastDrawPage60 === 1) return;
    } catch (e) {}
  }
  VP_FASTDRAW_BOOT();
})();

  } catch (e) { console.error('[VP 3_fast_draw.js]', e); }

})();
