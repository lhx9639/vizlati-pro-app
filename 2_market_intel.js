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
