/* Bootstrap: look & feel, navigation, events coming from the Android engine. */
(function () {
  'use strict';
  var H = window.H, U = H.U, t = H.t, A = H.A;
  var TABS = ['compass', 'links', 'places', 'settings'];
  var alertSeq = 1, hiddenAt = 0, lastHead = 0, searchT = null;

  // ------------------------------------------------------------------ look & language
  H.applyLook = function () {
    var S = H.S, root = document.documentElement;
    var dark = S.theme === 'dark' || (S.theme === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    root.setAttribute('data-accent', S.accent);
    root.setAttribute('data-skin', S.skin);
    var bg = dark ? '#0B0E24' : '#F2F1FB';
    H.call('bars', { color: bg, light: !dark });
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', bg);
  };
  H.applyLang = function () {
    var root = document.documentElement;
    root.setAttribute('lang', H.S.lang);
    root.setAttribute('dir', H.isRtl() ? 'rtl' : 'ltr');
    document.title = t('app');
    H.Dial.setLabels();
    H.pushNativeStrings();
  };
  H.setLang = function (id) {
    H.S.lang = id;
    H.saveUi();
    H.applyLang();
    H.Intro.rerender();
    H.syncZones();
    U.render();
  };
  H.applyKeepOn = function () { H.call('keepon', { on: !!(H.S.keepOn && H.S.tab === 'compass') }); };

  // ------------------------------------------------------------------ navigation
  H.go = function (tab) {
    if (TABS.indexOf(tab) < 0) tab = 'compass';
    H.S.tab = tab;
    H.saveUi();
    TABS.forEach(function (n) { U.$('tab-' + n).className = 'tab' + (n === tab ? ' on' : ''); });
    U.$('main').scrollTop = 0;
    if (tab === 'compass') H.Dial.start(); else H.Dial.stop();
    H.applyKeepOn();
    H.R.all();
    H.searchTick();
  };

  // "hot / cold" vibration while searching for a target
  H.searchTick = function () {
    clearTimeout(searchT);
    if (!H.S.search || !H.visible || H.S.tab !== 'compass') return;
    var tg = U.target(), nav = U.nav(tg), next = 1500;
    if (nav && nav.dist < 400) {
      var d = nav.dist;
      next = d < 8 ? 350 : (d < 25 ? 600 : (d < 80 ? 1000 : (d < 200 ? 1600 : 2400)));
      H.call('vib', { ms: d < 8 ? 70 : 25 });
    }
    searchT = setTimeout(H.searchTick, next);
  };

  // ------------------------------------------------------------------ events from the engine
  function addMeetPlace(ev, a) {
    var pid = 'mp' + ev.ts;
    H.S.places = H.S.places || [];
    if (!U.findPlace(pid)) {
      H.S.places.push({ id: pid, name: ev.lb || t('meet_point'), lat: ev.a, lon: ev.o, icon: '🚩', shared: 1, from: ev.name || '', ts: ev.ts });
      H.saveUi();
    }
    a.pid = pid;
  }

  function resetPending() {
    var c = H.pendingLink;
    if (!c || c.closed) return;
    var b = c.el.querySelector('[data-a=join-go],[data-a=create-go]');
    if (b) { b.removeAttribute('disabled'); b.textContent = b.getAttribute('data-a') === 'join-go' ? t('join') : t('create'); }
  }

  function linkResult(ev) {
    var c = H.pendingLink;
    if (ev.ok) {
      var st = H.call('state');
      if (st && typeof st === 'object') { H.N = st; H.emit('state', st); }
      if (c && !c.closed) U.close(c);
      H.pendingLink = null;
      H.go('links');
      if (ev.dup) U.toast(t('already_in'));
      else if (ev.created) setTimeout(function () { H.sheets.shareCode(ev.id); }, 200);
      else U.toast(t('joined'));
    } else {
      resetPending();
      U.toast(ev.err === 'bad' ? t('code_bad') : t('failed'));
    }
  }

  function onEvent(ev) {
    if (!ev || !ev.t) return;
    if (ev.t === 'link') { linkResult(ev); return; }
    var a = null, zs;
    switch (ev.t) {
      case 'ev': a = { kind: 'ev', ty: ev.ty }; break;
      case 'near': a = { kind: 'near' }; break;
      case 'far': a = { kind: 'far' }; break;
      case 'lost': a = { kind: 'lost', r: ev.r || 0 }; break;
      case 'back': a = { kind: 'back' }; break;
      case 'zone': zs = String(ev.zone || '').split('|'); a = { kind: 'zone', zone: zs[0], zin: zs[1] === '1' }; break;
      case 'meet': a = { kind: 'meet', lb: ev.lb || '' }; addMeetPlace(ev, a); break;
      case 'ring': a = { kind: 'ring' }; break;
      case 'locate': a = { kind: 'locate' }; break;
      case 'safety': a = { kind: 'safety', stage: ev.stage }; break;
      default: return;
    }
    a.i = alertSeq++;
    a.ts = Date.now();
    a.name = ev.name || '';
    a.link = ev.link;
    a.mid = ev.id;
    if (a.kind === 'locate') { H.vibrate(20); return; }
    H.alerts.push(a);
    if (H.alerts.length > 8) H.alerts.shift();
    var urgent = (a.kind === 'ev' && a.ty >= 4) || a.kind === 'lost' || a.kind === 'safety' || a.kind === 'ring';
    if (urgent) { H.vibrate(120); setTimeout(function () { H.vibrate(120); }, 260); setTimeout(function () { H.vibrate(240); }, 520); } else H.vibrate(40);
    if (H.S.tab !== 'compass') U.toast(H.alertText(a));
    U.render();
  }

  H.on('event', onEvent);
  H.on('state', function () {
    U.render();
    var top = U.top();
    if (top && top.refresh && !H.touching) top.refresh();
    if (H.Intro.active()) H.Intro.refresh();
  });
  H.on('heading', function () {
    var now = Date.now();
    if (now - lastHead < 200 || H.S.tab !== 'compass') return;
    lastHead = now;
    H.updateLive();
  });
  H.on('aligned', function (a) { if (a) H.vibrate(18); });
  H.on('vis', function (v) {
    if (!v) { hiddenAt = Date.now(); clearTimeout(searchT); return; }
    H.searchTick();
    var st = U.net().settings || {};
    if (st.pin && hiddenAt && Date.now() - hiddenAt > 20000) H.pin.lock();
  });

  // ------------------------------------------------------------------ DOM events
  document.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== document && !(el.getAttribute && el.getAttribute('data-a'))) el = el.parentNode;
    if (!el || el === document) return;
    var f = A[el.getAttribute('data-a')];
    if (!f) return;
    try { f(el, e); } catch (err) { if (window.onerror) window.onerror(String(err && err.message || err), 'action:' + el.getAttribute('data-a'), 0); }
  });
  document.addEventListener('input', function (e) {
    var el = e.target, k = el.getAttribute && el.getAttribute('data-i');
    if (k === 'code') {
      var v = el.value.toUpperCase().replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/[^ABCDEFGHJKMNPQRSTUVWXYZ2-9]/g, '').slice(0, 10);
      el.value = v.length > 5 ? v.slice(0, 5) + '-' + v.slice(5) : v;
    }
  });
  document.addEventListener('change', function (e) {
    var el = e.target, k = el.getAttribute && el.getAttribute('data-i');
    if (k === 'name') {
      var me = U.net().me || {};
      H.call('me', { name: el.value.trim() || me.name, emoji: me.emoji || '' });
      U.toast(t('saved'));
    }
  });
  // never replace the DOM under a finger (a tap would get lost)
  document.addEventListener('touchstart', function () { H.touching = true; }, true);
  function endTouch() {
    setTimeout(function () { H.touching = false; if (H.needRender) U.render(); }, 350);
  }
  document.addEventListener('touchend', endTouch, true);
  document.addEventListener('touchcancel', endTouch, true);

  window.__back = function () {
    if (H.pin.active()) { if (H.pin.cancelable()) { H.pin.close(); return true; } return false; }
    if (U.hasSheet()) { U.close(); return true; }
    if (H.Intro.active()) return H.Intro.back();
    if (H.S.tab !== 'compass') { H.go('compass'); return true; }
    return false;
  };

  // ------------------------------------------------------------------ start
  function init() {
    H.loadUi();
    var vi = H.call('ver');
    H.version = vi && vi.v ? vi.v : '1.0.0';
    var st = H.call('state');
    if (st && typeof st === 'object') { H.N = st; if (st.loc) H.loc = st.loc; }
    H.applyLook();
    H.applyLang();
    H.buildCompass();
    H.syncZones();
    if (H.CFG.relayUrl && !((U.net().settings || {}).broker)) H.call('broker', { v: H.CFG.relayUrl });
    if (window.matchMedia) {
      try { window.matchMedia('(prefers-color-scheme: dark)').addListener(function () { if (H.S.theme === 'auto') H.applyLook(); }); } catch (e) { /* ignore */ }
    }
    if (!H.S.onboarded) H.Intro.open(false);
    H.go(H.S.tab || 'compass');
    if ((U.net().settings || {}).pin) H.pin.lock();
    setInterval(function () { if (H.visible) U.render(); }, 1000);
    setInterval(function () { if (H.visible && H.S.tab === 'compass') H.autoLocate(); }, 30000);
    H.autoLocate();
  }
  init();
})();
