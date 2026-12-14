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
