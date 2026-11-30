(function() {
  if (window.top !== window.self) return;

  window.addEventListener('error', function(e) {
    try {
      alert('VP ERR: ' + (e.message || 'unknown') + ' @line ' + (e.lineno || 0));
    } catch (_) {}
  });

  if (!document.getElementById('vp-test-bar')) {
    var bar = document.createElement('div');
    bar.id = 'vp-test-bar';
    bar.textContent = '⚡ VIZLATI PRO 診斷頂列已載入';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;height:40px;z-index:2147483647;background:#f59e0b;color:#000;font-weight:900;display:flex;align-items:center;justify-content:center;font-size:13px;';
    (document.body || document.documentElement).appendChild(bar);
  }
})();
