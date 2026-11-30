(function() {
  if (window.top !== window.self) return;
  if (document.getElementById('vp-test-bar')) return;
  var bar = document.createElement('div');
  bar.id = 'vp-test-bar';
  bar.textContent = '⚡ VIZLATI PRO 測試頂列已載入';
  bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:40px;z-index:2147483647;background:#f59e0b;color:#000;font-weight:900;display:flex;align-items:center;justify-content:center;font-size:13px;';
  (document.body || document.documentElement).appendChild(bar);
})();
