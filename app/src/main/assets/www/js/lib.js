/* Hamsu UI library: native bridge, state, formatting, geo math, icons and a browser-preview mock. */
(function () {
  'use strict';
  var H = window.H = {};
  var CFG = window.HAMSU_CONFIG || {};
  H.CFG = CFG;
  var RAD = Math.PI / 180;

  // ------------------------------------------------------------------ event bus
  var handlers = {};
  H.on = function (n, f) { (handlers[n] = handlers[n] || []).push(f); };
  H.emit = function (n, d) {
    var a = handlers[n];
    if (!a) return;
    for (var i = 0; i < a.length; i++) {
      try { a[i](d); } catch (e) { if (window.onerror) window.onerror(String(e && e.message || e), 'lib.js:' + n, 0); }
    }
  };

  H.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  // ------------------------------------------------------------------ persistent UI settings
  var DEFAULTS = {
    lang: 'fa', theme: 'dark', accent: 'ember', skin: 'classic', units: 'metric', digits: 'auto',
    haptics: true, keepOn: true, onboarded: false, tab: 'compass', target: { k: 'n' },
    places: [], demo: false, search: false, done: {}
  };
  H.defaults = DEFAULTS;
  H.S = JSON.parse(JSON.stringify(DEFAULTS));
  H.N = null;            // last snapshot from the native engine
  H.heading = null;      // degrees from true north
  H.hAcc = 3;
  H.visible = true;
  H.noSensor = false;
  H.t0 = Date.now();
  H.hAt = 0;

  // ------------------------------------------------------------------ native bridge
  var NAT = window.HamsuNative || null;
  H.native = !!NAT;
  var Mock = null;

  H.call = function (cmd, obj) {
    var raw = (typeof obj === 'string') ? obj : JSON.stringify(obj || {});
    var r;
    try { r = NAT ? NAT.invoke(cmd, raw) : Mock.invoke(cmd, raw); } catch (e) { return null; }
    if (typeof r !== 'string') return r;
    try { return JSON.parse(r); } catch (e2) { return r; }
  };

  H.loadUi = function () {
    var u = H.call('ui.get', '');
    if (u && typeof u === 'object') {
      for (var k in u) { if (Object.prototype.hasOwnProperty.call(u, k)) H.S[k] = u[k]; }
    }
  };
  var saveT = null;
  H.saveUi = function () {
    clearTimeout(saveT);
    saveT = setTimeout(function () { H.call('ui.set', JSON.stringify(H.S)); }, 250);
  };

  H.vibrate = function (ms) { if (H.S.haptics) H.call('vib', { ms: ms || 25 }); };
  H.copy = function (text) { H.call('copy', { text: text }); };
  H.share = function (text) { H.call('share', { text: text }); };
  H.openUrl = function (u) { H.call('url', { u: u }); };

  // ------------------------------------------------------------------ i18n
  H.langs = [
    { id: 'fa', name: 'فارسی', dir: 'rtl' },
    { id: 'en', name: 'English', dir: 'ltr' },
    { id: 'ar', name: 'العربية', dir: 'rtl' },
    { id: 'tr', name: 'Türkçe', dir: 'ltr' }
  ];
  H.t = function (key, p) {
    var L = window.I18N || {};
    var s = L[H.S.lang] && L[H.S.lang][key];
    if (s == null) s = L.en && L.en[key];
    if (s == null) s = key;
    if (p) s = s.replace(/\{(\w+)\}/g, function (m, k) { return p[k] != null ? p[k] : m; });
    return s;
  };
  H.isRtl = function () { return H.S.lang === 'fa' || H.S.lang === 'ar'; };

  var FA = '۰۱۲۳۴۵۶۷۸۹', AR = '٠١٢٣٤٥٦٧٨٩';
  H.digitMap = function () {
    var d = H.S.digits, l = H.S.lang;
    if (d === 'latin') return null;
    if (l === 'fa') return FA;
    if (l === 'ar' && d === 'native') return AR;
    return null;
  };
  H.nf = function (v) {
    var s = String(v), m = H.digitMap();
    if (!m) return s;
    return s.replace(/[0-9]/g, function (d) { return m.charAt(+d); }).replace(/\./g, '٫');
  };

  H.pushNativeStrings = function () {
    var t = H.t, o = {
      app: t('app'), fgTitle: t('app'), fgText: t('n_fgText'), fgWatch: t('n_fgWatch'), fgStop: t('n_stop'),
      near: t('n_near'), nearText: t('n_nearText'), far: t('n_far'), farText: t('n_farText'),
      lost: t('n_lost'), lost0: t('n_lost0'), lost1: t('n_lost1'), lost2: t('n_lost2'), lost3: t('n_lost3'),
      back: t('n_back'), backText: t('n_backText'), zin: t('n_zin'), zout: t('n_zout'),
      ring: t('n_ring'), ringText: t('n_ringText'), ringStop: t('n_stop'), meet: t('n_meet'), meetText: t('n_meetText'),
      safetyWarn: t('n_safetyWarn'), safetyWarnText: t('n_safetyWarnText'), safetySos: t('n_safetySos'), safetySosText: t('n_safetySosText'),
      sms: t('n_sms'), smsText: t('n_smsText'),
      um: t('u_m'), ukm: t('u_km'), uft: t('u_ft'), umi: t('u_mi'), imp: H.S.units === 'imperial', pd: H.digitMap() === FA
    };
    for (var i = 0; i < 6; i++) o['ev' + i] = t('ev' + i);
    H.call('strings', JSON.stringify(o));
  };

  // ------------------------------------------------------------------ formatting
  H.fmtDist = function (m) {
    var t = H.t;
    if (H.S.units === 'imperial') {
      var ft = m * 3.28084;
      if (ft < 1000) return { v: H.nf(Math.round(ft)), u: t('u_ft') };
      var mi = m / 1609.344;
      return { v: H.nf(mi < 100 ? mi.toFixed(1) : Math.round(mi)), u: t('u_mi') };
    }
    if (m < 1000) return { v: H.nf(Math.round(m)), u: t('u_m') };
    var km = m / 1000;
    return { v: H.nf(km < 100 ? km.toFixed(1) : Math.round(km)), u: t('u_km') };
  };
  H.fmtDistS = function (m) { var d = H.fmtDist(m); return d.v + ' ' + d.u; };

  H.ago = function (ts) {
    var s = Math.max(0, Math.round((Date.now() - ts) / 1000)), t = H.t;
    if (s < 8) return t('now');
    if (s < 60) return t('ago_s', { n: H.nf(s) });
    var m = Math.round(s / 60);
    if (m < 60) return t('ago_m', { n: H.nf(m) });
    var h = Math.round(m / 60);
    if (h < 48) return t('ago_h', { n: H.nf(h) });
    return t('ago_d', { n: H.nf(Math.round(h / 24)) });
  };

  H.fmtDur = function (sec) {
    var m = Math.round(sec / 60), t = H.t;
    if (m < 1) return t('lt1min');
    if (m < 60) return H.nf(m) + ' ' + t('u_min');
    var h = Math.floor(m / 60), r = m % 60;
    return H.nf(h) + ' ' + t('u_h') + (r ? ' ' + H.nf(r) + ' ' + t('u_min') : '');
  };
  H.fmtCoord = function (lat, lon) { return lat.toFixed(5) + ', ' + lon.toFixed(5); };
  H.mapLink = function (lat, lon) { return 'https://www.google.com/maps/search/?api=1&query=' + lat.toFixed(6) + ',' + lon.toFixed(6); };

  H.hue = function (id) {
    var h = 0, s = String(id);
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
    return 'hsl(' + h + ',78%,70%)';
  };
  H.initial = function (name) {
    var c = String(name || '?').trim();
    if (!c) return '?';
    var a = Array.from(c);
    return a[0].toUpperCase();
  };

  // ------------------------------------------------------------------ geo
  H.dist = function (a1, o1, a2, o2) {
    var p1 = a1 * RAD, p2 = a2 * RAD, dp = p2 - p1, dl = (o2 - o1) * RAD;
    var a = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
  };
  H.bearing = function (a1, o1, a2, o2) {
    var p1 = a1 * RAD, p2 = a2 * RAD, dl = (o2 - o1) * RAD;
    var y = Math.sin(dl) * Math.cos(p2);
    var x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(y, x) / RAD + 360) % 360;
  };
  H.norm180 = function (d) { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
  H.dir8 = function (deg) { return H.t('dir' + (Math.round((((deg % 360) + 360) % 360) / 45) % 8)); };
  H.QIBLA = { lat: 21.422487, lon: 39.826206 };


  // ------------------------------------------------------------------ GPS smoothing (Kalman filter per device)
  H.Kf = function () { this.v = -1; this.lat = 0; this.lon = 0; this.t = 0; };
  H.Kf.prototype.step = function (lat, lon, acc, ts, speed) {
    acc = Math.max(+acc || 15, 3);
    ts = ts || Date.now();
    if (this.v < 0) { this.lat = lat; this.lon = lon; this.v = acc * acc; this.t = ts; return; }
    if (ts <= this.t) return;                                  // the same fix again: nothing new to learn
    var dt = Math.min(120, (ts - this.t) / 1000);
    this.t = ts;
    var q = Math.max(0.6, +speed || 0);                        // how far the device may have moved (m/s)
    this.v += dt * q * q;
    var k = this.v / (this.v + acc * acc);
    this.lat += k * (lat - this.lat);
    this.lon += k * (lon - this.lon);
    this.v *= (1 - k);
  };
  H.Kf.prototype.sigma = function () { return Math.sqrt(Math.max(this.v, 0)); };

  // ------------------------------------------------------------------ icons
  var P = {
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5"/><circle cx="17" cy="9.5" r="2.5"/><path d="M16.5 14.2c2.7-.2 4.9 1.6 4.9 4.6"/>',
    pin: '<path d="M12 21s7-6.1 7-11.2A7 7 0 005 9.8C5 14.9 12 21 12 21z"/><circle cx="12" cy="9.8" r="2.6"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>',
    share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="M8.2 10.8l7.6-4M8.2 13.2l7.6 4"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="3"/><path d="M5 15V7a3 3 0 013-3h8"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    bell: '<path d="M6 16v-5a6 6 0 0112 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
    battery: '<rect x="3" y="7" width="16" height="10" rx="3"/><path d="M21 10.5v3"/>',
    nav: '<path d="M12 3l7.5 17-7.5-4-7.5 4z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="3"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
    palette: '<path d="M12 3a9 9 0 100 18c1.6 0 2-1 1.4-2.2-.6-1.2.2-2.3 1.5-2.3H17a4 4 0 004-4c0-5-4-9.5-9-9.5z"/><circle cx="8" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="10" r="1"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 114 2c-.9.6-1.5 1.1-1.5 2.3M12 16.8v.2"/>',
    send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/>',
    alert: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5v.2"/>',
    wifi: '<path d="M2.5 9a14 14 0 0119 0M5.5 12.5a9.5 9.5 0 0113 0M8.7 16a5 5 0 016.6 0"/><circle cx="12" cy="19.2" r=".6"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    map: '<path d="M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 17l-5.3 2.7 1.1-5.9-4.3-4.1 5.9-.8z"/>',
    shield: '<path d="M12 3l7.5 3v5.5c0 4.5-3 8-7.5 9.5-4.5-1.5-7.5-5-7.5-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    heart: '<path d="M12 20s-7.5-4.6-9-9.6A4.8 4.8 0 0112 6.6a4.8 4.8 0 019 3.8C19.5 15.4 12 20 12 20z"/>',
    refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="3"/><path d="M11 18.5h2"/>',
    paste: '<rect x="6" y="4.5" width="12" height="16" rx="3"/><path d="M9 4.5h6v2.5H9z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    power: '<path d="M12 3v8"/><path d="M7 6.6a8 8 0 1010 0"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    radar: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r=".8"/><path d="M12 12l6-6"/>',
    volume: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 3h6"/>',
    walk: '<circle cx="13" cy="4.5" r="1.8"/><path d="M12 8l-2 4 3 2 1 6M10 12l-3 2M14 9l3 3"/>',
    car: '<path d="M5 16V11l2-5h10l2 5v5M3 16h18M7 19v-3M17 19v-3"/><circle cx="8" cy="13" r=".6"/><circle cx="16" cy="13" r=".6"/>',
    gps: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="2"/>'
  };
  H.icon = function (n, s) {
    s = s || 22;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (P[n] || '') + '</svg>';
  };

  // ------------------------------------------------------------------ demo circle (virtual friends)
  H.demoLink = function () {
    var me = (H.N && H.N.loc) || { lat: 35.6892, lon: 51.3890 };
    var now = Date.now(), tt = now / 1000;
    function off(d, brg) {
      var dd = d / 6371008.8, b = brg * RAD, la1 = me.lat * RAD, lo1 = me.lon * RAD;
      var la2 = Math.asin(Math.sin(la1) * Math.cos(dd) + Math.cos(la1) * Math.sin(dd) * Math.cos(b));
      var lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(dd) * Math.cos(la1), Math.cos(dd) - Math.sin(la1) * Math.sin(la2));
      return [la2 / RAD, lo2 / RAD];
    }
    var a = off(820 + Math.sin(tt / 7) * 120, (40 + tt * 1.5) % 360), b = off(12400, 285), c = off(3100, 150);
    return {
      id: 'demo', demo: true, name: H.t('demo_name'), code: 'DEMOCODE22', share: true, until: 0,
      mem: [
        { id: 'd1', n: 'Sara', m: '🦊', h: 1, a: a[0], o: a[1], c: 9, t: now - 4000, s: now - 4000, b: 72, v: 1.2, x: 0 },
        { id: 'd2', n: 'Reza', m: '', h: 1, a: b[0], o: b[1], c: 25, t: now - 90000, s: now - 90000, b: 41, v: 0, x: 0 },
        { id: 'd3', n: 'Mina', m: '🐱', h: 1, a: c[0], o: c[1], c: 14, t: now - 1500000, s: now - 1500000, b: 18, v: 0, x: 0 }
      ]
    };
  };

  // ------------------------------------------------------------------ browser preview backend (used only without the Android shell)
  if (!NAT) {
    Mock = (function () {
      var st = {
        me: { id: 'mock01', name: 'Ali', emoji: '' }, settings: { mode: 'balanced', bg: true, broker: '', ringOk: true, pin: false }, links: [],
        loc: { lat: 35.6892, lon: 51.3890, acc: 6, ts: Date.now() }, conn: { s: 'on', broker: 'broker.emqx.io', n: 2, list: [{ u: 'broker.emqx.io · wss', s: 'on', f: 0, ms: 420 }, { u: 'broker.hivemq.com · ssl', s: 'on', f: 0, ms: 610 }, { u: 'test.mosquitto.org · tcp', s: 'off', f: 2, ms: 0 }] }, net: true,
        perm: { loc: true, bg: false, notif: true, gps: true, sms: false, rsms: false }, svc: false, ringing: false, safety: 0, now: Date.now()
      };
      var ui = '{}', pin = '';
      try { ui = localStorage.getItem('hamsu_ui') || '{}'; } catch (e) { /* ignore */ }
      var ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      function code() { var s = ''; for (var i = 0; i < 10; i++) s += ALPHA.charAt(Math.floor(Math.random() * ALPHA.length)); return s; }
      function push() { setTimeout(function () { st.now = Date.now(); if (window.__n) window.__n.s(JSON.parse(JSON.stringify(st))); }, 30); }
      function evt(o) { setTimeout(function () { if (window.__n) window.__n.e(o); }, 60); }
      function find(id) { for (var i = 0; i < st.links.length; i++) if (st.links[i].id === id) return st.links[i]; return null; }
      function add(c2, name, members) {
        var l = { id: 'r' + Math.random().toString(16).slice(2, 12), name: name || 'Circle', code: c2, share: true, until: 0, created: Date.now(), mem: members || [] };
        st.links.push(l); return l;
      }
      var api = {
        'state': function () { st.now = Date.now(); return st; },
        'ui.get': function () { return ui; },
        'ui.set': function (a, raw) { ui = raw; try { localStorage.setItem('hamsu_ui', raw); } catch (e) { /* ignore */ } return {}; },
        'link.create': function (a) { var l = add(code(), a.name); evt({ t: 'link', ok: true, id: l.id, created: true }); push(); return {}; },
        'link.join': function (a) {
          var c2 = String(a.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (c2.length !== 10) { evt({ t: 'link', ok: false, err: 'bad' }); return {}; }
          var now = Date.now();
          var l = add(c2, a.name, [{ id: 'm1', n: 'Sara', m: '🦊', h: 1, a: 35.6951, o: 51.3951, c: 8, t: now - 5000, s: now - 5000, b: 64, v: 0, x: 0 }]);
          evt({ t: 'link', ok: true, id: l.id }); push(); return {};
        },
        'link.del': function (a) { st.links = st.links.filter(function (l) { return l.id !== a.id; }); push(); return {}; },
        'link.name': function (a) { var l = find(a.id); if (l) l.name = a.name; push(); return {}; },
        'link.share': function (a) { var l = find(a.id); if (l) { l.share = !!a.on; l.until = a.on && a.min ? Date.now() + a.min * 60000 : 0; } push(); return {}; },
        'share.stop': function () { st.links.forEach(function (l) { l.share = false; l.until = 0; }); push(); return {}; },
        'me': function (a) { st.me.name = a.name || st.me.name; st.me.emoji = a.emoji || ''; push(); return {}; },
        'mem.alias': function (a) { var l = find(a.link); if (l) l.mem.forEach(function (m) { if (m.id === a.id) m.al = a.v; }); push(); return {}; },
        'mem.hide': function (a) { var l = find(a.link); if (l) l.mem.forEach(function (m) { if (m.id === a.id) m.hid = a.on ? 1 : 0; }); push(); return {}; },
        'mem.prox': function (a) { var l = find(a.link); if (l) l.mem.forEach(function (m) { if (m.id === a.id) m.px = a.m; }); push(); return {}; },
        'event': function () { return { ok: true }; },
        'mode': function (a) { st.settings.mode = a.v; push(); return {}; },
        'bg': function (a) { st.settings.bg = !!a.on; push(); return {}; },
        'broker': function (a) { st.settings.broker = a.v; push(); return {}; },
        'mem.far': function (a) { var l = find(a.link); if (l) l.mem.forEach(function (m) { if (m.id === a.id) m.fr = a.m; }); push(); return {}; },
        'mem.watch': function (a) { var l = find(a.link); if (l) l.mem.forEach(function (m) { if (m.id === a.id) m.wo = a.m; }); push(); return {}; },
        'ringok': function (a) { st.settings.ringOk = !!a.on; push(); return {}; },
        'ring.stop': function () { st.ringing = false; push(); return {}; },
        'safety.start': function (a) { st.safety = Date.now() + a.min * 60000; push(); return {}; },
        'safety.ok': function () { st.safety = 0; push(); return {}; },
        'pin.set': function (a) { pin = a.pin; st.settings.pin = true; push(); return {}; },
        'pin.check': function (a) { return { ok: !pin || a.pin === pin }; },
        'pin.clear': function (a) { if (!pin || a.pin === pin) { pin = ''; st.settings.pin = false; push(); return { ok: true }; } return { ok: false }; },
        'meet': function () { return { ok: true }; },
        'zones': function () { return {}; },
        'perm.bgloc': function () { st.perm.bg = true; push(); return {}; },
        'trail': function (a) {
          var l = find(a.link), out = [], now = Date.now(), base = l && l.mem.filter(function (m) { return m.id === a.id; })[0];
          if (!base) return [];
          for (var i = 12; i >= 0; i--) out.push([now - i * 45000, base.a - i * 0.00045, base.o - i * 0.0006 + Math.sin(i) * 0.00012]);
          return out;
        },
        'perm.sms': function () { st.perm.sms = true; st.perm.rsms = true; push(); return {}; },
        'sms.set': function (a) { var l = find(a.link); if (l) { l.smsOn = !!a.on; l.sms = a.nums || []; } push(); return {}; },
        'diag': function () { return { src: 'rotation', hz: 28, acc: 3, rv: true, mag: true, accel: true, gyro: true }; },
        'paste': function () { return { v: '' }; },
        'ver': function () { return { v: '1.0.0-preview', sdk: 0, pkg: 'ir.hamsu.compass' }; },
        'reset': function () { st.links = []; ui = '{}'; try { localStorage.removeItem('hamsu_ui'); } catch (e) { /* ignore */ } push(); return {}; }
      };
      return {
        invoke: function (cmd, raw) {
          var a = {};
          try { a = JSON.parse(raw); } catch (e) { /* raw string */ }
          var f = api[cmd];
          var r = f ? f(a || {}, raw) : { ok: true };
          return typeof r === 'string' ? r : JSON.stringify(r);
        }
      };
    })();
    // simulated compass in the browser
    setInterval(function () {
      var tt = Date.now() / 1000;
      H.heading = (40 + 30 * Math.sin(tt / 4) + 8 * Math.sin(tt * 1.3) + 360) % 360;
      H.hAcc = 3;
      H.emit('heading', H.heading);
    }, 50);
  }

  // ------------------------------------------------------------------ events coming from Android
  window.__n = {
    s: function (st) {
      H.N = st;
      if (st && st.loc) H.loc = st.loc;
      H.emit('state', st);
      if (st && st.evq) { for (var i = 0; i < st.evq.length; i++) H.emit('event', st.evq[i]); }
    },
    h: function (d, a) { H.heading = d; H.hAcc = a; H.hAt = Date.now(); H.emit('heading', d); },
    e: function (ev) { H.emit('event', ev); },
    v: function (vis) { H.visible = !!vis; H.emit('vis', H.visible); },
    ns: function () { H.noSensor = true; H.emit('state', H.N); }
  };
})();
