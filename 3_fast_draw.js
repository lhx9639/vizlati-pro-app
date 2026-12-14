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
