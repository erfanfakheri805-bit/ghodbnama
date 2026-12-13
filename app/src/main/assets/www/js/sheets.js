/* Bottom sheets and the PIN pad. */
(function () {
  'use strict';
  var H = window.H, U = H.U, t = H.t, esc = H.esc, A = H.A, icon = H.icon;
  var S = H.sheets = {};
  var PLACE_ICONS = ['📍', '🚗', '🏠', '⛺', '🍽️', '🏨', '⭐', '🏫', '🏢', '🚏', '⛽', '🏥'];
  var EMOJIS = ['🙂', '😎', '🤠', '🥳', '🦊', '🐱', '🐶', '🐼', '🦁', '🐯', '🐸', '🦄', '🐻', '🐧', '🦉', '🐙', '🚗', '🏍️', '✈️', '⛵', '🌸', '🌙', '⭐', '🔥', '🎧', '📷', '⚽', '🎮', '☕', '🍕', '🍉', '🌵'];

  function D(el, k) { return el.getAttribute('data-' + k); }
  function head(title, sub) { return '<div class="h1">' + esc(title) + '</div>' + (sub ? '<p class="muted m8">' + esc(sub) + '</p>' : ''); }
  function demoBlock(l) { if (l && l.demo) { U.toast(t('demo_msg')); return true; } return false; }
  function uid() { return Math.random().toString(36).slice(2, 10); }

  S.prompt = function (o) {
    var c = U.sheet(head(o.title) + '<input class="in m12" id="pIn" maxlength="' + (o.max || 24) + '" value="' + esc(o.value || '') + '" placeholder="' + esc(o.ph || '') + '">' +
      '<div class="m16"><button class="btn block" data-a="prompt-ok">' + esc(o.ok || t('save')) + '</button></div>');
    c.onOk = o.onOk;
    return c;
  };
  A['prompt-ok'] = function () {
    var c = U.top(), v = c.el.querySelector('#pIn').value.trim(), f = c.onOk;
    U.close(c);
    if (f) f(v);
  };

  // ------------------------------------------------------------------ circles
  S.create = function () {
    var names = [t('ph_family'), t('ph_friends'), t('ph_trip'), t('ph_devices')];
    var c = U.sheet(head(t('create_circle'), t('create_sub')) + '<label class="lbl">' + esc(t('circle_name')) + '</label>' +
      '<input class="in" id="cName" maxlength="24" placeholder="' + esc(names[0]) + '">' +
      '<div class="msgs">' + names.map(function (n) { return '<span class="tag" data-a="fill-name" data-v="' + esc(n) + '">' + esc(n) + '</span>'; }).join('') + '</div>' +
      '<div class="m16"><button class="btn block" data-a="create-go">' + esc(t('create')) + '</button></div>');
    H.pendingLink = c;
  };
  A['fill-name'] = function (el) { var c = U.top(); c.el.querySelector('#cName').value = D(el, 'v'); };
  A['create-go'] = function (el) {
    var c = U.top(), inp = c.el.querySelector('#cName');
    var name = inp.value.trim() || inp.getAttribute('placeholder');
    el.setAttribute('disabled', 'disabled');
    el.textContent = t('please_wait');
    H.call('link.create', { name: name });
    setTimeout(function () { el.removeAttribute('disabled'); el.textContent = t('create'); }, 15000);
  };

  S.join = function (code) {
    var c = U.sheet(head(t('join_circle'), t('join_sub')) + '<label class="lbl">' + esc(t('code')) + '</label>' +
      '<input class="in code" id="jCode" data-i="code" maxlength="11" placeholder="XXXXX-XXXXX" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false" value="' + esc(code || '') + '">' +
      '<div class="row m8"><button class="btn sm ghost" data-a="join-paste">' + icon('paste', 16) + esc(t('paste')) + '</button></div>' +
      '<label class="lbl">' + esc(t('circle_name')) + '</label><input class="in" id="jName" maxlength="24" placeholder="' + esc(t('ph_friends')) + '">' +
      '<div class="m16"><button class="btn block" data-a="join-go">' + esc(t('join')) + '</button></div>');
    H.pendingLink = c;
  };
  A['join-paste'] = function () {
    var r = H.call('paste'), v = (r && r.v) || '', c = U.top();
    var m = String(v).toUpperCase().match(/[A-Z2-9]{5}[\s\-_]?[A-Z2-9]{5}/);
    if (m && c) { c.el.querySelector('#jCode').value = U.fmtCode(m[0].replace(/[\s\-_]/g, '')); } else U.toast(t('paste_none'));
  };
  A['join-go'] = function (el) {
    var c = U.top(), inp = c.el.querySelector('#jCode'), code = U.normCode(inp.value);
    if (!code) {
      inp.className = 'in code shake';
      setTimeout(function () { inp.className = 'in code'; }, 400);
      H.vibrate(40);
      U.toast(t('code_bad'));
      return;
    }
    var name = c.el.querySelector('#jName').value.trim() || t('ph_friends');
    el.setAttribute('disabled', 'disabled');
    el.textContent = t('please_wait');
    H.call('link.join', { code: code, name: name });
    setTimeout(function () { el.removeAttribute('disabled'); el.textContent = t('join'); }, 15000);
  };

  S.shareCode = function (id) {
    var l = U.findLink(id);
    if (!l) return;
    U.sheet(head(l.name, t('code_sub')) + '<div class="code-box m16">' + esc(U.fmtCode(l.code)) + '</div>' +
      '<div class="note warn"><div class="ic">' + icon('lock', 18) + '</div><div class="grow">' + esc(t('code_warn')) + '</div></div>' +
      '<div class="m16"><button class="btn block" data-a="code-send" data-l="' + esc(id) + '">' + icon('share', 18) + esc(t('share_code')) + '</button>' +
      '<button class="btn ghost block" data-a="code-copy2" data-l="' + esc(id) + '">' + icon('copy', 18) + esc(t('copy')) + '</button></div>');
  };
  A['code-send'] = function (el) {
    var l = U.findLink(D(el, 'l'));
    if (!l) return;
    var C = H.CFG || {};
    H.share(t('invite_code', { app: t('app'), code: U.fmtCode(l.code) }) + (C.shareUrl ? '\n' + C.shareUrl : ''));
    H.S.done.shared = 1;
    H.saveUi();
  };
  A['code-copy2'] = function (el) {
    var l = U.findLink(D(el, 'l'));
    if (l) { H.copy(U.fmtCode(l.code)); U.toast(t('copied')); }
  };

  S.circle = function (id) {
    var l = U.findLink(id);
    if (!l || demoBlock(l)) return;
    var act = l.share && (!l.until || l.until > Date.now());
    U.sheet(head(l.name) + '<div class="list m12">' +
      U.li({ ic: 'share', t: t('share_code'), a: 'code-send', d: { l: id }, go: false }) +
      U.li({ ic: 'eye', t: t('show_code'), a: 'code-show', d: { l: id } }) +
      U.li({ ic: 'edit', t: t('rename'), a: 'circle-rename', d: { l: id } }) +
      U.li({ ic: 'phone', t: t('sms_t'), s: t('sms_row', { n: H.nf((l.sms || []).length) }), a: 'sms-open', d: { l: id } }) +
      U.li({ ic: act ? 'pause' : 'play', t: act ? t('pause_sharing') : t('resume_sharing'), a: 'circle-share', d: { l: id }, go: false }) +
      U.li({ ic: 'trash', t: t('leave_circle'), a: 'circle-leave', d: { l: id }, cls: 'danger', go: false }) + '</div>');
  };
  A['code-show'] = function (el) { var id = D(el, 'l'); U.close(); S.shareCode(id); };
  A['circle-rename'] = function (el) {
    var id = D(el, 'l'), l = U.findLink(id);
    U.close();
    S.prompt({ title: t('rename'), value: l ? l.name : '', onOk: function (v) { if (v) H.call('link.name', { id: id, name: v }); } });
  };
  A['circle-share'] = function (el) {
    var id = D(el, 'l'), l = U.findLink(id);
    U.close();
    if (l && l.share && (!l.until || l.until > Date.now())) { H.call('link.share', { id: id, on: false }); U.toast(t('sharing_off')); } else S.shareFor(id);
  };
  A['circle-leave'] = function (el) {
    var id = D(el, 'l'), l = U.findLink(id);
    U.close();
    U.confirm({ title: t('leave_circle'), text: t('leave_q', { name: l ? l.name : '' }), ok: t('leave_circle'), danger: true, onOk: function () { H.call('link.del', { id: id }); U.toast(t('left')); } });
  };

  S.shareFor = function (id) {
    var opts = [[15, 'for_15'], [60, 'for_60'], [480, 'for_480'], [0, 'for_always']];
    U.sheet(head(t('share_for_t'), t('share_for_s')) + '<div class="list m12">' + opts.map(function (o) {
      return U.li({ ic: 'clock', t: t(o[1]), a: 'sf-go', d: { l: id, m: o[0] }, go: false });
    }).join('') + '</div>');
  };
  A['sf-go'] = function (el) {
    H.call('link.share', { id: D(el, 'l'), on: true, min: +D(el, 'm') });
    U.close();
    U.toast(t('sharing_on'));
  };

  // ------------------------------------------------------------------ members
  S.member = function (lid, id) {
    var l = U.findLink(lid), m = U.findMember(lid, id);
    if (!l || !m) return;
    var d = { l: lid, id: id }, has = m.h && !m.x;
    U.sheet('<div class="row">' + U.av(m.id, U.name(m), m.m, U.mstate(m)) + '<div class="grow" style="margin:0 12px"><div class="h2 ell">' + esc(U.name(m)) + '</div><div class="muted small ell">' + esc(U.stateText(m)) + '</div></div></div>' +
      '<div class="list m16">' +
      U.li({ ic: 'compass', t: t('point_here'), a: 'm-pick', d: d, go: false }) +
      U.li({ ic: 'radar', t: t('radar'), s: t('radar_sub'), a: 'm-radar', d: d }) +
      U.li({ ic: 'gps', t: t('locate'), s: t('locate_sub'), a: 'm-locate', d: d, go: false }) +
      U.li({ ic: 'volume', t: t('ring'), s: t('ring_sub'), a: 'm-ring', d: d, go: false }) +
      U.li({ ic: 'bell', t: t('alerts'), s: t('alerts_sub'), a: 'm-alerts', d: d }) + '</div>' +
      '<div class="list m12">' +
      (has ? U.li({ ic: 'map', t: t('maps'), a: 'm-map', d: d, go: false }) + U.li({ ic: 'copy', t: t('copy_coords'), a: 'm-copy', d: d, go: false }) : '') +
      U.li({ ic: 'edit', t: t('rename'), a: 'm-rename', d: d }) +
      U.li({ ic: 'x', t: t('hide_member'), a: 'm-hide', d: d, cls: 'danger', go: false }) + '</div>');
  };
  A['m-pick'] = function (el) { U.close(); U.pick({ k: 'm', link: D(el, 'l'), id: D(el, 'id') }); };
  A['m-radar'] = function (el) {
    var l = D(el, 'l'), id = D(el, 'id');
    U.close();
    H.S.target = { k: 'm', link: l, id: id };
    H.saveUi();
    setTimeout(S.radar, 120);
  };
  function cmd(el, ty, ok) {
    var l = U.findLink(D(el, 'l'));
    if (demoBlock(l)) return;
    var r = H.call('event', { link: D(el, 'l'), ty: ty, to: D(el, 'id') });
    U.close();
    if (r && r.ok) { U.toast(t(ok)); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
  }
  A['m-locate'] = function (el) { cmd(el, 7, 'locate_sent'); };
  A['m-ring'] = function (el) {
    var m = U.findMember(D(el, 'l'), D(el, 'id'));
    var l = D(el, 'l'), id = D(el, 'id');
    U.close();
    U.confirm({
      title: t('ring_t', { name: m ? U.name(m) : '' }), text: t('ring_q'), ok: t('ring'), onOk: function () {
        var r = H.call('event', { link: l, ty: 6, to: id });
        if (r && r.ok) { U.toast(t('ring_sent')); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
      }
    });
  };
  A['m-alerts'] = function (el) { var l = D(el, 'l'), id = D(el, 'id'); U.close(); setTimeout(function () { S.alerts(l, id); }, 120); };
  A['m-map'] = function (el) {
    var m = U.findMember(D(el, 'l'), D(el, 'id'));
    if (m && m.h) H.call('map', { lat: m.a, lon: m.o, label: U.name(m) });
    U.close();
  };
  A['m-copy'] = function (el) {
    var m = U.findMember(D(el, 'l'), D(el, 'id'));
    if (m && m.h) { H.copy(H.fmtCoord(m.a, m.o)); U.toast(t('copied')); }
    U.close();
  };
  A['m-rename'] = function (el) {
    var l = D(el, 'l'), id = D(el, 'id'), m = U.findMember(l, id);
    if (demoBlock(U.findLink(l))) return;
    U.close();
    S.prompt({ title: t('rename'), value: m ? U.name(m) : '', onOk: function (v) { H.call('mem.alias', { link: l, id: id, v: v }); } });
  };
  A['m-hide'] = function (el) {
    var l = D(el, 'l'), id = D(el, 'id');
    if (demoBlock(U.findLink(l))) return;
    U.close();
    U.confirm({
      title: t('hide_member'), text: t('hide_q'), ok: t('hide_member'), danger: true, onOk: function () {
        H.call('mem.hide', { link: l, id: id, on: true });
        if ((H.S.target || {}).id === id) { H.S.target = { k: 'n' }; H.saveUi(); }
      }
    });
  };

  // alerts for one member: near / far / offline watch
  var NEAR = [0, 50, 100, 250, 500, 1000], FAR = [0, 250, 500, 1000, 3000, 10000], WATCH = [0, 5, 15, 30, 60];
  S.alerts = function (lid, id) {
    var l = U.findLink(lid);
    if (!l) return;
    var ctl = U.sheet('', {});
    function seg(key, vals, cur, label) {
      return '<div class="opt m8">' + vals.map(function (v) {
        return '<span class="' + (cur === v ? 'on' : '') + '" data-a="al-set" data-k="' + key + '" data-l="' + esc(lid) + '" data-id="' + esc(id) + '" data-v="' + v + '">' + esc(v === 0 ? t('off') : label(v)) + '</span>';
      }).join('') + '</div>';
    }
    function fill() {
      var m = U.findMember(lid, id);
      if (!m) { U.close(ctl); return; }
      ctl.el.innerHTML = '<div class="grab"></div>' + head(U.name(m), t('alerts_sub')) +
        '<div class="card m12"><div class="row"><div class="ic" style="display:flex;margin-inline-end:10px">' + icon('pin', 20) + '</div><div class="h3">' + esc(t('al_t_near')) + '</div></div><div class="hint m4">' + esc(t('al_s_near')) + '</div>' +
        seg('px', NEAR, m.px || 0, function (v) { return H.fmtDistS(v); }) + '</div>' +
        '<div class="card"><div class="row"><div class="ic" style="display:flex;margin-inline-end:10px">' + icon('alert', 20) + '</div><div class="h3">' + esc(t('al_t_far')) + '</div></div><div class="hint m4">' + esc(t('al_s_far')) + '</div>' +
        seg('fr', FAR, m.fr || 0, function (v) { return H.fmtDistS(v); }) + '</div>' +
        '<div class="card"><div class="row"><div class="ic" style="display:flex;margin-inline-end:10px">' + icon('power', 20) + '</div><div class="h3">' + esc(t('al_t_off')) + '</div></div><div class="hint m4">' + esc(t('al_s_off')) + '</div>' +
        seg('wo', WATCH, m.wo || 0, function (v) { return H.nf(v) + ' ' + t('u_min'); }) + '</div>' +
        '<div class="hint m12">' + esc(t('al_bg_note')) + '</div>';
    }
    ctl.refresh = fill;
    fill();
  };
  A['al-set'] = function (el) {
    var l = D(el, 'l'), id = D(el, 'id'), k = D(el, 'k'), v = +D(el, 'v');
    if (demoBlock(U.findLink(l))) return;
    var cmdName = k === 'px' ? 'mem.prox' : (k === 'fr' ? 'mem.far' : 'mem.watch');
    H.call(cmdName, { link: l, id: id, m: v });
    var m = U.findMember(l, id);
    if (m) m[k] = v;       // instant feedback; the next state push confirms it
    var c = U.top();
    if (c && c.refresh) c.refresh();
    H.vibrate(10);
    if (v > 0 && !((U.net().perm || {}).notif)) U.toast(t('notif_needed'));
  };

  S.messages = function (lid) {
    var l = U.findLink(lid);
    if (!l) return;
    var h = head(t('message'), t('msg_sub', { name: l.name })) + '<div class="list m12">';
    for (var i = 0; i < 6; i++) h += U.li({ ic: i >= 4 ? 'alert' : 'send', t: t('ev' + i), a: 'msg-go', d: { l: lid, ty: i }, cls: i >= 4 ? 'danger' : '', go: false });
    U.sheet(h + '</div>');
  };
  A['msg-go'] = function (el) {
    var l = U.findLink(D(el, 'l')), ty = +D(el, 'ty'), id = D(el, 'l');
    U.close();
    if (demoBlock(l)) return;
    function go() {
      var r = H.call('event', { link: id, ty: ty });
      if (r && r.ok) { U.toast(t('sent')); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
    }
    if (ty >= 4) U.confirm({ title: t('ev' + ty), text: t('sos_confirm'), ok: t('send'), danger: true, onOk: go });
    else go();
  };

  // ------------------------------------------------------------------ places
  H.syncZones = function () {
    var z = (H.S.places || []).filter(function (p) { return p.zn; }).map(function (p) { return { id: p.id, name: p.name, lat: p.lat, lon: p.lon, r: p.zr || 100 }; });
    H.call('zones', JSON.stringify(z));
  };

  S.placeAdd = function (here) {
    var me = U.myLoc();
    var ctl = U.sheet(head(here ? t('save_here') : t('add_place')) + '<label class="lbl">' + esc(t('place_name')) + '</label>' +
      '<input class="in" id="pName" maxlength="24" placeholder="' + esc(here ? t('ph_car') : t('ph_place')) + '">' +
      '<label class="lbl">' + esc(t('place_icon')) + '</label><div class="emo" id="pIcons">' + PLACE_ICONS.map(function (e, i) {
        return '<span class="' + (i === (here ? 1 : 0) ? 'on' : '') + '" data-a="pl-icon" data-v="' + esc(e) + '">' + esc(e) + '</span>';
      }).join('') + '</div>' +
      '<label class="lbl">' + esc(t('place_coords')) + '</label><input class="in ltr" id="pCoords" placeholder="35.68920, 51.38900" value="' + (here && me ? esc(H.fmtCoord(me.lat, me.lon)) : '') + '">' +
      '<div class="row m8"><button class="btn sm ghost" data-a="pl-here">' + icon('gps', 16) + esc(t('use_current')) + '</button></div>' +
      '<div class="m16"><button class="btn block" data-a="pl-save">' + esc(t('save')) + '</button></div>');
    ctl.icon = here ? PLACE_ICONS[1] : PLACE_ICONS[0];
  };
  A['pl-icon'] = function (el) {
    var c = U.top();
    c.icon = D(el, 'v');
    U.qsa('#pIcons span', c.el).forEach(function (s) { s.className = s.getAttribute('data-v') === c.icon ? 'on' : ''; });
  };
  A['pl-here'] = function () {
    var me = U.myLoc(), c = U.top();
    if (!me) { U.toast(t('b_finding')); return; }
    c.el.querySelector('#pCoords').value = H.fmtCoord(me.lat, me.lon);
  };
  A['pl-save'] = function () {
    var c = U.top(), name = c.el.querySelector('#pName').value.trim() || c.el.querySelector('#pName').getAttribute('placeholder');
    var pos = U.parseCoords(c.el.querySelector('#pCoords').value);
    if (!pos) { U.toast(t('coords_bad')); H.vibrate(40); return; }
    H.S.places = H.S.places || [];
    var p = { id: 'p' + uid(), name: name, lat: pos.lat, lon: pos.lon, icon: c.icon || '📍', ts: Date.now() };
    H.S.places.push(p);
    H.saveUi();
    U.close(c);
    U.toast(t('place_saved'));
    U.render();
  };

  S.place = function (id) {
    var p = U.findPlace(id);
    if (!p) return;
    var ctl = U.sheet('', {});
    function fill() {
      var q = U.findPlace(id);
      if (!q) { U.close(ctl); return; }
      var d = { id: id };
      ctl.el.innerHTML = '<div class="grab"></div><div class="row"><div class="av" style="background:var(--surface2);font-size:24px">' + esc(q.icon || '📍') + '</div><div class="grow" style="margin:0 12px"><div class="h2 ell">' + esc(q.name) + '</div><div class="muted small">' + esc(H.fmtCoord(q.lat, q.lon)) + '</div></div></div>' +
        '<div class="list m16">' +
        U.li({ ic: 'compass', t: t('point_here'), a: 'pl-pick', d: d, go: false }) +
        U.li({ ic: 'map', t: t('maps'), a: 'pl-map', d: d, go: false }) +
        U.li({ ic: 'share', t: t('share'), a: 'pl-share', d: d, go: false }) +
        U.li({ ic: 'flag', t: t('meet_share'), s: t('meet_share_s'), a: 'pl-meet', d: d }) +
        U.li({ ic: 'edit', t: t('rename'), a: 'pl-rename', d: d }) + '</div>' +
        '<div class="card m12"><div class="row"><div class="grow"><div class="h3">' + esc(t('zone_t')) + '</div><div class="hint">' + esc(t('zone_s')) + '</div></div>' + U.sw(!!q.zn, 'pl-zone', d) + '</div>' +
        (q.zn ? '<div class="opt m12">' + [50, 100, 200, 500].map(function (r) {
          return '<span class="' + ((q.zr || 100) === r ? 'on' : '') + '" data-a="pl-zr" data-id="' + esc(id) + '" data-v="' + r + '">' + esc(H.fmtDistS(r)) + '</span>';
        }).join('') + '</div>' : '') + '</div>' +
        '<div class="list m12">' + U.li({ ic: 'trash', t: t('delete'), a: 'pl-del', d: d, cls: 'danger', go: false }) + '</div>';
    }
    ctl.refresh = fill;
    fill();
  };
  A['pl-pick'] = function (el) { U.close(); U.pick({ k: 'p', id: D(el, 'id') }); };
  A['pl-map'] = function (el) { var p = U.findPlace(D(el, 'id')); if (p) H.call('map', { lat: p.lat, lon: p.lon, label: p.name }); U.close(); };
  A['pl-share'] = function (el) {
    var p = U.findPlace(D(el, 'id'));
    if (p) H.share(p.name + '\n' + H.fmtCoord(p.lat, p.lon) + '\n' + H.mapLink(p.lat, p.lon));
    U.close();
  };
  A['pl-rename'] = function (el) {
    var id = D(el, 'id'), p = U.findPlace(id);
    U.close();
    S.prompt({ title: t('rename'), value: p ? p.name : '', onOk: function (v) { if (v && p) { p.name = v; H.saveUi(); H.syncZones(); U.render(); } } });
  };
  A['pl-zone'] = function (el) {
    var p = U.findPlace(D(el, 'id'));
    if (!p) return;
    p.zn = !p.zn;
    if (!p.zr) p.zr = 100;
    H.saveUi();
    H.syncZones();
    var c = U.top();
    if (c && c.refresh) c.refresh();
    if (p.zn && !((U.net().perm || {}).notif)) U.toast(t('notif_needed'));
    U.render();
  };
  A['pl-zr'] = function (el) {
    var p = U.findPlace(D(el, 'id'));
    if (!p) return;
    p.zr = +D(el, 'v');
    H.saveUi();
    H.syncZones();
    var c = U.top();
    if (c && c.refresh) c.refresh();
  };
  A['pl-del'] = function (el) {
    var id = D(el, 'id'), p = U.findPlace(id);
    U.close();
    U.confirm({
      title: t('delete'), text: t('delete_place_q', { name: p ? p.name : '' }), ok: t('delete'), danger: true, onOk: function () {
        H.S.places = (H.S.places || []).filter(function (x) { return x.id !== id; });
        if ((H.S.target || {}).id === id) H.S.target = { k: 'n' };
        H.saveUi();
        H.syncZones();
        U.render();
      }
    });
  };
  A['pl-meet'] = function (el) {
    var id = D(el, 'id'), p = U.findPlace(id), ls = (U.net().links || []);
    U.close();
    if (!p) return;
    if (!ls.length) { U.toast(t('need_circle')); return; }
    function send(lid) {
      var r = H.call('meet', { link: lid, lat: p.lat, lon: p.lon, label: p.name });
      if (r && r.ok) { U.toast(t('meet_sent')); H.vibrate(20); } else U.toast(r && r.err === 'offline' ? t('b_offline') : t('failed'));
    }
    if (ls.length === 1) { send(ls[0].id); return; }
    var c = U.sheet(head(t('meet_share'), t('meet_pick')) + '<div class="list m12">' + ls.map(function (l) {
      return U.li({ ic: 'users', t: l.name, a: 'meet-go', d: { l: l.id }, go: false });
    }).join('') + '</div>');
    c.send = send;
  };
  A['meet-go'] = function (el) { var c = U.top(), f = c.send, id = D(el, 'l'); U.close(c); f(id); };

  // ------------------------------------------------------------------ settings related
  S.lang = function () {
    U.sheet(head(t('s_lang')) + '<div class="list m12">' + H.langs.map(function (l) {
      return U.li({ ic: 'globe', t: l.name, a: 'lang-set', d: { v: l.id }, go: false, post: l.id === H.S.lang ? '<span class="tag good">' + icon('check', 14) + '</span>' : '' });
    }).join('') + '</div>');
  };
  A['lang-set'] = function (el) { U.close(); H.setLang(D(el, 'v')); };

  S.emoji = function () {
    var me = (U.net().me) || {};
    U.sheet(head(t('s_avatar'), t('s_avatar_s')) + '<div class="emo m12">' + EMOJIS.map(function (e) {
      return '<span class="' + (me.emoji === e ? 'on' : '') + '" data-a="emoji-set" data-v="' + esc(e) + '">' + esc(e) + '</span>';
    }).join('') + '</div><div class="m12"><button class="btn ghost block" data-a="emoji-set" data-v="">' + esc(t('use_initial')) + '</button></div>');
  };
  A['emoji-set'] = function (el) {
    var me = U.net().me || {};
    H.call('me', { name: me.name, emoji: D(el, 'v') });
    U.close();
  };

  S.server = function () {
    var st = U.net().settings || {};
    U.sheet(head(t('s_server'), t('server_sub')) + '<input class="in ltr m12" id="srv" placeholder="tcp://host:1883  /  ssl://host:8883" value="' + esc(st.broker || '') + '">' +
      '<div class="hint m8">' + esc(t('server_hint')) + '</div><div class="m16"><button class="btn block" data-a="srv-save">' + esc(t('save')) + '</button>' +
      '<button class="btn ghost block" data-a="srv-auto">' + esc(t('s_server_auto')) + '</button></div>');
  };
  A['srv-save'] = function () { var c = U.top(); H.call('broker', { v: c.el.querySelector('#srv').value.trim() }); U.close(c); U.toast(t('c_wait')); };
  A['srv-auto'] = function () { H.call('broker', { v: '' }); U.close(); U.toast(t('c_wait')); };

  S.diag = function () {
    var ctl = U.sheet('', { full: true });
    function report() {
      var n = U.net(), cn = n.conn || { list: [] }, me = n.loc, info = H.call('diag') || {};
      var L = ['Hamsu ' + (H.version || ''), 'internet: ' + (n.net === false ? 'NO' : 'yes'), 'relays: ' + (cn.n || 0) + ' connected'];
      (cn.list || []).forEach(function (c) { L.push('  ' + c.u + ' = ' + c.s + (c.ms ? ' ' + c.ms + 'ms' : '') + (c.f ? ' fails=' + c.f : '')); });
      L.push('sensor: ' + (info.src || '?') + ' hz=' + (info.hz || 0) + ' acc=' + info.acc + ' rv=' + info.rv + ' gyro=' + info.gyro + ' mag=' + info.mag);
      L.push('heading: ' + (H.heading == null ? 'none' : Math.round(H.heading)));
      L.push('gps: ' + (me ? '±' + Math.round(me.acc) + ' m' : 'no fix'));
      return L.join('\n');
    }
    function fill() {
      var n = U.net(), cn = n.conn || { s: 'off', list: [] }, me = U.myLoc(), info = H.call('diag') || {};
      var rows = (cn.list || []).map(function (c) {
        var st = c.s === 'on' ? t('rl_on') + (c.ms ? ' · ' + H.nf(c.ms) + ' ms' : '') : (c.s === 'connecting' ? t('rl_try') : t('rl_off') + (c.f ? ' ×' + H.nf(c.f) : ''));
        return '<div class="rl"><i class="' + esc(c.s) + '"></i><div class="grow"><div class="b ell ltr">' + esc(c.u) + '</div><div class="muted xs">' + esc(st) + '</div></div></div>';
      }).join('');
      var hd = H.heading == null ? '—' : H.nf(Math.round(H.heading) % 360) + '°';
      var srcName = info.src === 'rotation' ? t('src_rotation') : (info.src === 'accmag' ? t('src_accmag') : t('src_none'));
      ctl.el.innerHTML = '<div class="grab"></div>' + head(t('diag_t')) +
        '<div class="card m12"><div class="kv"><span class="muted">' + esc(t('diag_net')) + '</span><b>' + esc(n.net === false ? t('diag_net_no') : t('diag_net_ok')) + '</b></div>' +
        '<div class="kv"><span class="muted">' + esc(t('s_server')) + '</span><b>' + esc(cn.s === 'on' ? t('c_on') : (cn.s === 'connecting' ? t('c_wait') : t('c_off'))) + '</b></div>' +
        '<div class="kv"><span class="muted">' + esc(t('enc')) + '</span><b>AES-256-GCM</b></div></div>' +
        '<div class="sec">' + esc(t('diag_relays')) + '</div><div class="card"><div class="hint">' + esc(t('diag_relays_s')) + '</div><div class="m8">' + rows + '</div></div>' +
        '<div class="sec">' + esc(t('diag_compass')) + '</div><div class="card"><div class="bigdeg">' + esc(hd) + '</div>' +
        '<div class="kv"><span class="muted">' + esc(t('diag_src')) + '</span><b>' + esc(srcName) + '</b></div>' +
        '<div class="kv"><span class="muted">' + esc(t('diag_hz')) + '</span><b>' + H.nf(info.hz || 0) + '</b></div>' +
        '<div class="kv"><span class="muted">' + esc(t('diag_acc')) + '</span><b>' + esc(t('acc' + (info.acc == null ? 3 : info.acc))) + '</b></div></div>' +
        '<div class="sec">' + esc(t('diag_gps')) + '</div><div class="card"><div class="kv"><span class="muted">' + esc(t('diag_gpsacc')) + '</span><b>' + esc(n.loc ? '±' + H.fmtDistS(n.loc.acc || 0) : t('diag_nofix')) + '</b></div>' +
        '<div class="kv"><span class="muted">' + esc(t('diag_filtered')) + '</span><b>' + esc(me ? '±' + H.fmtDistS(me.sig || 0) : '—') + '</b></div></div>' +
        '<div class="m16"><button class="btn block" data-a="conn-retry">' + icon('refresh', 18) + esc(t('retry')) + '</button>' +
        '<button class="btn ghost block" data-a="diag-copy">' + icon('copy', 18) + esc(t('diag_copy')) + '</button></div><div class="hint m12">' + esc(t('conn_note')) + '</div><div class="pad-b"></div>';
    }
    ctl.refresh = fill;
    ctl.report = report;
    var iv = setInterval(function () { if (!H.touching) fill(); }, 800);
    ctl.onClose = function () { clearInterval(iv); };
    fill();
  };
  S.conn = S.diag;
  A['diag-copy'] = function () { var c = U.top(); if (c && c.report) { H.copy(c.report()); U.toast(t('diag_copied')); } };

  // ------------------------------------------------------------------ offline backup by SMS (per circle)
  S.sms = function (lid) {
    var l = U.findLink(lid);
    if (!l || demoBlock(l)) return;
    var ctl = U.sheet('', {});
    ctl.nums = (l.sms || []).slice();
    ctl.on = !!l.smsOn;
    ctl.save = function () { H.call('sms.set', { link: lid, on: ctl.on, nums: ctl.nums }); };
    function fill(force) {
      if (!force && document.activeElement && ctl.el.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
      var p = U.perm();
      ctl.el.innerHTML = '<div class="grab"></div>' + head(t('sms_t'), t('sms_s')) +
        '<div class="card m12"><div class="row"><div class="grow"><div class="h3">' + esc(t('sms_on')) + '</div></div>' + U.sw(ctl.on, 'sms-tog') + '</div></div>' +
        '<div class="card"><div class="h3">' + esc(t('sms_nums')) + '</div><div class="m8">' + (ctl.nums.length ? ctl.nums.map(function (n, i) {
          return '<div class="numrow"><b class="grow ltr">' + esc(n) + '</b><button class="ibtn sm" data-a="sms-del" data-i="' + i + '">' + icon('x', 16) + '</button></div>';
        }).join('') : '<div class="hint">—</div>') + '</div>' +
        '<div class="row m12"><input class="in ltr grow" id="smsIn" inputmode="tel" maxlength="16" placeholder="' + esc(t('sms_ph')) + '"><button class="btn" style="margin-inline-start:8px" data-a="sms-add">' + esc(t('sms_add')) + '</button></div></div>' +
        '<div class="list m12">' +
        U.li({ ic: p.sms ? 'check' : 'alert', t: t('sms_perm_send'), a: 'perm-sms', go: false, post: p.sms ? '' : '<span class="tag warn">' + esc(t('allow')) + '</span>' }) +
        U.li({ ic: p.rsms ? 'check' : 'alert', t: t('sms_perm_recv'), a: 'perm-sms', go: false, post: p.rsms ? '' : '<span class="tag warn">' + esc(t('allow')) + '</span>' }) + '</div>' +
        '<div class="hint m12">' + esc(t('sms_note')) + '</div><div class="pad-b"></div>';
    }
    ctl.refresh = function () { fill(false); };
    ctl.fill = fill;
    fill(true);
  };
  A['sms-tog'] = function () {
    var c = U.top();
    c.on = !c.on;
    c.save();
    c.fill(true);
    if (c.on && !U.perm().sms) U.toast(t('sms_perm_send'));
  };
  A['sms-add'] = function () {
    var c = U.top(), inp = c.el.querySelector('#smsIn'), v = inp.value.replace(/[^0-9+۰-۹]/g, '');
    if (v.length < 5 || c.nums.length >= 5) { U.toast(t('failed')); return; }
    c.nums.push(v);
    c.save();
    c.fill(true);
  };
  A['sms-del'] = function (el) {
    var c = U.top();
    c.nums.splice(+D(el, 'i'), 1);
    c.save();
    c.fill(true);
  };
  A['sms-pick'] = function () {
    var ls = (U.net().links || []);
    U.close();
    if (!ls.length) { U.toast(t('need_circle')); return; }
    if (ls.length === 1) { S.sms(ls[0].id); return; }
    U.sheet(head(t('sms_t'), t('sms_pick')) + '<div class="list m12">' + ls.map(function (l) {
      return U.li({ ic: 'users', t: l.name, s: t('sms_row', { n: H.nf((l.sms || []).length) }), a: 'sms-open', d: { l: l.id } });
    }).join('') + '</div>');
  };
  A['sms-open'] = function (el) { var id = D(el, 'l'); U.close(); setTimeout(function () { S.sms(id); }, 120); };

  S.privacy = function () {
    U.sheet(head(t('s_privacy')) + '<div class="flow m12"><p>' + esc(t('pv_1')) + '</p><p>' + esc(t('pv_2')) + '</p><p>' + esc(t('pv_3')) + '</p><p>' + esc(t('pv_4')) + '</p><p>' + esc(t('pv_5')) + '</p></div>');
  };

  S.guide = function () {
    var steps = ['gd_1', 'gd_2', 'gd_3', 'gd_4', 'gd_5'], faq = [1, 2, 3, 4, 5, 6, 7];
    U.sheet(head(t('s_guide')) + '<div class="sec">' + esc(t('gd_how')) + '</div><div class="card steps">' + steps.map(function (k, i) {
      return '<div class="st"><div class="n">' + H.nf(i + 1) + '</div><div class="tx grow">' + esc(t(k)) + '</div></div>';
    }).join('') + '</div>' +
      '<div class="sec">' + esc(t('gd_lost')) + '</div><div class="card"><div class="flow"><p>' + esc(t('gl_1')) + '</p><p>' + esc(t('gl_2')) + '</p><p>' + esc(t('gl_3')) + '</p><p>' + esc(t('gl_4')) + '</p></div>' +
      '<button class="btn block m8" data-a="prot-open2">' + icon('shield', 18) + esc(t('prot_t')) + '</button></div>' +
      '<div class="sec">' + esc(t('gd_tips')) + '</div><div class="card"><div class="flow"><p>' + esc(t('tip_1')) + '</p><p>' + esc(t('tip_2')) + '</p><p>' + esc(t('tip_3')) + '</p><p>' + esc(t('tip_4')) + '</p></div></div>' +
      '<div class="sec">' + esc(t('gd_faq')) + '</div><div class="card faq">' + faq.map(function (n) {
        return '<details><summary>' + esc(t('q' + n)) + '</summary><p>' + esc(t('a' + n)) + '</p></details>';
      }).join('') + '</div><div class="pad-b"></div>', { full: true });
  };
  A['prot-open2'] = function () { U.close(); setTimeout(S.protection, 150); };

  // ------------------------------------------------------------------ radar (trail of the target)
  var STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000];
  function enu(me, a, o) { return [(o - me.lon) * 111320 * Math.cos(me.lat * Math.PI / 180), (a - me.lat) * 110540]; }

  S.radar = function () {
    var tg = U.target();
    if (!tg) { U.toast(t('pick_first')); return; }
    var ctl = U.sheet('<div class="h1">' + esc(t('radar')) + ' · ' + esc(tg.name) + '</div><div class="radar m12" id="rdBox"></div><div id="rdInfo" class="m12"></div>', {});
    function draw() {
      var tg2 = U.target(), me = U.myLoc();
      var box = ctl.el.querySelector('#rdBox'), info = ctl.el.querySelector('#rdInfo');
      if (!tg2) { U.close(ctl); return; }
      if (!me || tg2.lat == null) { box.innerHTML = '<div class="hint tc" style="padding:40px 0">' + esc(tg2.lat == null ? t('st_noloc') : t('b_finding')) + '</div>'; info.innerHTML = ''; return; }
      var pts = [];
      if (tg2.k === 'm') {
        var raw = H.call('trail', { link: tg2.link, id: tg2.id });
        if (tg2.demo) raw = demoTrail(tg2);
        if (raw && raw.length) raw.forEach(function (p) { pts.push({ t: p[0], x: enu(me, p[1], p[2]) }); });
      }
      var cur = enu(me, tg2.lat, tg2.lon);
      if (!pts.length || Math.hypot(pts[pts.length - 1].x[0] - cur[0], pts[pts.length - 1].x[1] - cur[1]) > 2) pts.push({ t: (tg2.m && (tg2.m.t || tg2.m.s)) || Date.now(), x: cur });
      var maxR = 5;
      pts.forEach(function (p) { maxR = Math.max(maxR, Math.hypot(p.x[0], p.x[1])); });
      var ring = STEPS[STEPS.length - 1], i;
      for (i = 0; i < STEPS.length; i++) { if (STEPS[i] * 3 >= maxR * 1.08) { ring = STEPS[i]; break; } }
      var sc = 128 / (ring * 3), C = 150;
      function px(v) { return [C + v[0] * sc, C - v[1] * sc]; }
      var svg = '<svg viewBox="0 0 300 300"><circle class="rd-bg" cx="150" cy="150" r="142"/>';
      for (i = 1; i <= 3; i++) {
        var rr = ring * i * sc;
        svg += '<circle class="rd-ring2" cx="150" cy="150" r="' + rr.toFixed(1) + '"/><text class="rd-txt" style="text-anchor:start" x="' + (150 + rr * 0.7071 + 3).toFixed(1) + '" y="' + (150 - rr * 0.7071 - 3).toFixed(1) + '">' + esc(H.fmtDistS(ring * i)) + '</text>';
      }
      svg += '<line class="rd-ring2" x1="150" y1="8" x2="150" y2="292"/><line class="rd-ring2" x1="8" y1="150" x2="292" y2="150"/><text class="rd-txt" x="150" y="20" style="fill:var(--a1);font-size:12px;font-weight:800">N</text>';
      var line = pts.map(function (p) { var q = px(p.x); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join(' ');
      if (pts.length > 1) svg += '<polyline class="rd-trail" points="' + line + '"/>';
      pts.forEach(function (p, idx) {
        var q = px(p.x), last = idx === pts.length - 1;
        if (!last) svg += '<circle cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3" style="fill:var(--a2);opacity:' + (0.25 + 0.6 * idx / pts.length).toFixed(2) + '"/>';
      });
      var lq = px(pts[pts.length - 1].x);
      var travel = null;
      if (pts.length >= 3) {
        var a = pts[Math.max(0, pts.length - 4)], b = pts[pts.length - 1], dm = Math.hypot(b.x[0] - a.x[0], b.x[1] - a.x[1]), dt = (b.t - a.t) / 1000;
        if (dm > 12 && dt > 0) {
          var brg = (Math.atan2(b.x[0] - a.x[0], b.x[1] - a.x[1]) * 180 / Math.PI + 360) % 360;
          travel = { brg: brg, v: dm / dt };
          svg += '<g transform="translate(' + lq[0].toFixed(1) + ' ' + lq[1].toFixed(1) + ') rotate(' + brg.toFixed(0) + ')"><path d="M0 -12 L0 -30 M-6 -22 L0 -30 L6 -22" stroke="var(--a1)" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>';
        }
      }
      var gone = tg2.m && U.isGone(tg2.m);
      if (!gone) svg += '<circle class="rd-pulse" cx="' + lq[0].toFixed(1) + '" cy="' + lq[1].toFixed(1) + '" r="9"/>';
      svg += '<circle cx="' + lq[0].toFixed(1) + '" cy="' + lq[1].toFixed(1) + '" r="10" style="fill:' + tg2.color + ';stroke:#fff;stroke-width:2"/><text x="' + lq[0].toFixed(1) + '" y="' + (lq[1] + 5).toFixed(1) + '" class="d-b" style="font-size:12px">' + esc(tg2.emoji || H.initial(tg2.name)) + '</text>';
      var hd = H.heading == null ? 0 : H.heading;
      svg += '<g transform="rotate(' + hd.toFixed(0) + ' 150 150)"><path d="M150 132 L144 146 L156 146 Z" style="fill:var(--a1)"/></g><circle class="rd-me" cx="150" cy="150" r="5"/></svg>';
      box.innerHTML = svg;

      var nav = U.nav(tg2), rows = '';
      rows += '<div class="kv"><span class="muted">' + esc(t('distance')) + '</span><b>' + esc(H.fmtDistS(nav.dist)) + '</b></div>';
      rows += '<div class="kv"><span class="muted">' + esc(t('direction')) + '</span><b>' + esc(H.dir8(nav.bearing)) + ' ' + H.nf(Math.round(nav.bearing) % 360) + '°</b></div>';
      if (tg2.m) {
        rows += '<div class="kv"><span class="muted">' + esc(t('status')) + '</span><b>' + esc(U.stateText(tg2.m)) + '</b></div>';
        if (tg2.m.c) rows += '<div class="kv"><span class="muted">' + esc(t('accuracy')) + '</span><b>±' + esc(H.fmtDistS(tg2.m.c)) + '</b></div>';
        rows += '<div class="kv"><span class="muted">' + esc(t('movement')) + '</span><b>' + esc(travel && !gone ? (H.dir8(travel.brg) + ' · ' + speedLabel(travel.v)) : (gone ? t('mv_gone') : t('mv_still'))) + '</b></div>';
      }
      info.innerHTML = '<div class="card" style="padding:6px 14px">' + rows + '</div>';
    }
    ctl.refresh = draw;
    var iv = setInterval(draw, 2500);
    ctl.onClose = function () { clearInterval(iv); };
    draw();
  };
  function speedLabel(v) { return H.S.units === 'imperial' ? H.nf(Math.round(v * 2.23694)) + ' ' + t('u_mph') : H.nf(Math.round(v * 3.6)) + ' ' + t('u_kmh'); }
  function demoTrail(tg) {
    var out = [], now = Date.now(), m = tg.m;
    for (var i = 14; i >= 0; i--) out.push([now - i * 40000, m.a - i * 0.0004, m.o - i * 0.00055 + Math.sin(i / 2) * 0.0001]);
    return out;
  }

  // ------------------------------------------------------------------ protection (anti-theft) center
  S.protection = function () {
    var ctl = U.sheet('', { full: true });
    function chk(ok, ttl, sub, act) {
      return '<div class="li static"><div class="ic" style="color:' + (ok ? 'var(--good)' : 'var(--warn)') + '">' + icon(ok ? 'check' : 'alert', 20) + '</div><div class="tx"><div class="tt">' + esc(ttl) + '</div><div class="sb wrapt">' + esc(sub) + '</div></div>' + (act || '') + '</div>';
    }
    function watchRows() {
      var out = '';
      U.links().forEach(function (l) {
        if (l.demo) return;
        U.visible(l).forEach(function (m) {
          out += '<div class="mrow" style="cursor:default">' + U.av(m.id, U.name(m), m.m, U.mstate(m)) + '<div class="grow" style="margin:0 12px"><div class="b ell">' + esc(U.name(m)) + '</div><div class="muted xs ell">' + esc(l.name) + '</div></div>' + U.sw(!!m.wo, 'watch-tog', { l: l.id, id: m.id }) + '</div>';
        });
      });
      return out || '<div class="hint m8">' + esc(t('watch_none')) + '</div>';
    }
    function fill() {
      var n = U.net(), st = n.settings || {}, p = U.perm(), ps = H.protScore(), now = Date.now();
      var sharing = ps.ok[5];
      var pinAct = st.pin ? '<button class="btn sm ghost" data-a="pin-change">' + esc(t('change')) + '</button><button class="btn sm danger" data-a="pin-remove">' + esc(t('remove')) + '</button>' : '<button class="btn sm" data-a="pin-set">' + esc(t('set')) + '</button>';
      ctl.el.innerHTML = '<div class="grab"></div>' + head(t('prot_t'), t('prot_intro')) +
        '<div class="card m12"><div class="row"><div class="h3 grow">' + esc(t('prot_ready')) + '</div><span class="tag ' + (ps.n >= 5 ? 'good' : (ps.n >= 3 ? 'warn' : 'bad')) + '">' + H.nf(ps.n) + '/' + H.nf(ps.total) + '</span></div><div class="bar"><i style="width:' + Math.round(ps.n / ps.total * 100) + '%"></i></div></div>' +
        '<div class="list m12">' +
        chk(sharing, t('pc_share'), t('pc_share_s'), sharing ? '' : '<button class="btn sm" data-a="create-open">' + esc(t('create')) + '</button>') +
        chk(!!st.bg, t('pc_bg'), t('pc_bg_s'), U.sw(!!st.bg, 'tog-bg')) +
        chk(!!p.bg, t('pc_bgloc'), t('pc_bgloc_s'), p.bg ? '' : '<button class="btn sm" data-a="perm-bgloc">' + esc(t('allow')) + '</button>') +
        chk(!!p.notif, t('pc_notif'), t('pc_notif_s'), p.notif ? '' : '<button class="btn sm" data-a="perm-notif">' + esc(t('allow')) + '</button>') +
        chk(!!st.pin, t('pc_pin'), t('pc_pin_s'), pinAct) +
        chk(st.ringOk !== false, t('pc_ring'), t('pc_ring_s'), U.sw(st.ringOk !== false, 'tog-ringok')) +
        '<div class="li static"><div class="ic">' + icon('battery', 20) + '</div><div class="tx"><div class="tt">' + esc(t('pc_batt')) + '</div><div class="sb wrapt">' + esc(t('pc_batt_s')) + '</div></div><button class="btn sm ghost" data-a="battery">' + esc(t('open')) + '</button></div>' +
        '</div>' +
        '<div class="list m12">' + U.li({ ic: 'phone', t: t('sms_t'), s: t('sms_s'), a: 'sms-pick' }) + '</div>' +
        '<div class="sec">' + esc(t('watch_t')) + '</div><div class="card"><div class="hint">' + esc(t('watch_s')) + '</div>' + watchRows() + '</div>' +
        '<div class="sec">' + esc(t('pc_how')) + '</div><div class="card"><div class="flow"><p>' + esc(t('ph_1')) + '</p><p>' + esc(t('ph_2')) + '</p><p>' + esc(t('ph_3')) + '</p></div>' +
        '<div class="note warn"><div class="ic">' + icon('info', 18) + '</div><div class="grow">' + esc(t('ph_limit')) + '</div></div></div>' +
        '<div class="list m16">' + U.li({ ic: 'timer', t: t('safety_t'), s: (n.safety && n.safety > now) ? t('safety_running', { t: H.fmtDur((n.safety - now) / 1000) }) : t('safety_s'), a: 'safety-open2' }) + '</div><div class="pad-b"></div>';
    }
    ctl.refresh = fill;
    fill();
  };
  A['watch-tog'] = function (el) {
    var l = D(el, 'l'), id = D(el, 'id'), m = U.findMember(l, id);
    if (!m) return;
    var v = m.wo ? 0 : 5;
    H.call('mem.watch', { link: l, id: id, m: v });
    m.wo = v;
    var c = U.top();
    if (c && c.refresh) c.refresh();
    if (v && !((U.net().perm || {}).notif)) U.toast(t('notif_needed'));
  };
  A['safety-open2'] = function () { U.close(); setTimeout(S.safety, 150); };

  // ------------------------------------------------------------------ safety timer
  S.safety = function () {
    var ctl = U.sheet('', {});
    ctl.dur = 30;
    function fill() {
      var n = U.net(), now = Date.now(), run = n.safety && n.safety > now;
      var h = '<div class="grab"></div>' + head(t('safety_t'), t('safety_info'));
      if (run) {
        h += '<div class="card m12 tc"><div class="muted">' + esc(t('safety_left')) + '</div><div class="h1 m8">' + esc(H.fmtDur((n.safety - now) / 1000)) + '</div></div>' +
          '<div class="m16"><button class="btn block" data-a="sf-ok">' + icon('check', 18) + esc(t('im_ok')) + '</button><button class="btn ghost block" data-a="sf-cancel">' + esc(t('safety_cancel')) + '</button></div>';
      } else {
        var opts = [15, 30, 60, 120, 240];
        h += '<div class="opt m16">' + opts.map(function (m) {
          return '<span class="' + (ctl.dur === m ? 'on' : '') + '" data-a="sf-dur" data-v="' + m + '">' + esc(m < 60 ? H.nf(m) + ' ' + t('u_min') : H.nf(m / 60) + ' ' + t('u_h')) + '</span>';
        }).join('') + '</div><div class="hint">' + esc(t('safety_note')) + '</div>' +
          '<div class="m16"><button class="btn block" data-a="sf-start">' + icon('timer', 18) + esc(t('safety_start')) + '</button></div>';
      }
      ctl.el.innerHTML = h;
    }
    ctl.refresh = fill;
    fill();
  };
  A['sf-dur'] = function (el) { var c = U.top(); c.dur = +D(el, 'v'); c.refresh(); };
  A['sf-start'] = function () {
    var c = U.top();
    if (!(U.net().links || []).length) { U.toast(t('need_circle')); return; }
    H.call('safety.start', { min: c.dur });
    U.close(c);
    U.toast(t('safety_started'));
    if (!((U.net().perm || {}).notif)) setTimeout(function () { U.toast(t('notif_needed')); }, 2700);
  };
  A['sf-ok'] = function () { H.call('safety.ok'); U.close(); U.toast(t('safety_ok')); };
  A['sf-cancel'] = function () { H.call('safety.ok'); U.close(); };

  // ------------------------------------------------------------------ PIN pad / app lock
  var pad = null;
  function padHtml(title, sub, cancel) {
    var keys = '';
    for (var i = 1; i <= 9; i++) keys += '<button data-a="pad" data-v="' + i + '">' + H.nf(i) + '</button>';
    return '<div class="bgfx"></div><div class="av lg" style="background:rgba(var(--a1rgb),.2);color:var(--a1);margin:0 auto 16px">' + icon('lock', 28) + '</div><div class="h1">' + esc(title) + '</div>' +
      '<div class="muted m8" id="pSub" style="min-height:24px">' + esc(sub || '') + '</div><div class="pdots" id="pDots"><i></i><i></i><i></i><i></i></div>' +
      '<div class="pads">' + keys + (cancel ? '<button class="ghost" data-a="pad-cancel">' + esc(t('cancel')) + '</button>' : '<span></span>') +
      '<button data-a="pad" data-v="0">' + H.nf(0) + '</button><button class="ghost" data-a="pad-del">' + icon('x', 22) + '</button></div>';
  }
  function dots() {
    var d = U.qsa('#pDots i');
    d.forEach(function (e, i) { e.className = i < pad.val.length ? 'on' : ''; });
  }
  H.pin = {
    ask: function (o, cb) {
      var el = U.$('lock');
      pad = { val: '', cb: cb, cancel: !!o.cancel, busy: false };
      el.innerHTML = padHtml(o.title, o.sub, o.cancel);
      el.className = 'on';
    },
    close: function () { U.$('lock').className = ''; U.$('lock').innerHTML = ''; pad = null; },
    active: function () { return !!pad; },
    cancelable: function () { return !!(pad && pad.cancel); },
    lock: function () {
      if (H.pin.active() && !H.pin.cancelable()) return;
      H.pin.ask({ title: t('pin_enter'), sub: t('pin_locked'), cancel: false }, function (v, done) {
        var r = H.call('pin.check', { pin: v });
        if (r && r.ok) { done(true); U.render(); H.emit('unlocked'); }
        else done(false, r && r.wait ? t('pin_wait', { n: H.nf(r.wait) }) : t('pin_wrong'));
      });
    },
    setup: function (after) {
      H.pin.ask({ title: t('pin_new'), sub: t('pin_new_s'), cancel: true }, function (v1, done1) {
        done1(true);
        setTimeout(function () {
          H.pin.ask({ title: t('pin_repeat'), sub: '', cancel: true }, function (v2, done2) {
            if (v2 === v1) { H.call('pin.set', { pin: v1 }); done2(true); U.toast(t('pin_saved')); if (after) after(); }
            else done2(false, t('pin_mismatch'));
          });
        }, 280);
      });
    },
    remove: function () {
      H.pin.ask({ title: t('pin_enter'), sub: t('pin_remove_s'), cancel: true }, function (v, done) {
        var r = H.call('pin.clear', { pin: v });
        if (r && r.ok) { done(true); U.toast(t('pin_removed')); } else done(false, r && r.wait ? t('pin_wait', { n: H.nf(r.wait) }) : t('pin_wrong'));
      });
    },
    change: function () {
      H.pin.ask({ title: t('pin_enter'), sub: t('pin_current'), cancel: true }, function (v, done) {
        var r = H.call('pin.check', { pin: v });
        if (r && r.ok) { done(true); setTimeout(function () { H.pin.setup(); }, 280); } else done(false, r && r.wait ? t('pin_wait', { n: H.nf(r.wait) }) : t('pin_wrong'));
      });
    }
  };
  A['pin-set'] = function () { H.pin.setup(); };
  A['pin-remove'] = function () { H.pin.remove(); };
  A['pin-change'] = function () { H.pin.change(); };
  A['pad'] = function (el) {
    if (!pad || pad.busy || pad.val.length >= 4) return;
    pad.val += D(el, 'v');
    dots();
    H.vibrate(8);
    if (pad.val.length === 4) {
      pad.busy = true;
      var p = pad, val = pad.val;
      setTimeout(function () {
        p.cb(val, function (ok, msg) {
          if (ok) { if (pad === p) H.pin.close(); return; }
          var d = U.$('pDots');
          if (d) { d.className = 'pdots shake'; }
          H.vibrate(60);
          setTimeout(function () {
            if (pad !== p) return;
            p.val = '';
            p.busy = false;
            if (d) d.className = 'pdots';
            dots();
            var s = U.$('pSub');
            if (s && msg) s.textContent = msg;
          }, 380);
        });
      }, 120);
    }
  };
  A['pad-del'] = function () { if (pad && !pad.busy) { pad.val = pad.val.slice(0, -1); dots(); } };
  A['pad-cancel'] = function () { if (pad && pad.cancel) H.pin.close(); };
})();
