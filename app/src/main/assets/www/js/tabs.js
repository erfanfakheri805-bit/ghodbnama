/* The four main screens and their actions. */
(function () {
  'use strict';
  var H = window.H, U = H.U, t = H.t, esc = H.esc, A = H.A, R = H.R, icon = H.icon;
  var alerts = H.alerts = [];
  var lastCenter = null, lastGuide = null, offSince = 0, permAsk = {};
  var hist = { key: null, a: [] };

  function put(id, html) {
    var e = U.$(id);
    if (!e || e.__h === html) return;
    e.__h = html;
    e.innerHTML = html;
  }
  function pad2(n) { return ('0' + n).slice(-2); }
  function hhmm(ts) { var d = new Date(ts); return H.nf(pad2(d.getHours()) + ':' + pad2(d.getMinutes())); }
  H.hhmm = hhmm;
  function distText(lat, lon) {
    var me = U.myLoc();
    if (!me || lat == null) return '';
    return H.fmtDistS(H.dist(me.lat, me.lon, lat, lon));
  }
  function speedText(v) {
    return H.S.units === 'imperial' ? H.nf(Math.round(v * 2.23694)) + ' ' + t('u_mph') : H.nf(Math.round(v * 3.6)) + ' ' + t('u_kmh');
  }

  /** How ready this phone is to be found when it is lost (0..6). */
  H.protScore = function () {
    var n = U.net(), st = n.settings || {}, p = U.perm(), ok = [], now = Date.now();
    ok.push(!!st.bg);
    ok.push(!!p.bg);
    ok.push(!!p.notif);
    ok.push(!!st.pin);
    ok.push(st.ringOk !== false);
    ok.push((n.links || []).some(function (l) { return l.share && (!l.until || l.until > now); }));
    return { ok: ok, n: ok.filter(Boolean).length, total: ok.length };
  };

  // ------------------------------------------------------------------ header + dock
  function renderTop() {
    var n = U.net(), cn = n.conn || { s: 'off' }, has = (n.links || []).length > 0;
    var chip = '';
    if (has) {
      var cls = cn.s === 'on' ? 'on' : (cn.s === 'connecting' ? 'wait' : 'off');
      var txt = cn.s === 'on' ? t('c_on') : (cn.s === 'connecting' ? t('c_wait') : t('c_off'));
      chip = '<div class="conn ' + cls + '" data-a="conn-open"><i></i>' + esc(txt) + '</div>';
    }
    put('top', '<div class="brand"><div class="mark" style="color:var(--on-accent)">' + icon('nav', 19) + '</div><b>' + esc(t('app')) + '</b></div>' + chip);
  }
  function renderDock() {
    var tabs = [['compass', 'compass', 'tab_compass'], ['links', 'users', 'tab_circles'], ['places', 'pin', 'tab_places'], ['settings', 'sliders', 'tab_settings']];
    put('dock', tabs.map(function (x) {
      return '<div class="dk' + (H.S.tab === x[0] ? ' on' : '') + '" data-a="tab" data-v="' + x[0] + '"><div class="pill">' + icon(x[1], 22) + '</div>' + esc(t(x[2])) + '</div>';
    }).join(''));
  }

  R.all = function () {
    U.updateFilters();
    var n = U.net();
    if (n.conn && n.conn.s !== 'off') offSince = 0;
    else if (!offSince) offSince = Date.now();
    renderTop();
    renderDock();
    var tab = H.S.tab;
    if (tab === 'compass') R.compass();
    else if (tab === 'links') R.links();
    else if (tab === 'places') R.places();
    else R.settings();
  };

  // ------------------------------------------------------------------ compass screen
  H.buildCompass = function () {
    U.$('tab-compass').innerHTML = '<div id="banners"></div><div id="dial"></div><div id="guide" class="guide hide"></div><div id="tcard"></div><div class="chips" id="chips"></div><div id="starter"></div>';
    H.Dial.mount(U.$('dial'));
  };

  function banner(cls, ic, text, extra) {
    return '<div class="banner ' + cls + '"><div class="ic">' + icon(ic, 20) + '</div><div class="tx">' + esc(text) + '</div>' + (extra || '') + '</div>';
  }

  function alertInfo(a) {
    var cls, ic, txt;
    switch (a.kind) {
      case 'near': cls = 'good'; ic = 'pin'; txt = t('al_near', { name: a.name }); break;
      case 'far': cls = 'warn'; ic = 'alert'; txt = t('al_far', { name: a.name }); break;
      case 'lost': cls = 'bad'; ic = 'power'; txt = t('al_lost' + (a.r || 0), { name: a.name }); break;
      case 'back': cls = 'good'; ic = 'check'; txt = t('al_back', { name: a.name }); break;
      case 'zone': cls = 'warn'; ic = 'target'; txt = t(a.zin ? 'al_zin' : 'al_zout', { name: a.name, zone: a.zone }); break;
      case 'meet': cls = 'good'; ic = 'flag'; txt = t('al_meet', { name: a.name, p: a.lb || '' }); break;
      case 'safety': cls = 'bad'; ic = 'timer'; txt = t(a.stage === 'warn' ? 'al_safe_warn' : 'al_safe_sos'); break;
      case 'locate': cls = 'good'; ic = 'gps'; txt = t('al_locate', { name: a.name }); break;
      case 'ring': cls = 'bad'; ic = 'volume'; txt = t('al_ring', { name: a.name }); break;
      default:
        cls = a.ty >= 4 ? 'bad' : 'good'; ic = a.ty >= 4 ? 'alert' : 'bell'; txt = a.name + ': ' + t('ev' + a.ty);
    }
    return { cls: cls, ic: ic, txt: txt };
  }
  H.alertText = function (a) { return alertInfo(a).txt; };

  function alertBanner(a) {
    var f = alertInfo(a);
    var show = ((a.link && a.mid) || a.kind === 'meet') ? '<button class="btn sm ghost" data-a="alert-show" data-i="' + a.i + '">' + esc(t('show')) + '</button>' : '';
    return '<div class="banner ' + f.cls + '"><div class="ic">' + icon(f.ic, 20) + '</div><div class="tx">' + esc(f.txt) + '</div>' + show +
      '<button class="ibtn sm" style="margin-inline-start:6px" data-a="alert-x" data-i="' + a.i + '">' + icon('x', 16) + '</button></div>';
  }

  function banners() {
    var n = U.net(), p = U.perm(), out = '', now = Date.now();
    alerts = H.alerts = alerts.filter(function (a) { return now - a.ts < 900000; });
    if (n.ringing) out += banner('bad', 'volume', t('b_ringing'), '<button class="btn sm" data-a="ring-stop">' + esc(t('stop')) + '</button>');
    if (n.safety && n.safety > now) {
      out += banner('warn', 'timer', t('b_safety', { t: H.fmtDur((n.safety - now) / 1000) }), '<button class="btn sm" data-a="safety-ok">' + esc(t('im_ok')) + '</button>');
    }
    alerts.slice(-2).reverse().forEach(function (a) { out += alertBanner(a); });
    if (!p.loc) out += banner('warn', 'gps', t('b_loc'), '<button class="btn sm" data-a="perm-loc">' + esc(t('allow')) + '</button>');
    else if (!p.gps) out += banner('warn', 'gps', t('b_gps'));
    else if (!U.myLoc()) out += banner('', 'gps', t('b_finding'));
    if (n.net === false) out += banner('warn', 'wifi', t('b_nonet'));
    if (H.noSensor) out += banner('bad', 'compass', t('b_nosensor'));
    else if (H.native && H.heading != null && H.hAcc <= 1) out += banner('warn', 'refresh', t('b_calib'));
    if (!H.noSensor && H.native && H.visible && now - Math.max(H.hAt || 0, H.t0) > 3500) {
      out += banner('warn', 'compass', t('b_sensor_stall'), '<button class="btn sm ghost" data-a="diag-open">' + esc(t('open')) + '</button>');
    }
    if ((n.links || []).length && n.conn && n.conn.s === 'off' && offSince && now - offSince > 7000) {
      out += banner('warn', 'wifi', t('b_offline'), '<button class="btn sm ghost" data-a="conn-retry">' + esc(t('retry')) + '</button>');
    }
    return out;
  }

  function dialItems(tg) {
    var me = U.myLoc(), out = [], cur = H.S.target || { k: 'n' };
    if (!me) return out;
    U.links().forEach(function (l) {
      U.visible(l).forEach(function (m) {
        if (!m.h || m.x) return;
        var q = U.mpos(l.id, m);
        out.push({
          id: l.id + ':' + m.id, bearing: H.bearing(me.lat, me.lon, q.lat, q.lon), label: m.m || H.initial(U.name(m)),
          color: H.hue(m.id), sel: cur.k === 'm' && cur.link === l.id && cur.id === m.id, stale: U.mstate(m) !== 'live'
        });
      });
    });
    if (tg && tg.fixed) {
      out.push({ id: 't:' + tg.k, bearing: H.bearing(me.lat, me.lon, tg.lat, tg.lon), label: tg.emoji, color: 'var(--a2)', sel: true });
    }
    return out;
  }

  /** -1 closer, 1 farther, 0 unknown (based on the last ~10 seconds) */
  function trendFor(tg, nav) {
    var key = tg.k + ':' + (tg.id || '') + (tg.link || ''), now = Date.now(), a = hist.a;
    if (hist.key !== key) { hist.key = key; hist.a = a = []; }
    if (!a.length || now - a[a.length - 1].t >= 1000) {
      a.push({ t: now, d: nav.dist });
      while (a.length && now - a[0].t > 15000) a.shift();
    }
    if (a.length >= 4 && now - a[0].t >= 5000) {
      var dd = nav.dist - a[0].d;
      if (dd < -3) return -1;
      if (dd > 3) return 1;
    }
    return 0;
  }

  function updateLive() {
    var tg = U.target(), nav = U.nav(tg), h = H.heading, c;
    if (tg && nav) {
      var d = H.fmtDist(nav.dist), gone = tg.m && U.isGone(tg.m), tr = (tg.m && gone) ? 0 : trendFor(tg, nav);
      var sub = nav.close && !gone ? esc(t('very_close')) : esc(H.dir8(nav.bearing)) + ' ' + H.nf(Math.round(nav.bearing) % 360) + '°' +
        (tr ? '<span class="trd ' + (tr < 0 ? 'dn' : 'up') + '">' + (tr < 0 ? '↓' : '↑') + '</span>' : '');
      c = '<div class="nm ell">' + esc(tg.name) + '</div><div class="big">' + d.v + '<small>' + esc(d.u) + '</small></div><div class="sub">' + sub + '</div>' +
        (gone ? '<div class="sub gonet">' + esc(t('last_known')) + '</div>' : '');
    } else if (tg) {
      c = '<div class="nm ell">' + esc(tg.name) + '</div><div class="sub">' + esc(tg.lat == null ? t('st_noloc') : t('b_finding_s')) + '</div>';
    } else {
      var hh = h == null ? 0 : Math.round(h) % 360;
      c = '<div class="big">' + H.nf(hh) + '°</div><div class="sub">' + esc(h == null ? t('c0') : H.dir8(hh)) + '</div>';
    }
    if (c !== lastCenter) { lastCenter = c; H.Dial.setCenter(c); }
    H.Dial.setUnc(nav ? nav.unc : 0, !!(nav && nav.close));

    var g = U.$('guide'), gh = '', gc = 'guide hide';
    if (tg && nav && nav.close) {
      gc = 'guide';
      gh = '<span style="display:inline-flex">' + icon('target', 18) + '</span>' + esc(t('g_close', { n: H.nf(Math.max(1, Math.round(nav.sig))) }));
    } else if (tg && nav && h != null) {
      var rel = H.norm180(nav.bearing - h), a = Math.abs(rel), n = H.nf(Math.round(a));
      var txt = a < 6 ? t('g_ahead') : (a > 160 ? t('g_back') : (rel > 0 ? t('g_right', { n: n }) : t('g_left', { n: n })));
      gc = 'guide' + (a < 6 ? ' al' : '');
      gh = '<span style="display:inline-flex;transform:rotate(' + Math.round(rel) + 'deg)">' + icon('nav', 18) + '</span>' + esc(txt);
    }
    if (gh !== lastGuide) { lastGuide = gh; g.innerHTML = gh; }
    if (g.className !== gc) g.className = gc;
  }
  H.updateLive = updateLive;

  function tile(act, ic, label, cls) {
    return '<div class="ab' + (cls ? ' ' + cls : '') + '" data-a="' + act + '"><i>' + icon(ic, 21) + '</i><span>' + esc(label) + '</span></div>';
  }

  function etaTags(nav) {
    if (!nav) return '';
    var out = '', d = nav.dist;
    if (d < 6000) out += U.tag('🚶 ≈ ' + H.fmtDur(d / 1.35), '');
    if (d >= 1000 && d < 300000) out += U.tag('🚗 ≈ ' + H.fmtDur(d / 11.1), '');
    return out;
  }

  function targetCard(tg, nav) {
    if (!tg) return '';
    var sub = '', metas = '', grid = '', lead, notice = '', trailing;
    if (tg.k === 'm') {
      var m = tg.m, ms = U.mstate(m), gone = U.isGone(m), at = m.s || m.t || 0;
      sub = tg.circle;
      metas = U.stateTag(m);
      if (m.h && m.c) metas += U.tag('±' + H.fmtDistS(m.c), '');
      if (m.b >= 0) metas += U.tag('🔋 ' + H.nf(m.b) + '%', m.b <= 15 ? 'bad' : (m.b <= 30 ? 'warn' : ''));
      if (m.v >= 1 && !gone) metas += U.tag(speedText(m.v), '');
      metas += etaTags(nav);
      lead = U.av(m.id, tg.name, tg.emoji, ms);
      trailing = '<button class="ibtn" data-a="tgt-menu">' + icon('more', 20) + '</button>';
      if (gone || ms === 'stopped' || ms === 'noloc') {
        var key = ms === 'off' ? 'note_off' : (ms === 'bat' ? 'note_bat' : (ms === 'air' ? 'note_air' : (ms === 'stopped' ? 'note_stopped' : (ms === 'noloc' ? 'note_noloc' : 'note_stale'))));
        notice = '<div class="note bad"><div class="ic">' + icon(ms === 'stopped' ? 'pause' : 'power', 18) + '</div><div class="grow">' + esc(t(key, { t: hhmm(at) })) +
          (gone && !m.wo ? '<br><button class="btn sm" data-a="tgt-watch">' + icon('bell', 16) + esc(t('watch_btn')) + '</button>' : (gone ? '<br><span class="muted">' + esc(t('watch_on')) + '</span>' : '')) + '</div></div>';
      }
      grid = tile('tgt-map', 'map', t('maps')) + tile('tgt-radar', 'radar', t('radar')) + tile('tgt-msg', 'send', t('message')) +
        tile('tgt-locate', 'gps', t('locate')) + tile('tgt-ring', 'volume', t('ring')) +
        tile('tgt-prox', 'bell', t('alerts'), (m.px || m.fr || m.wo) ? 'on' : '');
    } else {
      sub = tg.k === 'q' ? t('qibla_sub') : t('saved_place');
      if (tg.k === 'q') metas = U.tag(t('qibla_tag'), 'acc');
      metas += etaTags(nav);
      lead = '<div class="av" style="background:var(--surface2);font-size:23px">' + esc(tg.emoji) + '</div>';
      trailing = tg.k === 'q' ? '<button class="ibtn" data-a="tgt-clear">' + icon('x', 18) + '</button>' : '<button class="ibtn" data-a="tgt-menu">' + icon('more', 20) + '</button>';
      grid = tile('tgt-map', 'map', t('maps')) + tile('tgt-radar', 'radar', t('radar')) + tile('tgt-share', 'share', t('share'));
    }
    return '<div class="card tcard"><div class="row">' + lead + '<div class="grow" style="margin:0 12px"><div class="h2 ell">' + esc(tg.name) + '</div><div class="muted small ell">' + esc(sub) + '</div></div>' +
      trailing + '</div>' + notice + (metas ? '<div class="meta">' + metas + '</div>' : '') + '<div class="agrid">' + grid + '</div></div>';
  }

  function chips() {
    var cur = H.S.target || { k: 'n' }, h = '';
    function chip(on, lead, name, sub, attrs) {
      return '<div class="chip' + (on ? ' on' : '') + '" ' + attrs + '>' + lead + '<div><div>' + esc(name) + '</div>' + (sub ? '<div class="xs muted">' + esc(sub) + '</div>' : '') + '</div></div>';
    }
    h += chip(cur.k === 'n', '<div class="ci">' + icon('compass', 18) + '</div>', t('north'), '', 'data-a="pick" data-k="n"');
    h += chip(cur.k === 'q', '<div class="ci">🕋</div>', t('qibla'), distText(H.QIBLA.lat, H.QIBLA.lon), 'data-a="pick" data-k="q"');
    U.links().forEach(function (l) {
      U.visible(l).forEach(function (m) {
        var q = m.h ? U.mpos(l.id, m) : null;
        var sub = m.h ? ((U.isGone(m) ? '📴 ' : '') + distText(q.lat, q.lon)) : t('st_noloc');
        h += chip(cur.k === 'm' && cur.link === l.id && cur.id === m.id, U.av(m.id, U.name(m), m.m, U.mstate(m), 'sm'), U.name(m), sub,
          'data-a="pick" data-k="m" data-l="' + esc(l.id) + '" data-id="' + esc(m.id) + '"');
      });
    });
    (H.S.places || []).forEach(function (p) {
      h += chip(cur.k === 'p' && cur.id === p.id, '<div class="ci">' + esc(p.icon || '📍') + '</div>', p.name, distText(p.lat, p.lon), 'data-a="pick" data-k="p" data-id="' + esc(p.id) + '"');
    });
    h += chip(false, '<div class="ci">' + icon('plus', 18) + '</div>', t('add_friend'), '', 'data-a="tab" data-v="links"');
    return h;
  }

  function starter() {
    if (H.S.done.starter) return '';
    var p = U.perm(), ls = U.net().links || [];
    var s1 = p.loc, s2 = ls.length > 0;
    var s3 = !!H.S.done.shared || ls.some(function (l) { return (l.mem || []).length > 0; });
    var s4 = (H.S.target || {}).k === 'm';
    function row(done, n, text, extra) {
      return '<div class="st' + (done ? ' done' : '') + '"><div class="n">' + (done ? icon('check', 15) : H.nf(n)) + '</div><div class="tx grow">' + esc(text) + '</div>' + (done ? '' : (extra || '')) + '</div>';
    }
    return '<div class="card steps m12"><div class="row"><div class="h2 grow">' + esc(t('start_title')) + '</div><button class="ibtn sm" data-a="starter-x">' + icon('x', 16) + '</button></div>' +
      row(s1, 1, t('start_1'), '<button class="btn sm" data-a="perm-loc">' + esc(t('allow')) + '</button>') +
      row(s2, 2, t('start_2'), '<button class="btn sm" data-a="create-open">' + esc(t('create')) + '</button><button class="btn sm ghost" style="margin-inline-start:6px" data-a="join-open">' + esc(t('join')) + '</button>') +
      row(s3, 3, t('start_3'), '') + row(s4, 4, t('start_4'), '') + '</div>';
  }

  R.compass = function () {
    var tg = U.target(), nav = U.nav(tg);
    put('banners', banners());
    H.Dial.setItems(dialItems(tg));
    lastCenter = null; lastGuide = null;
    updateLive();
    put('tcard', targetCard(tg, nav));
    put('chips', chips());
    put('starter', starter());
  };

  // ------------------------------------------------------------------ circles screen
  function sharingActive(l) { return l.share && (!l.until || l.until > Date.now()); }

  function memberRow(l, m) {
    var st = U.mstate(m), sub = [];
    sub.push(U.stateText(m));
    if (m.h && !m.x) { var q = U.mpos(l.id, m), d = distText(q.lat, q.lon); if (d) sub.push(d); }
    if (m.b >= 0) sub.push('🔋 ' + H.nf(m.b) + '%');
    return '<div class="mrow" data-a="pick" data-k="m" data-l="' + esc(l.id) + '" data-id="' + esc(m.id) + '">' + U.av(m.id, U.name(m), m.m, st) +
      '<div class="grow" style="margin:0 12px"><div class="b ell">' + esc(U.name(m)) + '</div><div class="muted xs ell">' + esc(sub.join(' · ')) + '</div></div>' +
      '<button class="ibtn" data-a="mem-menu" data-l="' + esc(l.id) + '" data-id="' + esc(m.id) + '">' + icon('more', 18) + '</button></div>';
  }

  function circleCard(l) {
    var mem = U.visible(l), act = sharingActive(l);
    var h = '<div class="card"><div class="row"><div class="grow"><div class="h2 ell">' + esc(l.name) + (l.demo ? ' ' + U.tag(t('demo'), 'acc') : '') + '</div>' +
      '<div class="muted small">' + esc(t('members_n', { n: H.nf(mem.length) })) + '</div></div>' +
      (l.demo ? '' : '<button class="ibtn" data-a="circle-menu" data-l="' + esc(l.id) + '">' + icon('more', 20) + '</button>') + '</div>';
    if (!mem.length) {
      h += '<div class="hint tc m12">' + esc(t('wait_friends')) + '</div><div class="code-box m8">' + esc(U.fmtCode(l.code)) + '</div>' +
        '<div class="acts"><button class="btn sm" data-a="code-share" data-l="' + esc(l.id) + '">' + icon('share', 16) + esc(t('share_code')) + '</button>' +
        '<button class="btn sm ghost" data-a="code-copy" data-l="' + esc(l.id) + '">' + icon('copy', 16) + esc(t('copy')) + '</button></div>';
    } else {
      h += '<div class="m8">' + mem.map(function (m) { return memberRow(l, m); }).join('') + '</div>';
    }
    if (!l.demo) {
      h += '<div class="row m12" style="padding-top:12px;border-top:1px solid var(--line)"><div class="grow"><div class="b small">' + esc(t('share_me')) + '</div><div class="muted xs">' +
        esc(act ? (l.until ? t('until', { t: hhmm(l.until) }) : t('sharing_on')) : t('sharing_off')) + '</div></div>' + U.sw(act, 'share-toggle', { l: l.id }) + '</div>';
      h += '<div class="msgs">';
      for (var i = 0; i < 6; i++) h += '<span class="tag' + (i >= 4 ? ' urgent' : '') + '" data-a="send-ev" data-l="' + esc(l.id) + '" data-ty="' + i + '">' + esc(t('ev' + i)) + '</span>';
      h += '</div>';
    }
    return h + '</div>';
  }

  R.links = function () {
    var ls = U.links(), n = U.net(), now = Date.now();
    var h = '<div class="row"><div class="h1 grow">' + esc(t('tab_circles')) + '</div><button class="btn sm ghost" data-a="join-open">' + icon('link', 16) + esc(t('join')) + '</button>' +
      '<button class="btn sm" style="margin-inline-start:8px" data-a="create-open">' + icon('plus', 16) + esc(t('create')) + '</button></div><div class="m12"></div>';
    if (!ls.length) {
      h += '<div class="empty">' + H.ART.circles + '<div class="h2">' + esc(t('empty_c_t')) + '</div><div class="muted">' + esc(t('empty_c_s')) + '</div>' +
        '<div class="m16"><button class="btn block" data-a="create-open">' + icon('plus', 18) + esc(t('create_circle')) + '</button>' +
        '<button class="btn ghost block m8" data-a="join-open">' + icon('link', 18) + esc(t('join_circle')) + '</button></div></div>';
    } else {
      ls.forEach(function (l) { h += circleCard(l); });
    }
    var sf = n.safety && n.safety > now;
    h += '<div class="list m16">' + U.li({ ic: 'timer', t: t('safety_t'), s: sf ? t('safety_running', { t: H.fmtDur((n.safety - now) / 1000) }) : t('safety_s'), a: 'safety-open' }) +
      U.li({ ic: 'shield', t: t('prot_t'), s: t('prot_row', { n: H.nf(H.protScore().n), m: H.nf(H.protScore().total) }), a: 'prot-open' }) + '</div>';
    put('tab-links', h);
  };

  // ------------------------------------------------------------------ places screen
  function placeRow(o) {
    var me = U.myLoc(), sub = '';
    if (me && o.lat != null) {
      var b = H.bearing(me.lat, me.lon, o.lat, o.lon);
      sub = H.fmtDistS(H.dist(me.lat, me.lon, o.lat, o.lon)) + ' · ' + H.dir8(b);
    }
    if (o.extra) sub += (sub ? ' · ' : '') + o.extra;
    return U.li({
      a: 'pick', d: o.d, pre: '<div class="ic" style="font-size:20px">' + esc(o.emoji) + '</div>', t: o.name, s: sub || o.sub, go: !o.menu,
      post: o.menu ? '<button class="ibtn sm" data-a="place-menu" data-id="' + esc(o.menu) + '">' + icon('more', 18) + '</button>' : ''
    });
  }
  R.places = function () {
    var ps = H.S.places || [], me = U.myLoc();
    var h = '<div class="row"><div class="h1 grow">' + esc(t('tab_places')) + '</div><button class="btn sm" data-a="place-add">' + icon('plus', 16) + esc(t('add')) + '</button></div>';
    h += '<div class="sec">' + esc(t('special')) + '</div><div class="list">' +
      placeRow({ d: { k: 'q' }, emoji: '🕋', name: t('qibla'), lat: H.QIBLA.lat, lon: H.QIBLA.lon, sub: t('qibla_sub') }) +
      U.li({ ic: 'share', t: t('share_my_loc'), s: me ? H.fmtCoord(me.lat, me.lon) : t('b_finding'), a: 'share-me', go: false }) + '</div>';
    h += '<div class="sec">' + esc(t('saved')) + '</div>';
    if (!ps.length) {
      h += '<div class="card tc"><div class="hint">' + esc(t('places_empty')) + '</div><div class="acts" style="justify-content:center"><button class="btn sm" data-a="place-here">' + icon('gps', 16) + esc(t('save_here')) + '</button><button class="btn sm ghost" data-a="place-add">' + icon('plus', 16) + esc(t('add_coords')) + '</button></div></div>';
    } else {
      h += '<div class="list">' + ps.map(function (p) {
        var extra = (p.zn ? '🔔' : '') + (p.shared ? ' 🚩 ' + (p.from || '') : '');
        return placeRow({ d: { k: 'p', id: p.id }, emoji: p.icon || '📍', name: p.name, lat: p.lat, lon: p.lon, menu: p.id, extra: extra.trim() });
      }).join('') + '</div><div class="acts"><button class="btn sm ghost" data-a="place-here">' + icon('gps', 16) + esc(t('save_here')) + '</button></div>';
    }
    put('tab-places', h);
  };

  // ------------------------------------------------------------------ settings screen
  var ACCENTS = [['ember', '#FF6B6B', '#FFB86B'], ['ocean', '#2DD4FF', '#5B8CFF'], ['jade', '#34E39C', '#B5F55A'], ['violet', '#B26BFF', '#FF6BD6'], ['gold', '#FFC24B', '#FF8A3D'], ['mono', '#FFFFFF', '#B9C0F0']];
  function skinArt(k) {
    var rose = '<circle cx="30" cy="30" r="24" fill="none" stroke="currentColor" stroke-opacity=".35" stroke-width="2"/>';
    var ticks = '', i;
    if (k === 'classic') for (i = 0; i < 12; i++) ticks += '<line x1="30" y1="8" x2="30" y2="' + (i % 3 === 0 ? 14 : 11) + '" stroke="currentColor" stroke-opacity=".7" stroke-width="2" transform="rotate(' + (i * 30) + ' 30 30)"/>';
    if (k === 'minimal') for (i = 0; i < 4; i++) ticks += '<line x1="30" y1="8" x2="30" y2="13" stroke="currentColor" stroke-opacity=".7" stroke-width="2.4" transform="rotate(' + (i * 90) + ' 30 30)"/>';
    if (k === 'radar') ticks = '<circle cx="30" cy="30" r="15" fill="none" stroke="currentColor" stroke-opacity=".3"/><circle cx="30" cy="30" r="6" fill="none" stroke="currentColor" stroke-opacity=".3"/><path d="M30 30 L30 6 A24 24 0 0 1 48 14 Z" fill="var(--a1)" fill-opacity=".5"/>';
    return '<svg width="54" height="54" viewBox="0 0 60 60">' + rose + ticks + '<circle cx="42" cy="18" r="4" style="fill:var(--a1)"/></svg>';
  }

  R.settings = function () {
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT' && U.$('tab-settings').contains(ae)) return;
    var n = U.net(), me = n.me || { id: 'me', name: '', emoji: '' }, st = n.settings || { mode: 'balanced', bg: true, broker: '' }, p = U.perm(), S = H.S;
    var ps = H.protScore();
    var h = '<div class="h1">' + esc(t('tab_settings')) + '</div>';

    h += '<div class="card m12"><div class="row"><div data-a="emoji-open">' + U.av(me.id || 'me', me.name, me.emoji, '', 'lg') + '</div>' +
      '<div class="grow" style="margin-inline-start:14px"><label class="lbl" style="margin:0 0 6px">' + esc(t('your_name')) + '</label>' +
      '<input class="in" id="inName" data-i="name" maxlength="24" value="' + esc(me.name) + '" placeholder="' + esc(t('your_name_ph')) + '"></div></div>' +
      '<div class="hint m8">' + esc(t('name_hint')) + '</div></div>';

    h += '<div class="card prot m12" data-a="prot-open"><div class="row"><div class="av" style="background:rgba(var(--a1rgb),.18);color:var(--a1)">' + icon('shield', 22) + '</div>' +
      '<div class="grow" style="margin:0 12px"><div class="h3">' + esc(t('prot_t')) + '</div><div class="hint">' + esc(t('prot_s')) + '</div></div>' +
      '<span class="tag ' + (ps.n >= 5 ? 'good' : (ps.n >= 3 ? 'warn' : 'bad')) + '">' + H.nf(ps.n) + '/' + H.nf(ps.total) + '</span></div>' +
      '<div class="bar"><i style="width:' + Math.round(ps.n / ps.total * 100) + '%"></i></div></div>';

    h += '<div class="sec">' + esc(t('s_sharing')) + '</div><div class="card"><div class="h3">' + esc(t('s_mode')) + '</div><div class="hint m4">' + esc(t('s_mode_sub')) + '</div><div class="m12">' +
      U.seg([['eco', t('m_eco')], ['balanced', t('m_bal')], ['precise', t('m_pre')]], st.mode, 'set-mode') + '</div></div>';
    h += '<div class="list m12">' +
      U.li({ ic: 'pin', t: t('s_bg'), s: t('s_bg_sub'), a: 'tog-bg', post: U.sw(st.bg, 'tog-bg'), go: false }) +
      U.li({ ic: 'battery', t: t('s_battery'), s: t('s_battery_sub'), a: 'battery' }) +
      U.li({ ic: 'pause', t: t('s_stop_all'), a: 'stop-all', cls: 'danger', go: false }) + '</div>';

    h += '<div class="sec">' + esc(t('s_perm')) + '</div><div class="list">' +
      U.li({ ic: 'gps', t: t('s_loc'), s: p.loc ? t('granted') : t('not_granted'), a: 'perm-loc', go: false, post: '<span class="tag ' + (p.loc ? 'good' : 'warn') + '">' + esc(p.loc ? t('on') : t('allow')) + '</span>' }) +
      U.li({ ic: 'bell', t: t('s_notif'), s: p.notif ? t('granted') : t('not_granted'), a: 'perm-notif', go: false, post: '<span class="tag ' + (p.notif ? 'good' : 'warn') + '">' + esc(p.notif ? t('on') : t('allow')) + '</span>' }) + '</div>';

    h += '<div class="sec">' + esc(t('s_look')) + '</div><div class="card"><div class="h3">' + esc(t('s_theme')) + '</div><div class="m8">' +
      U.seg([['dark', t('th_dark')], ['light', t('th_light')], ['auto', t('th_auto')]], S.theme, 'set-theme') + '</div>' +
      '<div class="h3 m16">' + esc(t('s_accent')) + '</div><div class="sw-acc">' + ACCENTS.map(function (a) {
        return '<i class="' + (S.accent === a[0] ? 'on' : '') + '" data-a="set-accent" data-v="' + a[0] + '" style="background:linear-gradient(135deg,' + a[1] + ',' + a[2] + ')"></i>';
      }).join('') + '</div>' +
      '<div class="h3 m16">' + esc(t('s_skin')) + '</div><div class="skins m8">' + [['classic', 'sk_classic'], ['minimal', 'sk_minimal'], ['radar', 'sk_radar']].map(function (k) {
        return '<div class="' + (S.skin === k[0] ? 'on' : '') + '" data-a="set-skin" data-v="' + k[0] + '">' + skinArt(k[0]) + '<div>' + esc(t(k[1])) + '</div></div>';
      }).join('') + '</div></div>';

    var curLang = H.langs.filter(function (l) { return l.id === S.lang; })[0];
    h += '<div class="list m12">' + U.li({ ic: 'globe', t: t('s_lang'), s: curLang ? curLang.name : '', a: 'lang-open' }) + '</div>';

    h += '<div class="sec">' + esc(t('s_format')) + '</div><div class="card"><div class="h3">' + esc(t('s_units')) + '</div><div class="m8">' +
      U.seg([['metric', t('un_metric')], ['imperial', t('un_imperial')]], S.units, 'set-units') + '</div>' +
      (S.lang === 'fa' || S.lang === 'ar' ? '<div class="h3 m16">' + esc(t('s_digits')) + '</div><div class="m8">' +
        U.seg([['auto', t('dg_auto')], ['latin', '123'], ['native', S.lang === 'fa' ? '۱۲۳' : '١٢٣']], S.digits, 'set-digits') + '</div>' : '') + '</div>';
    h += '<div class="list m12">' +
      U.li({ ic: 'bell', t: t('s_haptics'), a: 'tog-haptics', post: U.sw(S.haptics, 'tog-haptics'), go: false }) +
      U.li({ ic: 'radar', t: t('s_search'), s: t('s_search_sub'), a: 'tog-search', post: U.sw(S.search, 'tog-search'), go: false }) +
      U.li({ ic: 'eye', t: t('s_keepon'), s: t('s_keepon_sub'), a: 'tog-keepon', post: U.sw(S.keepOn, 'tog-keepon'), go: false }) + '</div>';

    h += '<div class="sec">' + esc(t('s_help')) + '</div><div class="list">' +
      U.li({ ic: 'help', t: t('s_guide'), s: t('s_guide_sub'), a: 'guide-open' }) +
      U.li({ ic: 'play', t: t('s_replay'), a: 'intro-replay' }) +
      U.li({ ic: 'users', t: t('s_demo'), s: t('s_demo_sub'), a: 'tog-demo', post: U.sw(S.demo, 'tog-demo'), go: false }) + '</div>';

    var cn = n.conn || { s: 'off', broker: '' };
    h += '<div class="sec">' + esc(t('s_adv')) + '</div><div class="list">' +
      U.li({ ic: 'wifi', t: t('s_diag'), s: cn.s === 'on' ? (t('c_on') + ' · ' + H.nf(cn.n || 1) + ' ' + t('diag_relays_n')) : (cn.s === 'connecting' ? t('c_wait') : t('c_off')), a: 'diag-open' }) +
      U.li({ ic: 'lock', t: t('s_server'), s: st.broker ? st.broker : t('s_server_auto'), a: 'server-open' }) +
      U.li({ ic: 'trash', t: t('s_reset'), a: 'reset', cls: 'danger', go: false }) + '</div>';

    var C = H.CFG || {};
    h += '<div class="sec">' + esc(t('s_about')) + '</div><div class="list">' +
      U.li({ ic: 'shield', t: t('s_privacy'), s: t('s_privacy_sub'), a: 'privacy-open' }) +
      U.li({ ic: 'share', t: t('s_invite'), a: 'invite', go: false }) +
      (C.rateUrl ? U.li({ ic: 'star', t: t('s_rate'), a: 'rate', go: false }) : '') +
      (C.supportUrl ? U.li({ ic: 'heart', t: t('s_support'), a: 'support', go: false }) : '') +
      (C.contactUrl ? U.li({ ic: 'send', t: t('s_contact'), a: 'contact', go: false }) : '') + '</div>' +
      '<div class="tc faint xs m24">' + esc(t('app')) + ' · v' + esc(H.version || '1.0.0') + '</div><div class="pad-b"></div>';
    put('tab-settings', h);
  };

  // ------------------------------------------------------------------ actions
  function ask(kind) {
    permAsk[kind] = (permAsk[kind] || 0) + 1;
    if (permAsk[kind] >= 3) { H.call('perm.app'); U.toast(t('open_app_settings')); } else H.call('perm.' + kind);
  }
  A['perm-loc'] = function () { ask('loc'); };
  A['perm-notif'] = function () { ask('notif'); };
  A['perm-sms'] = function () { ask('sms'); };
  A['perm-bgloc'] = function () { ask('bgloc'); U.toast(t('bgloc_hint')); };
  A['tab'] = function (el) { H.go(el.getAttribute('data-v')); H.vibrate(8); };
  A['pick'] = function (el) {
    var k = el.getAttribute('data-k');
    if (k === 'n') U.pick({ k: 'n' });
    else if (k === 'q') U.pick({ k: 'q' });
    else if (k === 'p') U.pick({ k: 'p', id: el.getAttribute('data-id') });
    else U.pick({ k: 'm', link: el.getAttribute('data-l'), id: el.getAttribute('data-id') });
  };
  A['tgt-clear'] = function () { U.pick({ k: 'n' }); };
  A['tgt-map'] = function () {
    var tg = U.target();
    if (tg && tg.lat != null) H.call('map', { lat: tg.lat, lon: tg.lon, label: tg.name });
    else U.toast(t('st_noloc'));
  };
  A['tgt-share'] = function () {
    var tg = U.target();
    if (tg && tg.lat != null) H.share(tg.name + '\n' + H.fmtCoord(tg.lat, tg.lon) + '\n' + H.mapLink(tg.lat, tg.lon));
  };
  A['tgt-menu'] = function () {
    var tg = U.target();
    if (!tg) return;
    if (tg.k === 'm') H.sheets.member(tg.link, tg.id);
    else if (tg.k === 'p') H.sheets.place(tg.id);
  };
  A['tgt-radar'] = function () { H.sheets.radar(); };
  A['tgt-msg'] = function () { var tg = U.target(); if (tg && tg.k === 'm') H.sheets.messages(tg.link, tg.id); };
  A['tgt-prox'] = function () { var tg = U.target(); if (tg && tg.k === 'm') H.sheets.alerts(tg.link, tg.id); };
  function sendCmd(ty, okKey) {
    var tg = U.target();
    if (!tg || tg.k !== 'm') return;
    if (tg.demo) { U.toast(t('demo_msg')); return; }
    var r = H.call('event', { link: tg.link, ty: ty, to: tg.id });
    if (r && r.ok) { U.toast(t(okKey)); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
  }
  A['tgt-locate'] = function () { sendCmd(7, 'locate_sent'); };
  A['tgt-ring'] = function () {
    var tg = U.target();
    if (!tg || tg.k !== 'm') return;
    U.confirm({ title: t('ring_t', { name: tg.name }), text: t('ring_q'), ok: t('ring'), onOk: function () { sendCmd(6, 'ring_sent'); } });
  };
  A['tgt-watch'] = function () {
    var tg = U.target();
    if (!tg || tg.k !== 'm') return;
    H.call('mem.watch', { link: tg.link, id: tg.id, m: 5 });
    U.toast(t('watch_on'));
  };
  A['ring-stop'] = function () { H.call('ring.stop'); };
  A['safety-ok'] = function () { H.call('safety.ok'); U.toast(t('safety_ok')); H.vibrate(20); };
  A['safety-open'] = function () { H.sheets.safety(); };
  A['prot-open'] = function () { H.sheets.protection(); };
  A['share-me'] = function () {
    var me = U.myLoc();
    if (!me) { U.toast(t('b_finding')); return; }
    H.share(t('my_loc_text') + '\n' + H.fmtCoord(me.lat, me.lon) + '\n' + H.mapLink(me.lat, me.lon));
  };
  A['starter-x'] = function () { H.S.done.starter = 1; H.saveUi(); U.render(); };
  A['alert-x'] = function (el) {
    var i = +el.getAttribute('data-i');
    H.alerts = alerts = alerts.filter(function (a) { return a.i !== i; });
    U.render();
  };
  A['alert-show'] = function (el) {
    var i = +el.getAttribute('data-i');
    var a = alerts.filter(function (x) { return x.i === i; })[0];
    if (!a) return;
    if (a.kind === 'meet' && a.pid) U.pick({ k: 'p', id: a.pid });
    else if (a.link && a.mid) U.pick({ k: 'm', link: a.link, id: a.mid });
  };
  A['conn-retry'] = function () { H.call('reconnect'); U.toast(t('c_wait')); };
  A['conn-open'] = function () { H.sheets.diag(); };
  A['diag-open'] = function () { H.sheets.diag(); };
  A['sms-open'] = function (el) { H.sheets.sms(el.getAttribute('data-l')); };

  A['create-open'] = function () { H.sheets.create(); };
  A['join-open'] = function () { H.sheets.join(); };
  A['circle-menu'] = function (el) { H.sheets.circle(el.getAttribute('data-l')); };
  A['mem-menu'] = function (el) { H.sheets.member(el.getAttribute('data-l'), el.getAttribute('data-id')); };
  A['code-share'] = function (el) { H.sheets.shareCode(el.getAttribute('data-l')); };
  A['code-copy'] = function (el) {
    var l = U.findLink(el.getAttribute('data-l'));
    if (l) { H.copy(U.fmtCode(l.code)); U.toast(t('copied')); }
  };
  A['share-toggle'] = function (el) {
    var id = el.getAttribute('data-l'), l = U.findLink(id);
    if (!l) return;
    if (sharingActive(l)) { H.call('link.share', { id: id, on: false }); U.toast(t('sharing_off')); }
    else H.sheets.shareFor(id);
    H.vibrate(10);
  };
  A['send-ev'] = function (el) {
    var id = el.getAttribute('data-l'), ty = +el.getAttribute('data-ty');
    if (U.findLink(id) && U.findLink(id).demo) { U.toast(t('demo_msg')); return; }
    function go() {
      var r = H.call('event', { link: id, ty: ty });
      if (r && r.ok) { U.toast(t('sent')); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
    }
    if (ty >= 4) U.confirm({ title: t('ev' + ty), text: t('sos_confirm'), ok: t('send'), danger: true, onOk: go });
    else go();
  };

  A['place-add'] = function () { H.sheets.placeAdd(); };
  A['place-here'] = function () {
    if (!U.myLoc()) { U.toast(t('b_finding')); return; }
    H.sheets.placeAdd(true);
  };
  A['place-menu'] = function (el) { H.sheets.place(el.getAttribute('data-id')); };

  // settings
  function setS(k, v) { H.S[k] = v; H.saveUi(); H.applyLook(); U.render(); }
  A['set-theme'] = function (el) { setS('theme', el.getAttribute('data-v')); };
  A['set-accent'] = function (el) { setS('accent', el.getAttribute('data-v')); };
  A['set-skin'] = function (el) { setS('skin', el.getAttribute('data-v')); };
  A['set-units'] = function (el) { setS('units', el.getAttribute('data-v')); H.pushNativeStrings(); };
  A['set-digits'] = function (el) { setS('digits', el.getAttribute('data-v')); H.pushNativeStrings(); H.Dial.setLabels(); };
  A['set-mode'] = function (el) { H.call('mode', { v: el.getAttribute('data-v') }); };
  A['tog-bg'] = function () { H.call('bg', { on: !((U.net().settings || {}).bg) }); };
  A['tog-ringok'] = function () { H.call('ringok', { on: (U.net().settings || {}).ringOk === false }); };
  A['tog-haptics'] = function () { setS('haptics', !H.S.haptics); H.vibrate(20); };
  A['tog-search'] = function () { setS('search', !H.S.search); if (H.S.search) U.toast(t('search_on')); H.searchTick(); };
  A['tog-keepon'] = function () { setS('keepOn', !H.S.keepOn); H.applyKeepOn(); };
  A['tog-demo'] = function () { setS('demo', !H.S.demo); if (H.S.demo) U.toast(t('demo_on')); };
  A['lang-open'] = function () { H.sheets.lang(); };
  A['emoji-open'] = function () { H.sheets.emoji(); };
  A['battery'] = function () { H.call('perm.battery'); };
  A['stop-all'] = function () {
    U.confirm({ title: t('s_stop_all'), text: t('stop_all_q'), ok: t('s_stop_all'), danger: true, onOk: function () { H.call('share.stop'); U.toast(t('sharing_off')); } });
  };
  A['server-open'] = function () { H.sheets.server(); };
  A['reset'] = function () {
    U.confirm({
      title: t('s_reset'), text: t('reset_q'), ok: t('s_reset'), danger: true,
      onOk: function () { H.call('reset'); H.S = JSON.parse(JSON.stringify(H.defaults)); H.saveUi(); setTimeout(function () { location.reload(); }, 250); }
    });
  };
  A['guide-open'] = function () { H.sheets.guide(); };
  A['privacy-open'] = function () { H.sheets.privacy(); };
  A['intro-replay'] = function () { H.Intro.open(true); };
  A['invite'] = function () {
    var C = H.CFG || {};
    H.share(t('invite_text') + (C.shareUrl ? '\n' + C.shareUrl : ''));
  };
  A['rate'] = function () { H.openUrl(H.CFG.rateUrl); };
  A['support'] = function () { H.openUrl(H.CFG.supportUrl); };
  A['contact'] = function () { H.openUrl(H.CFG.contactUrl); };
})();
