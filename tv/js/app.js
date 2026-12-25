'use strict';
// Écrans : connexion, accueil, grilles, fiches, recherche, dossiers, réglages.
(() => {
  const win = S.$('win'), nav = S.$('nav'), esc = S.esc;
  let stack = [], view = null, actions = [], chunk = null;
  const byId = {};
  S.lib = null;

  const act = f => 'data-a="' + (actions.push(f) - 1) + '"';
  S.ok = e => {
    if (e.dataset.p) { S.player.show(); return S.player.press(e.dataset.p); }
    const f = actions[e.dataset.a]; if (f) f(e);
  };
  S.saver = on => { if (S.android) return window.TvMaxNative.awake(!on); try { const a = window.webapis.appcommon, k = on ? 'SCREEN_SAVER_ON' : 'SCREEN_SAVER_OFF'; a.setScreenSaver(a.AppCommonScreenSaverState[k]); } catch (e) { /* hors TV */ } };

  /* ---------- Navigation entre écrans ---------- */
  function render(v, keep) {
    view = v; actions = []; chunk = null;
    const inMenu = keep && S.nav.cur ? Array.prototype.indexOf.call(nav.children, S.nav.cur) : -1;
    nav.hidden = v.name === 'connect' || v.name === 'code';
    if (!nav.hidden) nav.innerHTML = [['home', 'play', 'Accueil'], ['search', 'search', 'Recherche'], ['folders', 'folder', 'Dossiers'], ['settings', 'gear', 'Réglages']]
      .map(n => '<div class="f' + (stack[0] && stack[0].name === n[0] ? ' on" aria-current="page' : '') + '" role="button" aria-label="' + n[2] + '" ' + act(() => root(n[0])) + '>' + S.icon(n[1]) + '</div>').join('');
    win.innerHTML = VIEWS[v.name](v);
    if (v.after) v.after();
    const h = win.querySelector('h1'); if (!keep) S.speak(h ? h.textContent : v.name === 'home' ? 'Accueil' : '');
    const sc = win.querySelector('.scroll');
    if (keep && v.top && sc) { sc.style.scrollBehavior = 'auto'; sc.scrollTop = v.top; sc.style.scrollBehavior = ''; }
    if (keep && v.rows) win.querySelectorAll('.row').forEach((r, i) => { r.style.scrollBehavior = 'auto'; r.scrollLeft = v.rows[i] || 0; r.style.scrollBehavior = ''; });
    const all = win.querySelectorAll('.f');
    if (S.$('sheet').hidden && !S.player.open) S.nav.focus(nav.children[inMenu] || (keep && all[v.idx]) || win.querySelector('.main') || win.querySelector('.card, .line, .keys .f, .pad .f') || all[0] || nav.querySelector('.on'), keep && !!all[v.idx]);
  }
  function remember() { if (!view) return; view.idx = Array.prototype.indexOf.call(win.querySelectorAll('.f'), S.nav.cur); const sc = win.querySelector('.scroll'); view.top = sc ? sc.scrollTop : 0; view.rows = Array.from(win.querySelectorAll('.row')).map(r => r.scrollLeft); }
  const go = v => {
    S.player.cancel(); remember(); stack.push(v); render(v);
    const x = v.name === 'detail' && byId[v.id];
    if (x) S.src.prepare(x).then(changed => { if (changed && view === v && !S.player.open) S.refresh(); }, () => {});
  };
  const root = n => { stack = [{ name: n }]; render(stack[0]); };
  S.refresh = () => { if (!view) return; remember(); render(view, true); };
  function back() {
    if (!S.$('sheet').hidden) return S.closeSheet();
    if (S.player.open) return S.player.key('back');
    if (stack.length > 1) { stack.pop(); return render(stack[stack.length - 1], true); }
    if (stack[0] && !['home', 'connect'].includes(stack[0].name)) return S.lib ? root('home') : root('connect');
    S.sheet('Quitter TvMAX ?', [{ name: 'Rester', run() {} }, { name: 'Quitter', run() { if (S.android) return window.TvMaxNative.exit(); try { window.tizen.application.getCurrentApplication().exit(); } catch (e) { /* hors TV */ } } }]);
  }

  /* ---------- Panneau de choix ---------- */
  let before = null, sheetOpts = [];
  S.sheet = (title, opts) => {
    if (S.$('sheet').hidden) before = S.nav.cur;
    sheetOpts = opts;
    S.$('sheet').innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="sheet-t"><h2 id="sheet-t">' + esc(title) + '</h2>' + opts.map((o, i) => '<div class="line f' + (o.on ? ' main' : '') + '" role="button" aria-label="' + esc([o.name, o.note, o.on && 'sélectionné'].filter(Boolean).join(', ')) + '" data-o="' + i + '"><span>' + (o.on ? '✓ ' : '') + esc(o.name) + '</span><span>' + esc(o.note || '') + '</span></div>').join('') + '</div>';
    S.$('sheet').hidden = false; S.nav.first();
  };
  S.closeSheet = () => { if (S.$('sheet').hidden) return; S.$('sheet').hidden = true; if (before && document.contains(before)) S.nav.focus(before, true); else S.nav.first(); };
  const okPlain = S.ok;
  S.ok = e => { if (e.dataset.o == null) return okPlain(e); const o = sheetOpts[e.dataset.o]; if (!o.keep) S.closeSheet(); o.run(); };

  /* ---------- Bibliothèque ---------- */
  let polling = null, stamp = '';
  function load() {
    return S.src.load().then(l => {
      const old = S.lib && stamp, now = l.at + '/' + l.scanning;
      stamp = now; S.lib = l; Object.keys(byId).forEach(k => delete byId[k]);
      l.movies.forEach(m => { byId[m.id] = m; });
      l.shows.forEach(s => { byId[s.id] = s; s.episodes.forEach(e => { byId[e.id] = e; e.show = s; }); });
      clearTimeout(polling);
      if (l.scanning) polling = setTimeout(() => load().catch(() => {}), 4000);
      if (old && old !== now && !S.player.open && S.$('sheet').hidden && view) { if (view.id && !byId[view.id]) root('home'); else S.refresh(); }
      return l;
    });
  }
  S.changed = () => { load().catch(() => {}); };
  const unseen = s => s.episodes.filter(e => !e.seen).length;
  const everything = () => S.lib.movies.concat(S.lib.shows);
  const SORTS = { recent: ['Ajout récent', (a, b) => b.added - a.added || a.title.localeCompare(b.title)], title: ['Titre', (a, b) => a.title.localeCompare(b.title)], year: ['Année', (a, b) => (b.year || 0) - (a.year || 0)], rating: ['Note', (a, b) => (b.rating || 0) - (a.rating || 0)] };
  const sortKey = () => { const k = S.get('sort', 'recent'); return k === 'recent' && !S.src.dated ? 'title' : k; };
  const sorted = l => l.slice().sort(SORTS[sortKey()][1]);
  function picks() { // même sélection toute la journée
    const d = new Date(), seed = d.getFullYear() * 400 + d.getMonth() * 31 + d.getDate();
    const h = s => { let x = seed; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) >>> 0; return x; };
    return everything().sort((a, b) => h(a.id) - h(b.id)).slice(0, 16);
  }
  function continuing() {
    const l = S.lib.movies.filter(m => m.pos > 0);
    S.lib.shows.forEach(s => {
      const last = s.episodes.filter(e => e.at).sort((a, b) => b.at - a.at)[0];
      if (!last) return;
      const e = last.pos > 0 ? last : last.seen ? s.episodes[s.episodes.indexOf(last) + 1] : null;
      if (e && !(e.seen && !e.pos)) l.push(Object.assign(Object.create(e), { at: last.at, real: e }));
    });
    return l.sort((a, b) => b.at - a.at).slice(0, 20);
  }

  /* ---------- Cartes ---------- */
  const TONES = ['#7a4b3a', '#3f5a66', '#5b4a72', '#4f6247', '#7a623a', '#6b3f50'];
  const tone = s => TONES[s.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
  const img = (x, kind) => { const u = S.src.image(x, kind); return u ? '<img alt="" onerror="this.remove()" src="' + esc(u) + '">' : ''; };
  const length = x => (x.info && x.info.duration) || x.dur || 0;
  const pct = x => x.pos && length(x) ? '<div class="bar" style="width:' + Math.min(100, x.pos / length(x) * 100) + '%"></div>' : '';
  const state = (x, fresh) => fresh ? 'non vu' : x.pos && length(x) ? 'vu à ' + Math.round(Math.min(100, x.pos / length(x) * 100)) + ' %' : x.seen ? 'vu' : '';
  const named = a => 'aria-label="' + esc(a.filter(Boolean).join(', ')) + '" ';
  function poster(x) {
    const show = x.type === 'show', fresh = show ? unseen(x) > 0 : !x.seen && !x.pos;
    const seasons = show ? new Set(x.episodes.map(e => e.season)).size : 0;
    const sub = show ? seasons + (seasons > 1 ? ' saisons' : ' saison') : x.year || (x.info.duration ? S.dur(x.info.duration) : '');
    return '<div class="card f" role="button" ' + named([x.title, sub, state(x, fresh)]) + act(() => go({ name: 'detail', id: x.id })) + '><div class="art" style="background:' + tone(x.title) + '">' +
      (x.poster ? '' : img(x, 'thumb')) + '<div class="ph"' + (x.poster ? '' : ' style="background:linear-gradient(rgba(0,0,0,.6),rgba(0,0,0,0) 80%)"') + '>' + esc(x.title) + '</div>' + (x.poster ? img(x, 'poster') : '') +
      (fresh ? '<div class="new"></div>' : '') + pct(x) + '</div><div class="name">' + esc(x.title) + '</div><div class="sub">' + esc(sub) + '</div></div>';
  }
  const epName = e => 'S' + e.season + ' · É' + e.episode + (e.episodeTitle ? ' – ' + e.episodeTitle : '');
  const wide = (x, title, sub, f) => '<div class="card wide f" role="button" ' + named([title, sub, state(x, !x.seen && !x.pos)]) + act(f) + '><div class="art" style="background:' + tone(x.title) + '"><div class="ph">' + esc(x.title) + '</div>' + img(x, 'thumb') +
    '<div class="go">' + S.icon('play') + '</div>' + (x.seen || x.pos ? '' : '<div class="new"></div>') + pct(x) + '</div><div class="name">' + esc(title) + '</div><div class="sub">' + esc(sub) + '</div></div>';
  const play = (x, at) => S.player.play(x, x.show ? x.show.episodes : [x], at == null ? x.pos : at);
  const row = (title, cards, all) => cards.length ? '<div class="rowhead"><h2>' + esc(title) + '</h2>' + (all ? '<div class="all f" role="button" aria-label="Tout voir, ' + esc(title) + '" ' + act(all) + '>Tout voir</div>' : '') + '</div><div class="row" role="group" aria-label="' + esc(title) + '">' + cards.join('') + '</div>' : '';
  const top = (t, tools, logo) => '<div class="top">' + (logo ? '<img class="logo" src="img/logo-clair.png" alt="TvMAX">' : '<h1>' + esc(t) + '</h1>') + '<div class="tools">' + (tools || '') + '</div></div>';
  const tool = (icon, name, f) => '<div class="round f" role="button" aria-label="' + name + '" ' + act(f) + '>' + S.icon(icon) + '</div>';
  const sortTool = () => tool('sort', 'Trier', () => S.sheet('Trier par', Object.keys(SORTS).filter(k => S.src.dated || k !== 'recent').map(k => ({ name: SORTS[k][0], on: sortKey() === k, run() { S.set('sort', k); S.refresh(); } }))));
  const empty = (t, p) => '<div class="empty"><h2>' + esc(t) + '</h2><p>' + esc(p) + '</p></div>';

  // Grandes bibliothèques : les cartes sont ajoutées au fil du défilement.
  function grid(list) {
    let n = Math.max(63, Math.ceil(((view.idx || 0) + 30) / 7) * 7);
    const html = '<div class="grid">' + list.slice(0, n).map(poster).join('') + '</div>';
    chunk = e => {
      const g = win.querySelector('.grid');
      if (n >= list.length || !g || !g.contains(e) || Array.prototype.indexOf.call(g.children, e) < n - 24) return;
      g.insertAdjacentHTML('beforeend', list.slice(n, n + 56).map(poster).join('')); n += 56;
    };
    return html;
  }
  S.nav.onmove = e => { if (chunk) chunk(e); };

  /* ---------- Écrans ---------- */
  let digits = '', query = '', found = [], searching = false;
  const VIEWS = {
    connect() {
      return '<div class="page">' + top('Choisir une source') + '<div class="scroll">' +
        (found.length ? '' : empty(searching ? 'Recherche sur votre réseau…' : 'Aucune source trouvée', 'Vérifiez que la Freebox est allumée et que son partage multimédia (UPnP AV) est actif. Vous pouvez aussi lancer TvMAX sur un ordinateur.')) +
        found.map(f => '<div class="line f" role="button" ' + act(() => f.box ? useBox(f.box) : pickHost(f.host)) + '><span>' + esc(f.name) + '</span><span>' + esc(f.host) + '</span></div>').join('') +
        '<div class="btns">' + (searching ? '' : '<div class="btn f" role="button" ' + act(search) + '>Chercher à nouveau</div>') + '<div class="btn f" role="button" ' + act(() => { digits = ''; go({ name: 'code', ip: true }); }) + '>Adresse d’un ordinateur</div></div></div></div>';
    },
    code(v) {
      const keys = '123456789'.split('').concat(v.ip ? '.' : '⌫', '0', v.ip ? '⌫' : 'OK');
      return '<div class="page">' + top(v.ip ? 'Adresse de l’ordinateur' : 'Code affiché sur l’ordinateur') + '<div class="scroll"><p class="empty" style="padding:20px 200px">' +
        (v.ip ? 'Exemple : 192.168.1.20' : 'Ouvrez http://localhost:8765 sur l’ordinateur pour voir le code.') + '</p><div class="code">' + esc(digits || '–') + '</div><div class="pad">' +
        keys.map(k => '<div class="f" role="button" aria-label="' + ({ '⌫': 'Effacer', '.': 'Point' }[k] || k) + '" ' + act(() => key(k)) + '>' + k + '</div>').join('') + (v.ip ? '<div class="f" style="width:318px" role="button" ' + act(() => key('OK')) + '>OK</div>' : '') + '</div></div></div>';
    },
    home() {
      const l = S.lib, all = everything();
      const tools = sortTool() + tool('reload', 'Actualiser', () => S.src.rescan().then(() => { S.toast('Actualisation en cours'); setTimeout(() => load().catch(fail), 1200); }).catch(fail));
      if (!all.length) return '<div class="page">' + top('Accueil', tools, true) + '<div class="scroll">' + (l.scanning ? empty('Lecture de vos dossiers…', 'Les vidéos apparaîtront ici.') : empty('Aucune vidéo', S.src.emptyHint)) + '</div></div>';
      const more = (t, k) => () => go({ name: 'list', title: t, kind: k });
      return '<div class="page">' + top('Accueil', tools, true) + '<div class="scroll">' +
        row('Reprendre', continuing().map(x => { const r = x.real || x; return wide(r, r.title, r.type === 'episode' ? epName(r) : r.year || '', () => play(r)); })) +
        row('Sélection du jour', picks().map(poster), more('Toutes les vidéos', 'all')) +
        row('Films', sorted(l.movies).slice(0, 24).map(poster), more('Films', 'movies')) + row('Séries', sorted(l.shows).slice(0, 24).map(poster), more('Séries', 'shows')) + '</div></div>';
    },
    list(v) { return '<div class="page">' + top(v.title, sortTool()) + '<div class="scroll">' + grid(sorted(v.kind === 'movies' ? S.lib.movies : v.kind === 'shows' ? S.lib.shows : everything())) + '</div></div>'; },
    detail(v) {
      const x = byId[v.id], show = x.type === 'show';
      const seasons = show ? Array.from(new Set(x.episodes.map(e => e.season))) : [];
      const cur = show ? x.episodes.find(e => e.pos) || x.episodes.find(e => !e.seen) || x.episodes[0] : x;
      if (show && v.season == null) v.season = cur.season;
      const i = x.info || {}, vid = i.video;
      const meta = [x.type === 'episode' ? epName(x) : x.year, i.duration ? S.dur(i.duration) : '', S.quality(vid), vid && vid.hdr, x.rating ? '★ ' + String(x.rating).replace('.', ',') : '', (x.genres || []).join(', ')].filter(Boolean).join('  ·  ');
      const b = (t, f, c) => '<div class="btn f ' + (c || '') + '" role="button" ' + (c === 'main' ? 'aria-describedby="about" ' : c === 'on' ? 'aria-label="' + esc(t) + ', sélectionnée" ' : '') + act(f) + '>' + esc(t) + '</div>';
      const seen = show ? !unseen(x) : x.seen;
      const mark = () => { (show ? x.episodes : [x]).forEach(e => { e.seen = !seen; e.pos = 0; e.at = Date.now(); S.src.progress(e, { seen: !seen }).catch(fail); }); S.refresh(); };
      const spec = (k, t) => t ? '<div><b>' + k + '</b><span>' + esc(t) + '</span></div>' : '';
      return '<div class="page detail"><div class="scroll"><div class="hero">' + img(x, 'backdrop') + '</div><div style="position:relative"><div class="info"><h1>' + esc(x.title) + '</h1><div id="about"><div class="meta">' + esc(meta) + '</div><p class="plot">' + esc(x.overview) + '</p>' +
        ((x.cast || []).length ? '<p class="meta">Avec ' + esc(x.cast.join(', ')) + '</p>' : '') + '</div></div><div class="btns">' +
        b((cur.pos ? 'Reprendre à ' + S.time(cur.pos) : 'Lire') + (show ? ' · S' + cur.season + ' É' + cur.episode : ''), () => play(cur), 'main') + (cur.pos ? b('Depuis le début', () => play(cur, 0)) : '') + b(seen ? 'Marquer non vu' : 'Marquer vu', mark) + '</div>' +
        (show ? '<div class="btns">' + seasons.map(n => b(n ? 'Saison ' + n : 'Épisodes spéciaux', () => { v.season = n; S.refresh(); }, n === v.season ? 'on' : '')).join('') + '</div><div class="row">' +
          x.episodes.filter(e => e.season === v.season).map(e => wide(e, e.episode + '. ' + (e.episodeTitle || 'Épisode ' + e.episode), [i2(e), S.quality(e.info.video)].filter(Boolean).join(' · '), () => play(e))).join('') + '</div>'
          : '<div class="specs">' + spec('Fichier', x.file) + spec('Dossier', x.folder) + spec('Format', [i.container, i.size && S.size(i.size)].filter(Boolean).join(' · ')) +
          spec('Vidéo', vid && [vid.codec, vid.w && vid.w + ' × ' + vid.h, vid.hdr].filter(Boolean).join(' · ')) +
          spec('Audio', (i.audio || []).map(a => [S.lang(a.lang), a.codec, S.channels(a.ch)].filter(Boolean).join(' ')).join(', ')) +
          spec('Sous-titres', i.subs.map(s => S.lang(s.lang) + ' ' + s.codec + (s.forced ? ' forcés' : '')).concat(x.subs.map(s => s.label + ' (fichier)')).join(', ')) + '</div>') + '</div></div></div>';
    },
    search() {
      const q = norm(query), res = q ? everything().filter(x => norm(x.title).includes(q) || (x.cast || []).some(c => norm(c).includes(q))) : [];
      const k = 'abcdefghijklmnopqrstuvwxyz0123456789'.split('');
      const type = f => () => { query = f(query).slice(0, 40); S.refresh(); const n = win.querySelectorAll('.results .card').length; S.speak(query ? query + ', ' + (n ? n + (n > 1 ? ' résultats' : ' résultat') : 'aucun résultat') : 'Recherche vide'); };
      return '<div class="page">' + top('Recherche') + '<div class="query">' + esc(query || ' ') + '</div><div class="keys">' + k.map(c => '<div class="f" role="button" ' + act(type(s => s + c)) + '>' + c + '</div>').join('') +
        '<div class="f big" role="button" ' + act(type(s => s + ' ')) + '>Espace</div><div class="f big" role="button" ' + act(type(s => s.slice(0, -1))) + '>Effacer</div><div class="f big" role="button" ' + act(type(() => '')) + '>Vider</div></div>' +
        '<div class="scroll results"><div class="grid">' + res.slice(0, 60).map(poster).join('') + '</div>' + (q && !res.length ? '<div class="empty" style="padding:80px 40px">Aucun titre ne correspond</div>' : '') + '</div></div>';
    },
    folders(v) {
      const at = v.path || '', dirs = {}, files = [];
      Object.keys(byId).forEach(k => {
        const x = byId[k]; if (x.type === 'show') return;
        if (x.folder === at) files.push(x);
        else if (!at || x.folder.indexOf(at + '/') === 0) { const n = x.folder.slice(at ? at.length + 1 : 0).split('/')[0]; dirs[n] = (dirs[n] || 0) + 1; }
      });
      return '<div class="page">' + top(at ? at.split('/').pop() : 'Dossiers') + '<div class="scroll">' +
        Object.keys(dirs).sort((a, b) => a.localeCompare(b)).map(n => '<div class="line f" role="button" ' + act(() => go({ name: 'folders', path: at ? at + '/' + n : n })) + '><span>' + esc(n) + '</span><span>' + dirs[n] + (dirs[n] > 1 ? ' vidéos' : ' vidéo') + '</span></div>').join('') +
        files.sort((a, b) => a.file.localeCompare(b.file)).map(x => '<div class="line f" role="button" ' + act(() => go({ name: 'detail', id: x.id })) + '><span>' + esc(x.file) + '</span><span>' + esc([i2(x), x.info.size && S.size(x.info.size)].filter(Boolean).join(' · ')) + '</span></div>').join('') +
        (!files.length && !Object.keys(dirs).length ? empty('Aucune vidéo', S.src.emptyHint) : '') + '</div></div>';
    },
    tmdb() {
      return '<div class="page">' + top('Affiches et résumés') + '<div class="scroll"><div class="info"><p>Créez une clé API gratuite sur themoviedb.org, puis saisissez-la ici. ' + (S.android ? 'Avec l’application Google Home ou Google TV du téléphone' : 'Avec l’application SmartThings du téléphone') + ', vous pouvez la coller dans le champ.</p><p class="meta">Les titres de vos vidéos sont alors envoyés à TMDB. Ce produit utilise l’API TMDB mais n’est ni approuvé ni certifié par TMDB.</p></div>' +
        '<div class="btns"><div class="field f main" role="button" aria-label="Clé TMDB, champ de saisie" ' + act(() => S.$('key').focus()) + '><input id="key" tabindex="-1" autocomplete="off" spellcheck="false" aria-label="Clé TMDB" value="' + esc(S.get('tmdb', '')) + '"></div></div><div class="btns"><div class="btn f" role="button" ' +
        act(() => { S.set('tmdb', S.$('key').value.trim()); back(); S.src.enrich().then(ok => { S.toast(ok ? 'Fiches à jour' : 'Affiches désactivées'); }, e => S.toast(e.message)); }) + '>Enregistrer</div></div></div></div>';
    },
    settings() {
      const L = { fr: 'Français', en: 'Anglais', es: 'Espagnol', de: 'Allemand', it: 'Italien', ja: 'Japonais' }, Z = { 36: 'Petite', 48: 'Moyenne', 60: 'Grande', 74: 'Très grande' };
      const H = { 5: '5 secondes', 10: '10 secondes', 20: '20 secondes', 0: 'Jamais, touche Retour' };
      const line = (a, b, f) => '<div class="line f" role="button" ' + named([a, b]) + act(f) + '><span>' + esc(a) + '</span><span>' + esc(b) + '</span></div>';
      const choose = (t, k, d, map) => line(t, map[S.get(k, d)], () => S.sheet(t, Object.keys(map).map(o => ({ name: map[o], on: String(S.get(k, d)) === o, run() { S.set(k, o); S.refresh(); } }))));
      const flip = (t, k, d) => line(t, S.get(k, d) ? 'Oui' : 'Non', () => { S.set(k, !S.get(k, d)); S.refresh(); });
      return '<div class="page">' + top('Réglages') + '<div class="scroll">' + choose('Langue audio préférée', 'audio', 'fr', L) + choose('Taille des sous-titres', 'subSize', 48, Z) + choose('Couleur des sous-titres', 'subColor', 'blanc', S.SUB.color) + choose('Fond des sous-titres', 'subBack', 'aucun', S.SUB.back) + flip('Afficher les sous-titres par défaut', 'subsOn', false) +
        choose('Masquer les commandes de lecture après', 'osd', 5, H) + flip('Enchaîner les épisodes', 'auto', true) + (S.lib.convert ? flip('Convertir les pistes DTS et TrueHD', 'convert', true) : '') +
        (S.src.tmdb ? line('Affiches et résumés (clé TMDB)', S.get('tmdb', '') ? 'Activés' : 'Désactivés', () => go({ name: 'tmdb' })) : '') +
        line('Source', S.src.label(), () => S.sheet('Changer de source ?', [{ name: 'Annuler', run() {} }, { name: 'Choisir une autre source', run: search }])) +
        '<div class="subdemo" aria-hidden="true"><div style="' + S.subStyle() + '"><span>Exemple de sous-titre</span></div></div></div></div>';
    }
  };
  const i2 = e => e.info.duration ? S.dur(e.info.duration) : '';
  const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

  /* ---------- Connexion ---------- */
  function search() {
    found = []; searching = true; S.lib = null; clearTimeout(polling); stack = [{ name: 'connect' }]; render(stack[0]);
    const upd = () => { if (view && view.name === 'connect') S.refresh(); };
    Promise.all([
      S.findBox().then(b => { found.unshift({ host: b.host, name: b.name, box: b }); upd(); }, () => {}),
      S.discover((host, name) => { found.push({ host: host, name: name }); upd(); })
    ]).then(() => { searching = false; upd(); });
  }
  function useBox(b) { S.set('box', b); S.set('kind', 'box'); boot(); }
  function pickHost(h) { S.set('host', h); digits = ''; go({ name: 'code' }); }
  function key(k) {
    if (k === '⌫') digits = digits.slice(0, -1);
    else if (k !== 'OK') digits = (digits + k).slice(0, view.ip ? 15 : 6);
    if (view.ip && k === 'OK') {
      const h = digits + ':8765';
      return S.request(h, '/api/ping', null, 4000).then(r => { if (r.app !== 'salon') throw 0; pickHost(h); }).catch(() => S.toast('TvMAX ne répond pas à cette adresse'));
    }
    S.refresh();
    if (!view.ip && digits.length === 6) S.request(S.get('host', ''), '/api/pair', { code: digits }).then(r => { S.set('token', r.token); S.set('kind', 'mac'); boot(); }, e => { digits = ''; S.refresh(); S.toast(e.message); });
  }
  function fail(e) {
    if (e && e.status === 401) { S.set('token', ''); S.toast('Cet appareil doit être reconnecté'); return search(); }
    S.toast((e && e.message) || 'Erreur');
  }
  function boot() {
    const kind = S.get('kind', '');
    win.innerHTML = '<div class="splash"><img src="img/logo-clair.png" alt="TvMAX"><p>Connexion…</p></div>';
    win.focus(); // le guide vocal exige un élément actif dès l'ouverture
    if (!kind) return S.findBox().then(useBox, search); // premier lancement : la Freebox d'abord
    S.src = kind === 'box' ? S.BoxSource(S.get('box', null)) : S.MacSource();
    load().then(() => root('home'), e => { fail(e); if (!e || e.status !== 401) search(); });
  }

  /* ---------- Télécommande ---------- */
  const KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 10009: 'back', 27: 'back', 8: 'back', 415: 'play', 19: 'pause', 10252: 'playpause', 32: 'playpause', 413: 'stop', 412: 'rw', 417: 'ff' };
  ['MediaPlay', 'MediaPause', 'MediaPlayPause', 'MediaStop', 'MediaRewind', 'MediaFastForward'].concat('0123456789'.split('')).forEach(k => { try { window.tizen.tvinputdevice.registerKey(k); } catch (e) { /* touche absente */ } });
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') { // clavier de la TV ou du téléphone ouvert
      if ([13, 65376, 65385, 27, 10009, 38, 40].includes(e.keyCode)) { e.preventDefault(); e.target.blur(); S.nav.focus(S.nav.cur, true); }
      return;
    }
    const k = e.keyCode >= 48 && e.keyCode <= 57 ? String(e.keyCode - 48) : KEYS[e.keyCode]; if (!k) return;
    e.preventDefault(); S.remote(k);
  });
  // Une touche, d'où qu'elle vienne : clavier ici, dispatchKeyEvent sur Android.
  S.remote = k => {
    if (/^\d$/.test(k)) { if (view && view.name === 'code' && S.$('sheet').hidden) key(k); return; }
    if (document.activeElement && document.activeElement.tagName === 'INPUT') { if (k === 'back') { document.activeElement.blur(); S.nav.focus(S.nav.cur, true); } return; }
    if (k === 'back') return back();
    if (S.player.open && S.$('sheet').hidden) return S.player.key(k);
    if (k === 'ok') { if (!S.nav.alive()) return S.nav.first(); return S.ok(S.nav.cur); }
    if (['left', 'right', 'up', 'down'].includes(k)) S.nav.move(k);
  };
  if (S.android) ['focusin', 'focusout'].forEach(n => document.addEventListener(n, e => { if (e.target.tagName === 'INPUT') window.TvMaxNative.typing(n === 'focusin'); }));

  // Aperçu dans un navigateur : l'écran 1920 × 1080 est mis à l'échelle.
  const fit = () => { const k = Math.min(innerWidth / 1920, innerHeight / 1080); S.$('stage').style.transform = k === 1 ? '' : 'translate(' + (innerWidth - 1920 * k) / 2 + 'px,' + (innerHeight - 1080 * k) / 2 + 'px) scale(' + k + ')'; };
  if (!S.tv || S.android) { addEventListener('resize', fit); fit(); }
  boot();
})();
