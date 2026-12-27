/* Лендинг на GitHub Pages: версия/размеры/ссылки из манифеста обновлений + лёгкий снег.
   В десктопной сборке React заменяет #root собой — скрипт молча выходит. */
(function () {
  var root = document.getElementById('root');
  function alive() { return !!(root && root.isConnected && root.querySelector('.lp')); }

  fetch('update-server/latest.json')
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (m) {
      if (!m || !alive()) return;
      var ver = document.getElementById('lp-version');
      if (ver && m.version) ver.textContent = 'Версия ' + m.version + ' · Windows · Material 3';
      function fmt(n) { return n ? (n / 1048576).toFixed(1).replace('.', ',') + ' МБ' : ''; }
      function set(id, txt) { var el = document.getElementById(id); if (el && txt) el.textContent = txt; }
      function href(id, url) { var el = document.getElementById(id); if (el && url) el.href = url; }
      set('lp-size-desktop', fmt(m.sizeDesktop));
      set('lp-size-desktop2', fmt(m.sizeDesktop));
      set('lp-size-portable', fmt(m.sizePortable));
      set('lp-size-exe', fmt(m.sizeExe));
      if (m.downloads) {
        href('lp-dl-desktop', m.downloads.desktop);
        href('lp-dl-desktop2', m.downloads.desktop);
        href('lp-dl-portable', m.downloads.portable);
        href('lp-dl-exe', m.downloads.desktopExe);
        href('lp-dl-exe2', m.downloads.desktopExe);
      }
    })
    .catch(function () { /* остаёмся с дефолтными ссылками */ });

  var cv = document.getElementById('lp-snow');
  if (!cv) return;
  var ctx = cv.getContext('2d');
  if (!ctx) return;
  var W = 0, H = 0, flakes = [];
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    cv.width = W; cv.height = H;
  }
  function spawn(f) {
    f.x = Math.random() * W; f.y = Math.random() * -H;
    f.r = 1 + Math.random() * 2.2; f.v = 24 + Math.random() * 42; f.p = Math.random() * 6.28;
  }
  resize();
  for (var i = 0; i < 110; i++) { var f = {}; spawn(f); f.y = Math.random() * H; flakes.push(f); }
  window.addEventListener('resize', resize);
  (function loop(t) {
    if (!cv.isConnected || !alive()) return; // приложение загрузилось — лендинг убран
    requestAnimationFrame(loop);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    for (var j = 0; j < flakes.length; j++) {
      var fl = flakes[j];
      fl.y += fl.v * 0.016;
      fl.x += Math.sin(t / 900 + fl.p) * 0.5;
      if (fl.y > H + 6) spawn(fl);
      ctx.beginPath(); ctx.arc(fl.x, fl.y, fl.r, 0, 6.283); ctx.fill();
    }
  })(0);
})();
