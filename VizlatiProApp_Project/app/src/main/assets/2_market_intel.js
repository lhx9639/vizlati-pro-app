// ==UserScript==
// @name         CARDSVIZLATI PRO 模組2：市場秒速同步與實價情報站 v6.0
// @namespace    https://cards.vizlati.com/
// @version      6.0
// @description  獨立掛載「🔥市場」與「📡情報」分頁、tRPC無快取秒速同步、真實成交均價計算、對手壓秒雷達與網頁卡片快速設標
// @match        https://cards.vizlati.com/*
// @run-at       document-end
// @inject-into  page
// @grant        none
// ==/UserScript==

(function() {
  'use strict';
  if (window.top !== window.self) return;

  function VP_MARKET_INTEL_BOOT() {
    if ((window.__vpMktIntelVer || 0) >= 6.0) return;

    function initWithCore() {
      var C = window.VP_CORE;
      if (!C || (window.__vpMktIntelVer || 0) >= 6.0) return;
      window.__vpMktIntelVer = 6.0;

      var d = document, NL = '\n';
      var mktAbortCtrl = null, mktRefreshTimer = 0, patrolTimer = 0;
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

      function scheduleRefresh() {
        if (mktRefreshTimer) return;
        mktRefreshTimer = setTimeout(function() {
          mktRefreshTimer = 0;
          updateTabBadges();
          if (!C.isMini()) {
            var cur = C.getActiveTab();
            if (cur === 'market') renderMarketListOnly();
            else if (cur === 'intel') renderIntelBody();
          }
        }, 70);
      }

      // 解析 API 節點中的得標者與商品圖片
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

      // 輕量攔截競標相關 API（僅監聽 auction 路由，零額外開銷）
      function hookAuctionNet(win) {
        if (!win || !win.fetch) return;
        try {
          if (win.__vpMktFetchHook60) return;
          win.__vpMktFetchHook60 = true;
          var badRe = /reward|prize|coupon|wheel|spin|draw|gacha|pool|ad/i;
          var origF = win.fetch.bind(win);
          win.fetch = function() {
            var a0 = arguments[0];
            var reqUrl = typeof a0 === 'string' ? a0 : (a0 && a0.url ? String(a0.url) : '');
            var p = origF.apply(win, arguments);
            if (reqUrl && /auction/i.test(reqUrl) && !badRe.test(reqUrl)) {
              p.then(function(r) {
                if (r && r.ok) r.clone().json().then(function(j) { extractApiItems(j, 0); }).catch(function() {});
              }).catch(function() {});
            }
            return p;
          };
        } catch (e) {}
      }

      // tRPC 秒速無快取市場同步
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
          try {
            var stg = C.getStageIframe();
            if (stg && stg.contentDocument) scanStageDoc(stg.contentDocument);
          } catch (e) {}
          if (!gotActiveOk && C.marketStats.active < 0) {
            C.marketStats.active = Object.keys(C.marketMap).filter(function(id) { return !C.marketMap[id].ended; }).length;
          }
          C.marketStats.syncing = false;
          C.marketStats.synced = true;
          C.markIntelBooted();
          lastMktSig = '';
          lastIntelSig = '';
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

      // 輕量舞台卡片掃描與「⚡設頂標」按鈕裝飾（僅在首頁與競標市場頁作用）
      function decoratePageCards(doc) {
        if (!doc || !doc.body) return;
        var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '/';
        var isMktPage = (winPath === '/' || winPath.indexOf('/auction-market') === 0);
        if (!isMktPage) return;

        Array.from(doc.querySelectorAll('[data-vp-aid]')).forEach(function(el) {
          if (el.closest('[role="dialog"],[role="menu"],[role="listbox"]')) return;
          var id = el.dataset.vpAid;
          if (!id) return;
          var btn = el.querySelector('.vp-inline-btn');
          if (!btn) {
            btn = doc.createElement('button');
            btn.className = 'vp-inline-btn';
            btn.style.cssText = 'width:100%;margin-top:6px;padding:7px 8px;border-radius:6px;border:0;font-size:12px;font-weight:800;cursor:pointer;text-align:center;';
            btn.onclick = function(e) {
              e.preventDefault(); e.stopPropagation();
              var info = C.marketMap[id] || { nm: '商品 #' + id, img: '', price: 0 };
              C.openBidModal(id, info.nm, info.img, info.price);
            };
            el.appendChild(btn);
          }
          var watched = C.wl[id];
          btn.style.background = watched ? (watched.auto !== false ? '#059669' : '#2563eb') : '#f59e0b';
          btn.style.color = watched ? '#fff' : '#000';
          btn.textContent = watched
            ? (watched.auto !== false ? ('🎯 自動搶標中：頂 $' + C.fmtNum(watched.m)) : '👁️ 純看盤監控中 (點此修改)')
            : '⚡ 點此設頂標・自動壓秒搶';
        });
      }

      function scanStageDoc(doc) {
        if (!doc || !doc.body) return;
        try {
          var winPath = (doc.defaultView && doc.defaultView.location) ? doc.defaultView.location.pathname : '/';
          var changed = false;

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
          }

          if (winPath === '/' || winPath.indexOf('/auction-market') === 0) {
            var pageAllEnded = (C.marketStats.active === 0 && winPath.indexOf('/auction-market') === 0);
            Array.from(doc.querySelectorAll('a[href*="/auction/"]')).forEach(function(a) {
              if (a.closest('.vp-root')) return;
              var m = (a.getAttribute('href') || '').match(/\/auction\/(\d+)/);
              if (!m) return;
              var id = m[1], aTxt = a.textContent || '';
              if (!a.dataset.vpRaw) {
                var lines = (a.innerText || aTxt).split(NL).map(function(s) { return s.trim(); }).filter(Boolean);
                var best = lines.find(function(s) {
                  return s.length > 2 && s.indexOf('NT$') !== 0 && s.indexOf('$') !== 0 && !/^\d+\s*[hms]/i.test(s) && !/目前|已結束|進行中|點此設頂標/.test(s);
                }) || lines[0] || ('競標商品 #' + id);
                a.dataset.vpRaw = best.slice(0, 42);
              }
              var pr = C.extractPrice(aTxt), imEl = a.querySelector('img'), who = C.extractWinnerFromTxt(aTxt);
              var domSrc = imEl ? (imEl.currentSrc || imEl.getAttribute('src') || imEl.src || '') : '';
              if (domSrc) C.recordCdnOrigin(domSrc);
              var prev = C.marketMap[id], nextImg = domSrc || (prev ? prev.img : '');
              var isEnd = pageAllEnded || /已結束|已截止|不在進行中/.test(aTxt);
              var finalNm = (prev && prev.nm) || a.dataset.vpRaw;
              if (/^競標商品 #/.test(finalNm) && !pr) return;
              if (!prev || prev.img !== nextImg || prev.price !== pr) changed = true;
              C.marketMap[id] = {
                id: id, nm: finalNm, img: nextImg, domImg: domSrc || (prev ? prev.domImg : ''),
                price: pr || (prev ? prev.price : 0), who: who || (prev ? prev.who : ''),
                ended: isEnd, endTs: prev ? prev.endTs : 0
              };
              C.recordIntelItem(id, finalNm, pr || (prev ? prev.price : 0), who || (prev ? prev.who : ''), isEnd, nextImg);
              a.dataset.vpAid = id;
            });
            decoratePageCards(doc);
          }

          if (changed) scheduleRefresh();
          else updateTabBadges();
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
          var raw = prompt('請貼上商品網址或輸入競標編號（例如 8940001）：');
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
            return id + ':' + it.price + ':' + (it.img || '') + ':' + (it.who || '') + ':' + (w ? (w.m + '_' + (w.auto !== false ? 1 : 0)) : '');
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
              C.openBidModal(id, curIt.nm, curIt.img, curIt.price);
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

          var actCls = 'vp-btn ' + (watched ? 'vp-btn-green' : 'vp-btn-gold');
          var actTxt = watched ? ('✓ 頂 $' + C.fmtNum(watched.m)) : '⚡ 設頂標';
          if (r.act.className !== actCls) r.act.className = actCls;
          if (r.act.textContent !== actTxt) r.act.textContent = actTxt;

          C.setThumbSrc(r.img, it.img, r);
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

            var statBar = d.createElement('div'); statBar.className = 'vp-statbar';
            statBar.innerHTML =
              '<div>真實成交樣本<div class="vp-mval" style="color:#4ade80;">' + st.count + ' 筆</div></div>' +
              '<div>平均成交價<div class="vp-mval">NT$' + C.fmtNum(st.avg) + '</div></div>' +
              '<div>成交最低 ~ 最高<div class="vp-mval" style="font-size:11px;color:#38bdf8;">$' + C.fmtNum(st.min) + ' ~ $' + C.fmtNum(st.max) + '</div></div>';
            resWrap.appendChild(statBar);

            if (st.list.length === 0) {
              var emp = d.createElement('div');
              emp.style.cssText = 'text-align:center;padding:20px 10px;color:#94a3b8;font-size:12px;line-height:1.6;background:#161f33;border-radius:8px;';
              emp.innerHTML = C.marketStats.syncing
                ? '⏳ 正在背景同步歷史成交紀錄...'
                : ('查無「' + (intelKw || '全部') + '」的真實成交紀錄' + (st.unsoldCount > 0 ? '<br>（另有 ' + st.unsoldCount + ' 筆流標未售，可點上方「⚪ 顯示流標」查看起標價）' : '，請換個關鍵字或點右上「🔄 更新情報」'));
              resWrap.appendChild(emp);
              return;
            }

            st.list.slice(0, 80).forEach(function(it) {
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
                '<div style="font-size:10px;font-weight:700;color:' + (soldWho ? '#10b981' : '#94a3b8') + ';margin-top:2px;">' + (soldWho ? '✓ 實價成交' : '⚪ 流標價') + '</div>';

              row.append(left, right);
              resWrap.appendChild(row);
            });
          }

          sInp.oninput = function() { intelKw = sInp.value; updatePriceView(); };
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
              var bGo = d.createElement('button'); bGo.className = 'vp-btn vp-btn-gold'; bGo.textContent = '⚡ 設頂標';
              bGo.onclick = function() {
                var mIt = C.marketMap[f.id] || C.intelDB.items[f.id] || {};
                C.openBidModal(f.id, mIt.nm || '', mIt.img || '', mIt.p || mIt.price || 0);
              };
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
      });

      C.on('stageLoad', function(stg) {
        try {
          if (stg && stg.contentWindow) hookAuctionNet(stg.contentWindow);
          if (stg && stg.contentDocument) {
            scanStageDoc(stg.contentDocument);
            setTimeout(function() { if (stg.contentDocument) scanStageDoc(stg.contentDocument); }, 900);
          }
        } catch (e) {}
      });

      hookAuctionNet(window);
      try {
        var initStg = C.getStageIframe();
        if (initStg && initStg.contentWindow) hookAuctionNet(initStg.contentWindow);
        if (initStg && initStg.contentDocument) scanStageDoc(initStg.contentDocument);
      } catch (e) {}

      // 每 3.5 秒低頻檢查一次舞台上的卡片按鈕（取代舊版高耗電全頁輪詢）
      setInterval(function() {
        try {
          var stg = C.getStageIframe();
          if (stg && stg.contentWindow) hookAuctionNet(stg.contentWindow);
          if (stg && stg.contentDocument) {
            var p = (stg.contentWindow && stg.contentWindow.location && stg.contentWindow.location.pathname) || '/';
            if (p === '/' || p.indexOf('/auction-market') === 0) scanStageDoc(stg.contentDocument);
          }
        } catch (e) {}
      }, 3500);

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

  if (window.wrappedJSObject && !window.__vpMktPage60) {
    try {
      var s = document.createElement('script');
      s.textContent = 'window.__vpMktPage60=1;(' + VP_MARKET_INTEL_BOOT.toString() + ')();';
      (document.head || document.documentElement).appendChild(s);
      s.remove();
      if (window.wrappedJSObject.__vpMktPage60 === 1) return;
    } catch (e) {}
  }
  VP_MARKET_INTEL_BOOT();
})();
