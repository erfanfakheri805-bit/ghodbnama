/* Shared UI helpers and the data model used by every screen. */
(function () {
  'use strict';
  var H = window.H, t = H.t, esc = H.esc;
  var U = H.U = {};
  H.A = {};   // click actions   (data-a="name")
  H.R = {};   // renderers

  U.$ = function (id) { return document.getElementById(id); };
  U.qs = function (s, r) { return (r || document).querySelector(s); };
  U.qsa = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  U.da = function (d) {
    var s = '';
    for (var k in d) { if (Object.prototype.hasOwnProperty.call(d, k)) s += ' data-' + k + '="' + esc(d[k]) + '"'; }
    return s;
  };

  // ------------------------------------------------------------------ toast
  var toastT;
  U.toast = function (msg) {
    var e = U.$('toast');
    e.innerHTML = '<span>' + esc(msg) + '</span>';
    e.className = 'on';
    clearTimeout(toastT);
    toastT = setTimeout(function () { e.className = ''; }, 2600);
  };

  // ------------------------------------------------------------------ bottom sheets
  var stack = [];
  U.sheet = function (html, opt) {
    opt = opt || {};
    var layer = U.$('layer');
    var scrim = document.createElement('div');
    scrim.className = 'scrim';
    var sh = document.createElement('div');
    sh.className = 'sheet' + (opt.full ? ' full' : '');
    sh.innerHTML = '<div class="grab"></div>' + html;
    layer.appendChild(scrim);
    layer.appendChild(sh);
    var ctl = { el: sh, scrim: scrim, onClose: opt.onClose, closed: false };
    scrim.addEventListener('click', function () { U.close(ctl); });
    stack.push(ctl);
    setTimeout(function () { scrim.className = 'scrim open'; sh.className += ' open'; }, 20);
    return ctl;
  };
  U.top = function () { return stack.length ? stack[stack.length - 1] : null; };
  U.hasSheet = function () { return stack.length > 0; };
  U.close = function (ctl) {
    ctl = ctl || U.top();
    if (!ctl || ctl.closed) return false;
    ctl.closed = true;
    stack = stack.filter(function (c) { return c !== ctl; });
    ctl.el.className = ctl.el.className.replace(' open', '');
    ctl.scrim.className = 'scrim';
    setTimeout(function () {
      if (ctl.el.parentNode) ctl.el.parentNode.removeChild(ctl.el);
      if (ctl.scrim.parentNode) ctl.scrim.parentNode.removeChild(ctl.scrim);
    }, 360);
    if (ctl.onClose) ctl.onClose();
    return true;
  };
  U.closeAll = function () { while (stack.length) U.close(stack[stack.length - 1]); };

  U.confirm = function (o) {
    var c = U.sheet('<div class="h1">' + esc(o.title) + '</div><p class="muted">' + esc(o.text || '') + '</p>' +
      '<div class="m16"><button class="btn block ' + (o.danger ? 'danger' : '') + '" data-a="confirm-ok">' + esc(o.ok) + '</button>' +
      '<button class="btn ghost block" data-a="sheet-close">' + esc(t('cancel')) + '</button></div>');
    c.onOk = o.onOk;
    return c;
  };
  H.A['confirm-ok'] = function () {
    var c = U.top(), f = c && c.onOk;
    U.close(c);
    if (f) f();
  };
  H.A['sheet-close'] = function () { U.close(); };

  // ------------------------------------------------------------------ small html builders
  U.av = function (id, name, emoji, state, cls) {
    return '<div class="av ' + (cls || '') + '" style="background:' + H.hue(id) + '">' + esc(emoji || H.initial(name)) +
      (state ? '<i class="dot ' + state + '"></i>' : '') + '</div>';
  };
  U.tag = function (text, cls) { return '<span class="tag ' + (cls || '') + '">' + esc(text) + '</span>'; };
  U.sw = function (on, act, d) { return '<div class="sw' + (on ? ' on' : '') + '" data-a="' + act + '"' + U.da(d || {}) + '></div>'; };
  U.li = function (o) {
    return '<div class="li ' + (o.cls || '') + '" data-a="' + o.a + '"' + U.da(o.d || {}) + '>' +
      (o.ic ? '<div class="ic">' + H.icon(o.ic, 20) + '</div>' : '') + (o.pre || '') +
      '<div class="tx"><div class="tt ell">' + esc(o.t) + '</div>' + (o.s ? '<div class="sb ell">' + esc(o.s) + '</div>' : '') + '</div>' +
      (o.post || '') + (o.go === false ? '' : '<div class="go">' + H.icon('chev', 18) + '</div>') + '</div>';
  };
  U.seg = function (items, cur, act) {
    return '<div class="seg">' + items.map(function (it) {
      return '<button class="' + (it[0] === cur ? 'on' : '') + '" data-a="' + act + '" data-v="' + esc(it[0]) + '">' + esc(it[1]) + '</button>';
    }).join('') + '</div>';
  };

  // ------------------------------------------------------------------ data model
  U.net = function () { return H.N || {}; };
  U.links = function () {
    var l = (U.net().links || []).slice();
    if (H.S.demo) l.push(H.demoLink());
    return l;
  };
  U.findLink = function (id) {
    var l = U.links();
    for (var i = 0; i < l.length; i++) { if (l[i].id === id) return l[i]; }
    return null;
  };
  // ---- smoothed positions: raw GPS jumps by several metres; a Kalman filter per device gives a steadier direction
  var filt = {};
  function kf(key) { return filt[key] || (filt[key] = new H.Kf()); }
  U.updateFilters = function () {
    var me = U.net().loc;
    if (me) kf('me').step(me.lat, me.lon, me.acc || 15, me.ts, 0);
    U.links().forEach(function (l) {
      (l.mem || []).forEach(function (m) {
        if (m.h && !m.x) kf(l.id + ':' + m.id).step(m.a, m.o, m.c || 20, m.t || m.s, m.v);
      });
    });
  };
  U.myLoc = function () {
    var raw = U.net().loc;
    if (!raw) return null;
    var k = filt.me;
    if (!k || k.v < 0) return { lat: raw.lat, lon: raw.lon, acc: raw.acc || 0, sig: raw.acc || 10, ts: raw.ts };
    return { lat: k.lat, lon: k.lon, acc: raw.acc || 0, sig: k.sigma(), ts: raw.ts };
  };
  U.mpos = function (lid, m) {
    var f = filt[lid + ':' + m.id];
    if (f && f.v >= 0 && m.h && !m.x) return { lat: f.lat, lon: f.lon };
    return { lat: m.a, lon: m.o };
  };
  U.name = function (m) { return m.al || m.n || '?'; };
  U.visible = function (l) { return (l.mem || []).filter(function (m) { return !m.hid; }); };
  U.findMember = function (lid, id) {
    var l = U.findLink(lid);
    if (!l) return null;
    for (var i = 0; i < (l.mem || []).length; i++) { if (l.mem[i].id === id) return l.mem[i]; }
    return null;
  };
  U.findPlace = function (id) {
    var p = H.S.places || [];
    for (var i = 0; i < p.length; i++) { if (p[i].id === id) return p[i]; }
    return null;
  };

  /** live | recent | stale | off | bat | air | stopped | noloc */
  U.mstate = function (m) {
    if (m.x) return 'stopped';
    if (!m.h) return 'noloc';
    if (m.r === 1) return 'off';
    if (m.r === 2) return 'bat';
    if (m.r === 3) return 'air';
    var age = Date.now() - (m.s || m.t || 0);
    if (age < 45000) return 'live';
    if (age < 600000) return 'recent';
    return 'stale';
  };
  /** true when the phone is not reporting any more (the compass points to its LAST KNOWN position) */
  U.isGone = function (m) {
    var s = U.mstate(m);
    return s === 'off' || s === 'bat' || s === 'air' || s === 'stale';
  };
  U.stateText = function (m) {
    var s = U.mstate(m), ago = H.ago(m.s || m.t || 0);
    if (s === 'live') return t('st_live');
    if (s === 'recent') return ago;
    if (s === 'stale') return t('st_offline') + ' · ' + ago;
    if (s === 'off') return t('st_off') + ' · ' + ago;
    if (s === 'bat') return t('st_bat') + ' · ' + ago;
    if (s === 'air') return t('st_air') + ' · ' + ago;
    if (s === 'stopped') return t('st_stopped');
    return t('st_noloc');
  };
  U.stateTag = function (m) {
    var s = U.mstate(m);
    if (s === 'live') return U.tag(t('st_live'), 'good');
    if (s === 'recent') return U.tag(H.ago(m.s || m.t), 'warn');
    if (s === 'stale') return U.tag(t('st_offline') + ' · ' + H.ago(m.s || m.t), 'bad');
    if (s === 'off' || s === 'bat' || s === 'air') return U.tag(U.stateText(m), 'bad');
    if (s === 'stopped') return U.tag(t('st_stopped'), 'bad');
    return U.tag(t('st_noloc'), '');
  };

  /** The thing the compass currently points to, or null for plain north. */
  U.target = function () {
    var tg = H.S.target || { k: 'n' };
    if (tg.k === 'q') return { k: 'q', name: t('qibla'), lat: H.QIBLA.lat, lon: H.QIBLA.lon, emoji: '🕋', fixed: true, color: 'var(--a2)' };
    if (tg.k === 'p') {
      var p = U.findPlace(tg.id);
      if (p) return { k: 'p', id: p.id, name: p.name, lat: p.lat, lon: p.lon, emoji: p.icon || '📍', fixed: true, color: 'var(--a2)' };
    }
    if (tg.k === 'm') {
      var m = U.findMember(tg.link, tg.id), l = U.findLink(tg.link);
      if (m && l && !m.hid) {
        var f = filt[l.id + ':' + m.id], ok = m.h && !m.x && f && f.v >= 0;
        return {
          k: 'm', id: m.id, link: l.id, circle: l.name, m: m, name: U.name(m), emoji: m.m || '',
          lat: m.h ? (ok ? f.lat : m.a) : null, lon: m.h ? (ok ? f.lon : m.o) : null, sig: ok ? f.sigma() : (m.c || 15), color: H.hue(m.id), demo: !!l.demo
        };
      }
    }
    return null;
  };
  U.nav = function (tg) {
    var me = U.myLoc();
    if (!me || !tg || tg.lat == null) return null;
    var d = H.dist(me.lat, me.lon, tg.lat, tg.lon);
    var sig = Math.sqrt((me.sig || 0) * (me.sig || 0) + (tg.sig || 0) * (tg.sig || 0));
    var unc = Math.min(90, Math.atan2(sig, Math.max(d, 1)) * 180 / Math.PI);
    return { bearing: H.bearing(me.lat, me.lon, tg.lat, tg.lon), dist: d, sig: sig, unc: unc, close: d < Math.max(6, 1.3 * sig) };
  };
  U.pick = function (tg) {
    H.S.target = tg;
    H.saveUi();
    H.go('compass');
    H.vibrate(15);
    H.autoLocate();
  };

  // asking the other phone for live updates automatically (at most once every 4 minutes per person)
  var lastLocate = {};
  H.autoLocate = function () {
    var tg = U.target();
    if (!tg || tg.k !== 'm' || tg.demo) return;
    var key = tg.link + ':' + tg.id, now = Date.now();
    if (now - (lastLocate[key] || 0) < 240000) return;
    lastLocate[key] = now;
    H.call('event', { link: tg.link, ty: 7, to: tg.id });
  };

  U.perm = function () { return U.net().perm || { loc: true, notif: true, gps: true }; };

  // a tiny debounce so that many state updates produce one render
  var pend = false;
  H.touching = false;
  H.needRender = false;
  U.render = function () {
    if (H.touching) { H.needRender = true; return; }   // never replace the DOM under a finger
    if (pend) return;
    pend = true;
    window.requestAnimationFrame(function () { pend = false; H.needRender = false; H.R.all(); });
  };

  U.parseCoords = function (s) {
    var m = String(s || '').replace(/[٫،]/g, '.').replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
      .match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
    if (!m) return null;
    var a = parseFloat(m[1]), o = parseFloat(m[2]);
    if (!(a >= -90 && a <= 90 && o >= -180 && o <= 180)) return null;
    return { lat: a, lon: o };
  };
  U.normCode = function (s) {
    var x = String(s || '').toUpperCase().replace(/[\s\-_\u200c\u200e\u200f]/g, '');
    x = x.replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); });
    return /^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{10}$/.test(x) ? x : null;
  };
  U.fmtCode = function (c) { return c.length === 10 ? c.slice(0, 5) + '-' + c.slice(5) : c; };
})();
