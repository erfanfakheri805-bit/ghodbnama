/* First-run tutorial (language, feature tour, profile, permissions) and the SVG illustrations. */
(function () {
  'use strict';
  var H = window.H, U = H.U, t = H.t, esc = H.esc, A = H.A, icon = H.icon;

  // ------------------------------------------------------------------ illustrations
  var F = 'fill="none" stroke-linecap="round" stroke-linejoin="round"';
  H.ART = {
    circles: '<svg width="150" height="110" viewBox="0 0 150 110" ' + F + '><circle cx="58" cy="55" r="38" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/>' +
      '<circle cx="94" cy="55" r="38" style="fill:var(--surface2);stroke:var(--a1)" stroke-width="2"/><circle cx="58" cy="47" r="7" style="fill:var(--a2)"/><circle cx="94" cy="63" r="7" style="fill:var(--a1)"/>' +
      '<path d="M63 51 L89 59" style="stroke:var(--faint)" stroke-width="2" stroke-dasharray="2 5"/></svg>',
    s1: '<svg viewBox="0 0 280 220" ' + F + '><circle cx="110" cy="122" r="78" style="fill:var(--face1);stroke:var(--line)" stroke-width="2"/>' +
      '<circle cx="110" cy="122" r="62" style="stroke:var(--tick)" stroke-width="1.5" stroke-dasharray="2 7"/>' +
      '<g transform="rotate(52 110 122)"><path d="M110 66 L120 122 L100 122Z" style="fill:var(--a1)"/><path d="M110 178 L120 122 L100 122Z" style="fill:var(--ice)"/></g>' +
      '<circle cx="110" cy="122" r="6" style="fill:var(--bg0)"/><path d="M152 80 C186 52 212 46 238 42" style="stroke:var(--a2)" stroke-width="3" stroke-dasharray="2 9"/>' +
      '<circle cx="240" cy="40" r="17" style="fill:var(--a2)"/><circle cx="240" cy="40" r="6" style="fill:var(--bg0)"/></svg>',
    s2: '<svg viewBox="0 0 280 220" ' + F + '><rect x="40" y="26" width="112" height="176" rx="24" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/>' +
      '<rect x="58" y="62" width="76" height="38" rx="13" style="fill:var(--a1)"/><g style="fill:var(--bg0)"><circle cx="76" cy="81" r="4"/><circle cx="90" cy="81" r="4"/><circle cx="104" cy="81" r="4"/><circle cx="118" cy="81" r="4"/></g>' +
      '<rect x="58" y="114" width="76" height="10" rx="5" style="fill:var(--line)"/><rect x="58" y="134" width="52" height="10" rx="5" style="fill:var(--line)"/>' +
      '<path d="M156 110 C176 88 196 88 212 104" style="stroke:var(--a2)" stroke-width="3" stroke-dasharray="2 8"/>' +
      '<rect x="192" y="96" width="64" height="106" rx="16" style="fill:var(--surface2);stroke:var(--a1)" stroke-width="2.5"/><path d="M208 150 L220 162 L242 136" style="stroke:var(--good)" stroke-width="5"/></svg>',
    s3: '<svg viewBox="0 0 280 220" ' + F + '><path d="M140 22 L212 50 V108 C212 150 184 184 140 200 C96 184 68 150 68 108 V50 Z" style="fill:var(--surface2);stroke:var(--a1)" stroke-width="3"/>' +
      '<path d="M122 104 V92 a18 18 0 0 1 36 0 V104" style="stroke:var(--a2)" stroke-width="7"/><rect x="112" y="102" width="56" height="44" rx="11" style="fill:var(--a1)"/><circle cx="140" cy="123" r="6" style="fill:var(--bg0)"/>' +
      '<path d="M40 70 L52 70 M36 110 L50 110 M232 80 L246 80 M230 124 L242 124" style="stroke:var(--faint)" stroke-width="3"/></svg>',
    s4: '<svg viewBox="0 0 280 220" ' + F + '><rect x="40" y="26" width="92" height="82" rx="22" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/><rect x="148" y="26" width="92" height="82" rx="22" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/>' +
      '<rect x="40" y="120" width="92" height="82" rx="22" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/><rect x="148" y="120" width="92" height="82" rx="22" style="fill:var(--surface2);stroke:var(--line)" stroke-width="2"/>' +
      '<rect x="68" y="48" width="36" height="38" rx="5" style="fill:#16102B;stroke:var(--a2)" stroke-width="3"/><path d="M68 62 H104" style="stroke:var(--a2)" stroke-width="3"/>' +
      '<path d="M194 94 C174 74 176 48 194 48 C212 48 214 74 194 94Z" style="fill:var(--a1)"/><circle cx="194" cy="62" r="6" style="fill:var(--bg0)"/>' +
      '<path d="M72 176 v-18 a14 14 0 0 1 28 0 v18 l5 6 h-38z" style="stroke:var(--a2)" stroke-width="3.5"/><path d="M82 192 h8" style="stroke:var(--a2)" stroke-width="3.5"/>' +
      '<path d="M194 134 L222 184 H166Z" style="fill:var(--bad)"/><path d="M194 152 v14" style="stroke:#fff" stroke-width="4"/><circle cx="194" cy="174" r="2.6" style="fill:#fff"/></svg>',
    s5: '<svg viewBox="0 0 280 220" ' + F + '><rect x="26" y="108" width="62" height="100" rx="16" style="fill:var(--surface2);stroke:var(--a1)" stroke-width="2.5"/><path d="M44 140 L57 153 L72 128" style="stroke:var(--good)" stroke-width="5"/>' +
      '<path d="M96 150 C128 150 128 82 168 82 C196 82 196 60 214 54" style="stroke:var(--a2)" stroke-width="3" stroke-dasharray="2 9"/>' +
      '<rect x="190" y="14" width="64" height="104" rx="16" style="fill:var(--bg1);stroke:var(--faint)" stroke-width="2.5" stroke-dasharray="5 6"/><path d="M222 44 v24" style="stroke:var(--bad)" stroke-width="5"/><path d="M210 56 a15 15 0 1 0 24 0" style="stroke:var(--bad)" stroke-width="5"/>' +
      '<circle cx="222" cy="150" r="26" style="fill:none;stroke:var(--a1)" stroke-width="2" stroke-dasharray="3 6"/><circle cx="222" cy="150" r="9" style="fill:var(--a1)"/><circle cx="222" cy="150" r="3" style="fill:var(--bg0)"/></svg>'
  };

  // ------------------------------------------------------------------ flow
  var order = ['lang', 's1', 's2', 's3', 's4', 's5', 'profile', 'perm'];
  var step = 0, replay = false, touchX = null, emojiPick = null;
  var QUICK_EMOJI = ['🙂', '😎', '🦊', '🐱', '🐼', '🦁', '🚗', '🌙'];

  function permRows() {
    var p = U.perm();
    function row(ic, ttl, sub, ok, act) {
      return '<div class="perm"><div class="ic">' + icon(ic, 22) + '</div><div class="tx"><div class="b">' + esc(ttl) + '</div><div class="muted small">' + esc(sub) + '</div></div>' +
        (ok ? '<span class="ok">' + icon('check', 24) + '</span>' : '<button class="btn sm" data-a="' + act + '">' + esc(t('allow')) + '</button>') + '</div>';
    }
    return row('gps', t('s_loc'), t('ob_perm_loc'), p.loc, 'perm-loc') + row('bell', t('s_notif'), t('ob_perm_notif'), p.notif, 'perm-notif');
  }

  function slideHtml(id) {
    var me = (U.net().me) || {};
    if (id === 'lang') {
      return '<div class="h1">زبان · Language</div><p>' + esc(t('ob_lang_s')) + '</p><div class="langs">' + H.langs.map(function (l) {
        return '<div class="' + (l.id === H.S.lang ? 'on' : '') + '" data-a="intro-lang" data-v="' + l.id + '">' + esc(l.name) + '</div>';
      }).join('') + '</div>';
    }
    if (id === 'profile') {
      emojiPick = emojiPick == null ? (me.emoji || '') : emojiPick;
      return '<div id="obAv">' + U.av(me.id || 'me', (document.getElementById('obName') ? document.getElementById('obName').value : me.name) || '?', emojiPick, '', 'lg') + '</div>' +
        '<div class="h1 m16">' + esc(t('ob_name_t')) + '</div><p>' + esc(t('ob_name_s')) + '</p>' +
        '<input class="in m16" id="obName" maxlength="24" style="max-width:320px;text-align:center" placeholder="' + esc(t('your_name_ph')) + '" value="' + esc(me.name && me.name.indexOf('Hamsu-') !== 0 ? me.name : '') + '">' +
        '<div class="emo m16" style="max-width:340px">' + QUICK_EMOJI.map(function (e) {
          return '<span class="' + (e === emojiPick ? 'on' : '') + '" data-a="intro-emoji" data-v="' + esc(e) + '">' + esc(e) + '</span>';
        }).join('') + '</div>';
    }
    if (id === 'perm') {
      return '<div class="h1">' + esc(t('ob_perm_t')) + '</div><p>' + esc(t('ob_perm_s')) + '</p><div id="obPerm" style="width:100%;display:flex;flex-direction:column;align-items:center;margin-top:10px">' + permRows() + '</div>';
    }
    return '<div class="art">' + H.ART[id] + '</div><div class="h1">' + esc(t('ob_' + id + '_t')) + '</div><p>' + esc(t('ob_' + id + '_s')) + '</p>';
  }

  function build() {
    var el = U.$('intro');
    el.className = 'on';
    el.innerHTML = '<div class="bgfx"></div><div class="pager"><div class="slides" id="slides">' +
      order.map(function (id) { return '<div class="slide" id="sl-' + id + '">' + slideHtml(id) + '</div>'; }).join('') + '</div></div>' +
      '<div class="intro-foot"><div class="dots" id="obDots">' + order.map(function () { return '<i></i>'; }).join('') + '</div>' +
      '<button class="btn block" id="obNext" data-a="intro-next"></button><div class="tc m8" style="height:30px"><span class="muted b" id="obSkip" data-a="intro-skip" style="cursor:pointer;padding:6px 14px">' + esc(t('skip')) + '</span></div></div>';
    update(false);
    var pager = el.querySelector('.pager');
    pager.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
    pager.addEventListener('touchend', function (e) {
      if (touchX == null) return;
      var dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) < 60) return;
      var fwd = H.isRtl() ? dx > 0 : dx < 0;
      if (fwd) next(); else H.Intro.back();
    }, { passive: true });
  }

  function update(animate) {
    var s = U.$('slides');
    if (!s) return;
    var rtl = H.isRtl();
    s.style.transition = animate ? '' : 'none';
    s.style.transform = 'translateX(' + (rtl ? '' : '-') + (step * 100) + '%)';
    if (!animate) { void s.offsetWidth; s.style.transition = ''; }
    U.qsa('#obDots i').forEach(function (d, i) { d.className = i === step ? 'on' : ''; });
    var last = step === order.length - 1;
    var id = order[step];
    U.$('obNext').textContent = last ? (replay ? t('done') : t('ob_start')) : (id === 'lang' ? t('continue') : t('next'));
    U.$('obSkip').style.visibility = (step >= 1 && step <= 5) ? 'visible' : 'hidden';
  }

  function next() {
    if (step >= order.length - 1) { finish(); return; }
    step++;
    update(true);
    H.vibrate(8);
  }

  function finish() {
    var nm = U.$('obName') ? U.$('obName').value.trim() : '';
    if (!replay) {
      var me = U.net().me || {};
      H.call('me', { name: nm || me.name, emoji: emojiPick || '' });
      H.S.onboarded = true;
      H.saveUi();
    }
    U.$('intro').className = '';
    U.$('intro').innerHTML = '';
    H.go('compass');
    if (!replay && !U.perm().loc) U.toast(t('ob_later'));
  }

  H.Intro = {
    open: function (isReplay) { replay = !!isReplay; step = 0; emojiPick = null; build(); },
    rerender: function () { if (H.Intro.active()) build(); },
    active: function () { return U.$('intro').className === 'on'; },
    back: function () {
      if (!H.Intro.active()) return false;
      if (step > 0) { step--; update(true); return true; }
      if (replay) { finish(); return true; }
      return true;
    },
    refresh: function () {
      var e = U.$('obPerm');
      if (e && H.Intro.active()) e.innerHTML = permRows();
    }
  };

  A['intro-next'] = next;
  A['intro-skip'] = function () { step = order.indexOf('profile'); update(true); };
  A['intro-lang'] = function (el) { H.setLang(el.getAttribute('data-v')); };
  A['intro-emoji'] = function (el) {
    emojiPick = el.getAttribute('data-v') === emojiPick ? '' : el.getAttribute('data-v');
    U.qsa('#sl-profile .emo span').forEach(function (s) { s.className = s.getAttribute('data-v') === emojiPick ? 'on' : ''; });
    var me = U.net().me || {}, nm = U.$('obName') ? U.$('obName').value : '';
    U.$('obAv').innerHTML = U.av(me.id || 'me', nm || '?', emojiPick, '', 'lg');
  };
})();
