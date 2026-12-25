'use strict';
// Lecteur plein écran : commandes, pistes, sous-titres, reprise, conversion.
(() => {
  const P = S.player = { open: false };
  const HARD = /^(DTS|TrueHD)/;
  const box = () => S.$('player');
  let item, next, eng, pos, off, conv, audioIdx, textSel, cues, delay, ratio, hideT, clearT, saved, seekT, target, tried, ended;

  const total = () => item.info.duration || (eng.duration() ? eng.duration() + off : 0);
  const canConvert = () => !!(S.lib && S.lib.convert);
  const label = x => x.type === 'episode' ? x.title + ' – S' + x.season + ' E' + x.episode + (x.episodeTitle ? ' ' + x.episodeTitle : '') : x.title;

  // Apparence des sous-titres texte, réglable pour les images claires et la basse vision.
  S.SUB = { color: { blanc: 'Blanc', jaune: 'Jaune', cyan: 'Cyan', vert: 'Vert' }, back: { aucun: 'Aucun', voile: 'Semi-transparent', noir: 'Noir' } };
  S.subStyle = () => 'font-size:' + S.get('subSize', 48) + 'px;color:' + ({ jaune: '#ffee32', cyan: '#5ff4ff', vert: '#7dff7a' }[S.get('subColor', 'blanc')] || '#fff') + ';--back:' + ({ voile: 'rgba(0,0,0,.6)', noir: '#000' }[S.get('subBack', 'aucun')] || 'transparent');

  function draw() {
    box().innerHTML = '<div id="subs"></div><div id="busy"></div><div id="osd"><div class="title"><h1>' + S.esc(label(item)) + '</h1><div class="sub">' +
      S.esc([S.quality(item.info.video), item.info.video && item.info.video.hdr, item.info.container].filter(Boolean).join(' · ')) + '</div></div>' +
      '<div class="ctl"><div class="time"><span id="t0"></span><span id="t1"></span></div><div class="track f" data-p="bar" role="button" aria-label="Position, gauche et droite pour se déplacer"><div><i id="fill"></i></div></div><div class="pbtns">' +
      [['back', 'back', 'Reculer de 10 s'], ['play', 'pause', 'Lecture ou pause'], ['fwd', 'fwd', 'Avancer de 30 s'], ['audio', 'audio', 'Audio'], ['subs', 'subs', 'Sous-titres'], ['ratio', 'ratio', 'Format de l’image']]
        .concat(next ? [['next', 'next', 'Épisode suivant']] : [])
        .map(b => '<div class="f" role="button" aria-label="' + b[2] + '" data-p="' + b[0] + '">' + S.icon(b[1]) + '</div>').join('') + '</div></div></div>';
    S.$('subs').style.cssText = S.subStyle();
  }
  function paint() {
    const d = total(), p = target == null ? pos : target;
    S.$('t0').textContent = S.time(p);
    S.$('t1').textContent = d ? '-' + S.time(d - p) : '';
    S.$('fill').style.width = d ? Math.min(100, p / d * 100) + '%' : '0';
    const b = box().querySelector('[data-p=play]'), st = eng.playing() ? 'pause' : 'play';
    if (b.dataset.s !== st) { b.dataset.s = st; b.innerHTML = S.icon(st); b.setAttribute('aria-label', st === 'pause' ? 'Pause' : 'Lecture'); }
  }
  const visible = () => box().classList.contains('osd');
  P.show = stay => {
    if (!visible()) S.nav.focus(box().querySelector('[data-p=play]'));
    box().classList.add('osd'); paint(); clearTimeout(hideT);
    if (!stay && S.hold()) hideT = setTimeout(() => { if (P.open && eng.playing() && S.$('sheet').hidden) box().classList.remove('osd'); else if (P.open) P.show(); }, S.hold() * 1000);
  };
  const busy = b => { const e = S.$('busy'); if (e) e.hidden = !b; };
  const say = t => { const e = S.$('subs'); if (e) e.innerHTML = t ? '<span>' + S.esc(t) + '</span>' : ''; };
  const plain = t => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/\\N/g, '\n');

  function save(force) {
    if (!force && Math.abs(pos - saved) < 10) return;
    if (pos < 5 && !force) return;
    saved = pos;
    const d = total(); if (d) item.dur = d;
    if (d && pos / d > 0.93) { item.pos = 0; item.seen = true; } else item.pos = Math.round(pos);
    item.at = Date.now();
    S.src.progress(item, { pos: pos, dur: d }).catch(() => {});
  }
  function start(at) {
    busy(true); say('');
    off = conv ? at : 0; pos = at;
    const v = item.info.video;
    eng.open(conv ? S.src.convert(item, Math.floor(at), audioIdx) : S.src.stream(item),
      { start: conv ? 0 : at, ratio: ratio, uhd: !!v && v.w > 1920 });
    if (conv) off = Math.floor(at);
  }
  const typed = t => eng.tracks().filter(x => x.type === t);

  function applyTracks() {
    if (conv) return;
    const a = typed('AUDIO');
    if ((audioIdx > 0 || S.android) && a[audioIdx]) try { eng.audio(a[audioIdx].index); } catch (e) { S.toast('Cette piste audio ne peut pas être sélectionnée'); }
    const t = typed('TEXT');
    if (textSel && textSel.kind === 'in' && t[textSel.i]) try { eng.text(t[textSel.i].index); } catch (e) { S.toast('Ces sous-titres ne sont pas pris en charge par la TV'); }
    else eng.text(null);
  }
  function cue() { if (!cues) return; const ms = pos * 1000 - delay; say(cues.filter(x => x.s <= ms && x.e > ms).map(x => x.t).join('\n')); }
  const cb = {
    ready() {
      busy(false); applyTracks(); P.show();
      const a = item.info.audio[audioIdx] || item.info.audio[0];
      if (S.tv && !conv && a && !typed('AUDIO').some(t => !t.bad)) S.toast('Pas de son : la TV ne lit pas l’audio ' + a.codec + ' de ce fichier');
    },
    time(s) {
      if (target != null) return;
      pos = s + off; save();
      cue();
      if (visible()) paint();
    },
    end() {
      if (ended) return;
      const d = total();
      if (d && pos < d * 0.9 && conv) return cb.error('conversion interrompue');
      ended = true; if (d) pos = d; save(true);
      if (next && S.get('auto', true)) P.play(next.item, next.queue, 0); else P.close();
    },
    error(msg) {
      if (!conv && canConvert() && !tried) { tried = conv = true; S.toast('Format refusé par le lecteur : conversion en cours'); return start(pos); }
      P.close();
      S.toast('Lecture impossible (' + msg + ')' + (canConvert() ? '' : S.src.hint));
    },
    busy,
    text(t, ms) { if (!textSel || textSel.kind !== 'in') return; clearTimeout(clearT); say(plain(t)); if (ms > 0) clearT = setTimeout(() => say(''), ms); }
  };

  function external(i) { S.src.sub(item, i).then(c => { if (textSel && textSel.kind === 'ext' && textSel.i === i) { cues = c; cue(); } }, () => S.toast('Sous-titres illisibles')); }

  // Lit d'abord les pistes du fichier, sans bloquer la lecture si la source est lente.
  let asked = 0;
  P.cancel = () => { asked++; };
  P.play = (it, queue, at) => {
    const n = ++asked, go = () => { if (n === asked) { asked++; P.start(it, queue, at); } };
    setTimeout(go, 5000);
    S.src.prepare(it).then(go, go);
  };
  P.start = (it, queue, at) => {
    if (P.open) { if (!ended) save(true); eng.close(); }
    item = it; queue = queue || [];
    const k = queue.indexOf(it);
    next = k >= 0 && queue[k + 1] ? { item: queue[k + 1], queue: queue } : null;
    P.open = true; ended = tried = conv = false; cues = null; delay = 0; target = null; saved = at || 0; pos = at || 0; off = 0; ratio = 'fit'; textSel = null;
    eng = S.android ? S.AndroidEngine(cb) : S.tv ? S.TvEngine(cb) : S.WebEngine(cb);
    const want = S.get('audio', 'fr'), au = it.info.audio;
    audioIdx = Math.max(0, au.findIndex(a => S.isLang(a.lang, want)));
    if (!S.android && S.get('convert', true) && canConvert() && au[audioIdx] && HARD.test(au[audioIdx].codec)) conv = true;
    if (S.get('subsOn', false)) {
      const e = it.subs.findIndex(s => /(^|[ ._-])(fr|fre|fra|french|vf)([ ._-]|$)/i.test(s.label));
      const n = it.info.subs.findIndex(s => S.isLang(s.lang, 'fr') && !s.forced);
      if (e >= 0 || it.subs.length) textSel = { kind: 'ext', i: Math.max(0, e) }; else if (n >= 0) textSel = { kind: 'in', i: n };
    }
    document.body.classList.add('playing'); box().hidden = false; draw();
    if (textSel && textSel.kind === 'ext') external(textSel.i);
    S.saver(false); P.show(); S.speak(label(it)); start(at || 0);
  };
  P.close = () => {
    if (!P.open) return;
    P.cancel();
    if (!ended) save(true);
    P.open = false; [hideT, clearT, seekT].forEach(clearTimeout);
    eng.close(); S.closeSheet(); box().hidden = true; box().innerHTML = ''; box().classList.remove('osd');
    document.body.classList.remove('playing'); S.saver(true); S.refresh();
  };
  P.toggle = () => { if (eng.playing()) { eng.pause(); save(true); } else eng.play(); P.show(); setTimeout(() => { if (P.open) paint(); }, 150); };
  P.skip = d => {
    const t = total();
    target = Math.max(0, Math.min(t ? t - 3 : Infinity, (target == null ? pos : target) + d));
    P.show(); clearTimeout(seekT);
    seekT = setTimeout(() => { const to = target; target = null; pos = to; say(''); S.speak(S.spoken(to)); if (conv) start(to); else eng.seek(to); }, 450);
  };

  P.press = what => {
    if (what === 'play' || what === 'bar') return P.toggle();
    if (what === 'back') return P.skip(-10);
    if (what === 'fwd') return P.skip(30);
    if (what === 'next') return P.play(next.item, next.queue, next.item.pos);
    if (what === 'ratio') { ratio = { fit: 'auto', auto: 'fill', fill: 'fit' }[ratio]; eng.ratio(ratio); S.toast({ fit: 'Image entière', auto: S.android ? 'Image agrandie' : 'Format automatique', fill: 'Image étirée' }[ratio]); return P.show(); }
    if (what === 'audio') return audioMenu();
    if (what === 'subs') return subMenu();
  };
  function audioMenu() {
    const names = item.info.audio.length ? item.info.audio : typed('AUDIO');
    const opts = names.map((a, i) => ({
      name: a.name || S.lang(a.lang), note: [a.name && S.lang(a.lang), a.codec, S.channels(a.ch)].filter(Boolean).join(' · '), on: i === audioIdx,
      run() {
        const tr = typed('AUDIO'), hard = !S.android && HARD.test(a.codec || '') && canConvert() && S.get('convert', true), was = conv;
        audioIdx = i;
        if (hard || conv) { conv = hard; return start(pos); }
        if (!tr[i]) return S.toast(S.tv ? 'La TV ne propose pas cette piste' : 'Changement de piste disponible sur la TV');
        try { eng.audio(tr[i].index); } catch (e) { S.toast('Cette piste audio ne peut pas être sélectionnée'); }
      }
    }));
    if (canConvert()) opts.push({ name: conv ? 'Lire le fichier d’origine' : 'Convertir le son', note: conv ? '' : 'si aucun son', run() { conv = !conv; tried = true; start(pos); } });
    S.sheet('Audio', opts);
  }
  function subMenu() {
    const pick = sel => { textSel = sel; cues = null; say(''); S.set('subsOn', !!sel); if (sel && sel.kind === 'ext') { eng.text(null); external(sel.i); } else applyTracks(); };
    const opts = [{ name: 'Désactivés', on: !textSel, run: () => pick(null) }];
    item.subs.forEach(s => opts.push({ name: s.label, note: 'Fichier', on: !!textSel && textSel.kind === 'ext' && textSel.i === s.i, run: () => pick({ kind: 'ext', i: s.i }) }));
    if (!conv && S.tv) (item.info.subs.length ? item.info.subs : typed('TEXT')).forEach((s, i) => opts.push({ name: s.name || S.lang(s.lang), note: [s.codec, s.forced && 'forcés'].filter(Boolean).join(' · '), on: !!textSel && textSel.kind === 'in' && textSel.i === i, run: () => pick({ kind: 'in', i: i }) }));
    if (cues) [['Afficher 0,5 s plus tôt', -500], ['Afficher 0,5 s plus tard', 500]].forEach(d => opts.push({ name: d[0], keep: true, run() { delay += d[1]; cue(); S.toast('Décalage : ' + (delay / 1000).toFixed(1).replace('.', ',') + ' s'); } }));
    S.sheet('Sous-titres', opts);
  }

  P.key = k => {
    if (k === 'back') return visible() && eng.playing() ? box().classList.remove('osd') : P.close();
    if (k === 'stop') return P.close();
    if (k === 'playpause') return P.toggle();
    if (k === 'play') { eng.play(); return P.show(); }
    if (k === 'pause') { eng.pause(); return P.show(); }
    if (k === 'rw') return P.skip(-30);
    if (k === 'ff') return P.skip(30);
    const bar = visible() && S.nav.cur && S.nav.cur.dataset.p === 'bar';
    if (!visible() || bar) {
      if (k === 'left') return P.skip(-10);
      if (k === 'right') return P.skip(bar ? 30 : 10);
      if (k === 'ok') return P.toggle();
      if (!visible()) return P.show();
    }
    if (k === 'ok') { P.show(); return P.press(S.nav.cur.dataset.p); }
    S.nav.move(k); P.show();
  };
  document.addEventListener('visibilitychange', () => { if (!P.open) return; if (document.hidden) { save(true); eng.sleep(); } else eng.wake(); });
})();
