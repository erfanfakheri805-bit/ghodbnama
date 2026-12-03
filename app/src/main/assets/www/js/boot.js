/* Shows JavaScript errors on screen instead of a blank page (helps when testing on a real phone). */
(function () {
  function show(msg) {
    try {
      var d = document.getElementById('bootErr');
      if (!d) {
        d = document.createElement('pre');
        d.id = 'bootErr';
        d.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;max-height:40%;overflow:auto;z-index:99999;background:#3a0d18;color:#ffd6dd;font:11px/1.4 monospace;padding:8px;border-radius:8px;white-space:pre-wrap;direction:ltr;text-align:left';
        d.onclick = function () { d.parentNode.removeChild(d); };
        document.body.appendChild(d);
      }
      d.textContent += msg + '\n';
    } catch (e) { /* ignore */ }
  }
  window.onerror = function (m, src, line) {
    show('Error: ' + m + ' (' + String(src).split('/').pop() + ':' + line + ')');
  };
  window.addEventListener('unhandledrejection', function (e) {
    show('Promise: ' + (e.reason && e.reason.message ? e.reason.message : e.reason));
  });
})();
