/* The compass dial: a rotating rose, an orbit of friends and a pointer to the selected target. */
(function () {
  'use strict';
  var H = window.H;
  var NS = 'http://www.w3.org/2000/svg';
  var C = 200, R = 178, ORB = 96;

  var wrap, rose, orbit, pointer, itemsG, centerEl, cone;
  var flags = { al: false, near: false }, lastUnc = '';
  var labels = [], nums = [];
  var hd = null, running = false, items = [], selId = null, aligned = false;
  var pool = {};

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]); }
    if (parent) parent.appendChild(e);
    return e;
  }
  function polar(r, deg) {
    var a = deg * Math.PI / 180;
    return [C + r * Math.sin(a), C - r * Math.cos(a)];
  }
  function stop(g, off, color, opacity) {
    var s = el('stop', { offset: off }, g);
    s.setAttribute('style', 'stop-color:' + color + ';stop-opacity:' + (opacity == null ? 1 : opacity));
  }

  function mount(host) {
    host.innerHTML = '';
    wrap = document.createElement('div');
    wrap.className = 'dialwrap';
    wrap.innerHTML = '<div class="halo"></div><div class="dsvg"></div><div class="dc"></div>';
    host.appendChild(wrap);
    centerEl = wrap.querySelector('.dc');

    var svg = el('svg', { viewBox: '0 0 400 400', 'aria-hidden': 'true' });
    wrap.querySelector('.dsvg').appendChild(svg);

    var defs = el('defs', {}, svg);
    var gf = el('radialGradient', { id: 'gFace', cx: '50%', cy: '42%', r: '66%' }, defs);
    stop(gf, '0', 'var(--face1)'); stop(gf, '1', 'var(--face2)');
    var gp = el('linearGradient', { id: 'gPtr', gradientUnits: 'userSpaceOnUse', x1: '200', y1: '92', x2: '200', y2: '34' }, defs);
    stop(gp, '0', 'var(--a2)', 0); stop(gp, '1', 'var(--a1)', 1);
    var gs = el('radialGradient', { id: 'gSweep', gradientUnits: 'userSpaceOnUse', cx: '200', cy: '200', r: String(R) }, defs);
    stop(gs, '0', 'var(--a1)', 0); stop(gs, '1', 'var(--a1)', 0.42);

    el('circle', { cx: C, cy: C, r: R, 'class': 'd-face' }, svg);
    el('circle', { cx: C, cy: C, r: R + 2, 'class': 'd-bezel' }, svg);

    // radar decorations (visible only in the "radar" skin)
    var rd = el('g', { 'class': 'sk-radar' }, svg);
    el('circle', { cx: C, cy: C, r: 48, 'class': 'rd-ring' }, rd);
    el('circle', { cx: C, cy: C, r: 144, 'class': 'rd-ring' }, rd);
    var e1 = polar(R, 38);
    el('path', { d: 'M200 200 L200 ' + (C - R) + ' A' + R + ' ' + R + ' 0 0 1 ' + e1[0].toFixed(2) + ' ' + e1[1].toFixed(2) + ' Z', 'class': 'rd-sweep' }, rd);

    // rotating rose
    rose = el('g', {}, svg);
    var i, deg, p1, p2, cls, len;
    for (i = 0; i < 72; i++) {
      deg = i * 5;
      if (deg % 90 === 0) { cls = 't-major'; len = 16; }
      else if (deg % 30 === 0) { cls = 't-mid'; len = 11; }
      else if (deg % 10 === 0) { cls = 't-minor'; len = 7; }
      else { cls = 't-minor sk-min-hide'; len = 4; }
      p1 = polar(R - 3, deg); p2 = polar(R - 3 - len, deg);
      var ln = el('line', { x1: p1[0].toFixed(2), y1: p1[1].toFixed(2), x2: p2[0].toFixed(2), y2: p2[1].toFixed(2), 'class': cls }, rose);
      if (deg === 0) ln.setAttribute('style', 'stroke:var(--a1)');
    }
    var nd = [30, 60, 120, 150, 210, 240, 300, 330];
    nums = [];
    for (i = 0; i < nd.length; i++) {
      var q = polar(146, nd[i]);
      var tx = el('text', { x: q[0].toFixed(2), y: (q[1] + 4).toFixed(2), 'class': 'd-num sk-min-hide', transform: 'rotate(' + nd[i] + ' ' + q[0].toFixed(2) + ' ' + q[1].toFixed(2) + ')' }, rose);
      nums.push({ el: tx, deg: nd[i] });
    }
    // cardinal letters stay upright (only their position follows the rose)
    var lblG = el('g', {}, svg);
    labels = [];
    for (i = 0; i < 4; i++) {
      labels.push(el('text', { x: 0, y: 7, 'class': 'd-card' + (i === 0 ? ' n' : ''), transform: 'translate(' + polar(124, i * 90)[0].toFixed(1) + ' ' + polar(124, i * 90)[1].toFixed(1) + ')' }, lblG));
    }

    orbit = el('circle', { cx: C, cy: C, r: ORB, 'class': 'd-orbit' }, svg);

    // pointer to the selected target
    pointer = el('g', { style: 'display:none' }, svg);
    cone = el('path', { 'class': 'd-cone', style: 'display:none' }, pointer);
    el('line', { x1: C, y1: C - 92, x2: C, y2: C - 150, 'class': 'd-ptr-line' }, pointer);
    el('path', { d: 'M200 ' + (C - R + 6) + ' L209.5 ' + (C - R + 30) + ' L200 ' + (C - R + 24) + ' L190.5 ' + (C - R + 30) + ' Z', 'class': 'd-ptr-head' }, pointer);

    itemsG = el('g', {}, svg);
    el('path', { d: 'M190.5 1 L209.5 1 L200 17 Z', 'class': 'd-lubber' }, svg);

    H.Dial.setLabels();
  }

  function setLabels() {
    if (!labels.length) return;
    for (var i = 0; i < 4; i++) labels[i].textContent = H.t('c' + i);
    for (var j = 0; j < nums.length; j++) nums[j].el.textContent = H.nf(nums[j].deg);
  }

  function applyWrap() {
    if (wrap) wrap.className = 'dialwrap' + (flags.al ? ' al' : '') + (flags.near ? ' near' : '');
  }

  /** Shows how sure the direction is: a wedge whose half-angle is the GPS uncertainty; "near" = closer than the GPS error. */
  function setUnc(u, close) {
    if (!cone) return;
    u = Math.max(0, Math.min(90, u || 0));
    var key = Math.round(u) + (close ? 'c' : '');
    if (key === lastUnc) return;
    lastUnc = key;
    flags.near = !!close;
    applyWrap();
    if (u < 3 && !close) { cone.style.display = 'none'; return; }
    var r1 = 84, r2 = 172, a = polar(r1, -u), b = polar(r2, -u), c = polar(r2, u), d = polar(r1, u);
    function f(q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }
    cone.setAttribute('d', 'M' + f(a) + ' L' + f(b) + ' A' + r2 + ' ' + r2 + ' 0 0 1 ' + f(c) + ' L' + f(d) + ' A' + r1 + ' ' + r1 + ' 0 0 0 ' + f(a) + ' Z');
    cone.style.display = '';
  }

  function setCenter(html) { if (centerEl) centerEl.innerHTML = html; }

  /** list: [{id, bearing, label, color, sel, stale}] */
  function setItems(list) {
    items = list || [];
    selId = null;
    for (var i = 0; i < items.length; i++) { if (items[i].sel) selId = items[i].id; }
    var seen = {};
    for (var j = 0; j < items.length; j++) {
      var it = items[j];
      seen[it.id] = 1;
      var p = pool[it.id];
      if (!p) {
        var g = el('g', {}, itemsG);
        var c1 = el('circle', { cx: 0, cy: 0, r: 11 }, g);
        var c2 = el('circle', { cx: 0, cy: 0, r: 21, 'class': 'd-ring-sel' }, g);
        var tt = el('text', { x: 0, y: 5, 'class': 'd-b' }, g);
        p = pool[it.id] = { g: g, bg: c1, ring: c2, tx: tt, sel: null };
      }
      p.bg.setAttribute('style', 'fill:' + it.color);
      p.tx.textContent = it.label;
      p.g.setAttribute('opacity', it.stale && !it.sel ? '0.55' : '1');
      if (p.sel !== !!it.sel) {
        p.sel = !!it.sel;
        p.bg.setAttribute('r', p.sel ? 19 : 11);
        p.ring.setAttribute('r', p.sel ? 22 : 0);
        p.ring.style.display = p.sel ? '' : 'none';
        p.tx.setAttribute('style', 'font-size:' + (p.sel ? 19 : 12) + 'px');
        p.tx.setAttribute('y', p.sel ? 7 : 4.5);
        if (p.sel) itemsG.appendChild(p.g);       // selected on top
      }
    }
    for (var id in pool) {
      if (Object.prototype.hasOwnProperty.call(pool, id) && !seen[id]) {
        itemsG.removeChild(pool[id].g);
        delete pool[id];
      }
    }
    pointer.style.display = selId ? '' : 'none';
  }

  function frame() {
    if (!running) return;
    window.requestAnimationFrame(frame);
    var target = (H.heading == null) ? 0 : H.heading;
    if (hd == null) hd = target;
    else hd = (hd + H.norm180(target - hd) * 0.24 + 360) % 360;
    rose.setAttribute('transform', 'rotate(' + (-hd).toFixed(2) + ' 200 200)');
    for (var k = 0; k < labels.length; k++) {
      var lp = polar(124, k * 90 - hd);
      labels[k].setAttribute('transform', 'translate(' + lp[0].toFixed(1) + ' ' + lp[1].toFixed(1) + ')');
    }
    var selRel = null;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], p = pool[it.id];
      if (!p) continue;
      var rel = it.bearing - hd;
      var q = polar(ORB, rel);
      p.g.setAttribute('transform', 'translate(' + q[0].toFixed(2) + ' ' + q[1].toFixed(2) + ')');
      if (it.sel) selRel = rel;
    }
    if (selRel != null) {
      pointer.setAttribute('transform', 'rotate(' + selRel.toFixed(2) + ' 200 200)');
      var a = Math.abs(H.norm180(selRel));
      var now = aligned ? a < 8 : a < 4;
      if (now !== aligned) {
        aligned = now;
        flags.al = aligned;
        applyWrap();
        H.emit('aligned', aligned);
      }
    } else if (aligned) {
      aligned = false;
      flags.al = false;
      applyWrap();
      H.emit('aligned', false);
    }
  }

  H.Dial = {
    mount: mount,
    setLabels: setLabels,
    setCenter: setCenter,
    setItems: setItems,
    setUnc: setUnc,
    start: function () { if (!running) { running = true; window.requestAnimationFrame(frame); } },
    stop: function () { running = false; },
    heading: function () { return hd == null ? 0 : hd; }
  };
})();
