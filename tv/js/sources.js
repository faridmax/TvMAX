'use strict';
// D'où viennent les vidéos : la Freebox en direct (DLNA), ou TvMAX sur un ordinateur.
(() => {
  /* ---------- Ordinateur ---------- */
  S.MacSource = () => {
    const host = S.get('host', ''), api = (r, d) => S.request(host, r, d);
    const url = (route, extra) => 'http://' + host + route + '?t=' + S.get('token', '') + (extra || '');
    return {
      dated: true, label: () => host, hint: '. Installez ffmpeg sur l’ordinateur pour convertir ce fichier.',
      emptyHint: 'Ajoutez un dossier depuis http://localhost:8765 sur l’ordinateur.',
      load: () => api('/api/library'), rescan: () => api('/api/rescan', {}), prepare: () => Promise.resolve(false),
      progress: (x, d) => api('/api/progress/' + x.id, d), sub: (x, i) => api('/sub/' + x.id + '/' + i),
      image: (x, kind) => url('/img/' + x.id + '/' + kind), stream: x => url('/stream/' + x.id + '/video.' + x.ext),
      convert: (x, start, audio) => url('/convert/' + x.id, '&start=' + start + '&audio=' + audio)
    };
  };

  /* ---------- Freebox ---------- */
  const http = (url, o) => new Promise((ok, ko) => {
    o = o || {};
    const x = new XMLHttpRequest();
    x.open(o.body ? 'POST' : 'GET', url);
    x.timeout = o.timeout || 25000; // un disque en veille met du temps à répondre
    if (o.binary) x.responseType = 'arraybuffer';
    Object.keys(o.headers || {}).forEach(k => x.setRequestHeader(k, o.headers[k]));
    x.onload = () => x.status >= 200 && x.status < 300 ? ok(x) : ko({ status: x.status, network: true, message: 'Erreur ' + x.status });
    x.onerror = x.ontimeout = () => ko({ status: 0, network: true, message: 'La Freebox ne répond pas' });
    x.send(o.body || null);
  });
  const tagText = (n, t) => { const e = n.getElementsByTagName(t)[0]; return e ? e.textContent.trim() : ''; };
  const xml = s => new DOMParser().parseFromString(s, 'text/xml');
  const esc = S.esc;

  S.findBox = () => {
    const gw = S.gateway();
    if (!/^\d+\.\d+\.\d+\.\d+$/.test(gw)) return Promise.reject({ message: 'Passerelle inconnue' });
    const base = 'http://' + gw + ':52424';
    return http(base + '/device.xml', { timeout: 4000 }).then(x => {
      const d = xml(x.responseText);
      const s = Array.prototype.find.call(d.getElementsByTagName('service'), n => /:ContentDirectory:/.test(tagText(n, 'serviceType')));
      if (!s) throw { message: 'Partage multimédia absent' };
      const path = tagText(s, 'controlURL');
      return { host: gw, name: tagText(d, 'friendlyName') || 'Freebox', base: base, control: base + (path[0] === '/' ? '' : '/') + path };
    });
  };

  const VIDEO = /\.(mkv|mp4|m4v|mov|avi|divx|webm|ts|m2ts|mts|mpe?g|vob|wmv|asf|flv|3gp|ogv)$/i;
  const SUB = /\.(srt|vtt|ass|ssa)$/i, IMAGE = /\.(jpe?g|png|webp)$/i;
  const SKIP_ROOT = /^(tv|musiques?|music|audio|photos?|images?|pictures)$/i;
  const SKIP_DIR = /^(lost\+found|private|musiques?|photos|samples?|extras|trailers|\..*|\$recycle\.bin|system volume information)$/i;
  const EXT = f => { const m = /\.[^.]+$/.exec(f); return m ? m[0].toLowerCase() : ''; };
  const hash = s => { let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(16) + (b >>> 0).toString(16); };
  const store = (k, v) => { try { S.set(k, v); } catch (e) { console.warn('Mémoire de la TV pleine', k); } };

  S.BoxSource = box => {
    const lib = { scanning: false, at: 0, movies: [], shows: [], convert: false };
    const infos = S.get('box.infos', {}), seen = S.get('box.progress', {}), meta = S.get('box.meta', {});
    let crawling = null, probing = false;

    /* Parcours des dossiers */
    function browse(id, from) {
      from = from || 0;
      const body = '<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:Browse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><ObjectID>' + esc(id) +
        '</ObjectID><BrowseFlag>BrowseDirectChildren</BrowseFlag><Filter>*</Filter><StartingIndex>' + from + '</StartingIndex><RequestedCount>200</RequestedCount><SortCriteria></SortCriteria></u:Browse></s:Body></s:Envelope>';
      return http(box.control, { body: body, headers: { 'content-type': 'text/xml; charset="utf-8"', SOAPACTION: '"urn:schemas-upnp-org:service:ContentDirectory:1#Browse"' } }).then(x => {
        const d = xml(x.responseText), r = xml(tagText(d, 'Result') || '<r/>');
        const total = Number(tagText(d, 'TotalMatches')) || 0, n = Number(tagText(d, 'NumberReturned')) || 0;
        const out = {
          dirs: Array.from(r.getElementsByTagName('container')).map(c => ({ id: c.getAttribute('id'), name: tagText(c, 'dc:title') })),
          files: Array.from(r.getElementsByTagName('item')).map(i => ({ name: tagText(i, 'dc:title'), url: Array.from(i.getElementsByTagName('res')).map(e => e.textContent.trim()).find(u => /^http:/.test(u)) })).filter(f => f.url)
        };
        if (!n || from + n >= total) return out;
        return browse(id, from + n).then(m => ({ dirs: out.dirs.concat(m.dirs), files: out.files.concat(m.files) }));
      });
    }
    function crawl() {
      if (crawling) return crawling;
      lib.scanning = true;
      const list = [], visited = {};
      let failed = 0, first = null;
      const walk = (id, path) => {
        if (visited[id] || path.length > 12) return Promise.resolve();
        visited[id] = true;
        return browse(id).then(r => {
          const vids = r.files.filter(f => VIDEO.test(f.name) && !/[-_. ]sample\./i.test(f.name));
          vids.forEach(f => {
            const stem = f.name.slice(0, -EXT(f.name).length), near = g => g.name.indexOf(stem) === 0;
            const art = r.files.find(g => IMAGE.test(g.name) && near(g)) || (vids.length === 1 && r.files.find(g => /^(poster|folder|cover)\./i.test(g.name) && IMAGE.test(g.name)));
            list.push({ u: f.url, n: f.name, d: path.join('/'), a: art ? art.url : undefined, s: r.files.filter(g => SUB.test(g.name) && near(g)).map(g => ({ u: g.url, l: g.name.slice(stem.length, -EXT(g.name).length).replace(/^\./, '') || 'Externe', x: EXT(g.name) })) });
          });
          return r.dirs.filter(c => !(path.length ? SKIP_DIR : id === '0' ? SKIP_ROOT : SKIP_DIR).test(c.name))
            .reduce((p, c) => p.then(() => walk(c.id, id === '0' ? [] : path.concat(c.name))), Promise.resolve());
        }, e => { failed++; if (id === '0') first = e; });
      };
      crawling = walk('0', []).then(() => {
        crawling = null; lib.scanning = false;
        if (first) throw first;
        // Une panne en cours de route ne doit pas vider la bibliothèque connue.
        if (!failed || list.length >= S.get('box.files', []).length) { store('box.files', list); build(list); }
        enrich().catch(e => S.toast(e.message));
        probeAll();
      });
      crawling.catch(() => { crawling = null; lib.scanning = false; });
      return crawling;
    }

    /* Mise en forme : mêmes objets que ceux envoyés par le serveur sur ordinateur */
    function build(list) {
      const old = {}, urls = {}, shows = {}, movies = [];
      lib.movies.forEach(m => { old[m.id] = m; }); lib.shows.forEach(s => s.episodes.forEach(e => { old[e.id] = e; }));
      list.forEach(f => {
        if (urls[f.u]) return;
        urls[f.u] = true;
        const id = hash(f.d + '/' + f.n), p = seen[id] || {}, n = S.names.parsePath('/' + f.d + '/' + f.n);
        const x = Object.assign(old[id] || {}, {
          id: id, type: n.type, title: n.title, year: n.year, rawTitle: n.title, rawYear: n.year, season: n.season, episode: n.episode, episodeTitle: n.episodeTitle || undefined,
          overview: '', rating: null, genres: [], cast: [], art: { poster: f.a }, poster: !!f.a, added: 0, folder: f.d, file: f.n, ext: EXT(f.n).slice(1), url: f.u,
          info: infos[id] || { container: EXT(f.n).slice(1).toUpperCase(), size: 0, duration: 0, video: null, audio: [], subs: [], todo: true },
          subs: f.s.map((s, i) => ({ i: i, label: s.l, url: s.u, ext: s.x })), pos: p.pos || 0, dur: p.dur || 0, seen: !!p.seen, at: p.at || 0
        });
        if (x.type === 'movie') return movies.push(x);
        const k = S.names.showKey(x.title);
        if (!shows[k]) shows[k] = { id: hash('show:' + k), type: 'show', title: x.title, rawTitle: x.title, year: null, overview: '', rating: null, genres: [], cast: [], art: {}, poster: false, added: 0, episodes: [] };
        shows[k].year = shows[k].rawYear = shows[k].year || x.year;
        shows[k].episodes.push(x);
      });
      lib.movies = movies;
      lib.shows = Object.keys(shows).map(k => shows[k]);
      lib.shows.forEach(s => s.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode));
      applyMeta(); lib.at = Date.now();
    }

    /* Lecture des en-têtes par petits morceaux */
    function reader(url) {
      const get = (a, b) => http(url, { binary: true, headers: { Range: 'bytes=' + a + '-' + b } }).then(x => {
        const m = /\/(\d+)$/.exec(x.getResponseHeader('content-range') || '');
        if (x.status !== 206 || !m) throw { network: true, message: 'Lecture partielle refusée' };
        return { from: a, data: new S.probe.Bytes(x.response), size: Number(m[1]) };
      });
      return get(0, 65535).then(first => {
        const blocks = [first];
        return {
          size: first.size,
          at(pos, len) {
            len = Math.max(0, Math.min(len, first.size - pos));
            if (!len) return Promise.resolve(new S.probe.Bytes(0));
            const hit = blocks.find(b => pos >= b.from && pos + len <= b.from + b.data.length);
            const cut = b => b.data.subarray(pos - b.from, pos - b.from + len);
            if (hit) return Promise.resolve(cut(hit));
            if (len > 24e6) return Promise.reject(new Error('en-tête trop volumineux'));
            return get(pos, Math.min(first.size, pos + Math.max(len, 65536)) - 1).then(b => { blocks.push(b); if (blocks.length > 4) blocks.splice(1, 1); return cut(b); });
          }
        };
      });
    }
    function prepare(x) {
      if (x.type === 'show' || !x.info.todo) return Promise.resolve(false);
      if (!x.job) x.job = reader(x.url).then(r => S.probe.probe(r, '.' + x.ext)).then(i => { delete i.cover; x.info = infos[x.id] = i; x.job = null; return true; }, e => { x.job = null; throw e; });
      return x.job;
    }
    function probeAll() { // en arrière-plan, un fichier à la fois, jamais pendant une lecture
      if (probing) return;
      probing = true;
      const todo = lib.movies.concat(...lib.shows.map(s => s.episodes)).filter(x => x.info.todo);
      let n = 0;
      const next = () => {
        if (S.src !== self || !todo.length) { probing = false; store('box.infos', infos); return; }
        if (S.player.open) return setTimeout(next, 5000);
        prepare(todo.shift()).catch(() => {}).then(() => { if (++n % 20 === 0) store('box.infos', infos); setTimeout(next, 30); });
      };
      next();
    }

    /* Fiches TMDB, seulement si une clé est saisie */
    const IMG = 'https://image.tmdb.org/t/p/';
    const key = x => (x.type === 'show' ? 'tv' : 'movie') + ':' + S.names.showKey(x.rawTitle) + ':' + (x.rawYear || '');
    function applyMeta() {
      const on = !!S.get('tmdb', '');
      const set = (x, m) => Object.assign(x, { title: m.title || x.rawTitle, year: x.rawYear || m.year, overview: m.overview || '', rating: m.rating || null, genres: m.genres || [], cast: m.cast || [], art: Object.assign({}, x.art, { poster: x.art.poster || m.poster, backdrop: m.backdrop }) });
      lib.movies.concat(lib.shows).forEach(x => {
        const m = on && meta[key(x)]; if (!m || m.none) return;
        set(x, m); x.poster = !!x.art.poster;
        if (x.type === 'show') x.episodes.forEach(e => {
          const d = ((m.seasons || {})[e.season] || {})[e.episode];
          e.title = x.title; e.art = { still: d && d.still, backdrop: m.backdrop }; if (d && d.title) e.episodeTitle = d.title; if (d) e.overview = d.overview;
        });
      });
    }
    function enrich() {
      const k = S.get('tmdb', '');
      if (!k) return Promise.resolve(false);
      const get = (route, q) => {
        q = Object.assign({ language: 'fr-FR' }, k.length > 40 ? {} : { api_key: k }, q);
        return http('https://api.themoviedb.org/3' + route + '?' + Object.keys(q).map(n => n + '=' + encodeURIComponent(q[n])).join('&'), { headers: k.length > 40 ? { Authorization: 'Bearer ' + k } : {} })
          .then(x => JSON.parse(x.responseText), e => { throw { status: e.status, message: e.status === 401 ? 'Clé TMDB refusée' : 'TMDB ne répond pas' }; });
      };
      const one = x => {
        const kind = x.type === 'show' ? 'tv' : 'movie', find = q => get('/search/' + kind, q).then(r => (r.results || [])[0]);
        const id = key(x), old = meta[id], missing = x.type === 'show' && old && !old.none ? Array.from(new Set(x.episodes.map(e => e.season))).filter(n => !(old.seasons || {})[n]) : [];
        if (old && !missing.length) return Promise.resolve();
        const head = old ? Promise.resolve(old) : find(x.rawYear ? { query: x.rawTitle, [kind === 'tv' ? 'first_air_date_year' : 'year']: x.rawYear } : { query: x.rawTitle })
          .then(b => b || !x.rawYear ? b : find({ query: x.rawTitle })).then(b => b ? get('/' + kind + '/' + b.id, { append_to_response: 'credits' }) : null).then(d => {
            if (!d) return (meta[id] = { none: true });
            return (meta[id] = {
              tmdb: d.id, title: d.title || d.name, year: Number((d.release_date || d.first_air_date || '').slice(0, 4)) || null, overview: d.overview || '', rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
              genres: (d.genres || []).slice(0, 3).map(g => g.name), cast: ((d.credits || {}).cast || []).slice(0, 6).map(c => c.name),
              poster: d.poster_path ? IMG + 'w342' + d.poster_path : null, backdrop: d.backdrop_path ? IMG + 'w1280' + d.backdrop_path : null, seasons: {}
            });
          });
        return head.then(m => {
          if (m.none || x.type !== 'show') return;
          return Array.from(new Set(x.episodes.map(e => e.season))).filter(n => !m.seasons[n]).reduce((p, n) => p.then(() => get('/tv/' + m.tmdb + '/season/' + n).then(d => {
            m.seasons[n] = {}; (d.episodes || []).forEach(e => { m.seasons[n][e.episode_number] = { title: e.name, overview: (e.overview || '').slice(0, 400), still: e.still_path ? IMG + 'w300' + e.still_path : null }; });
          }, e => { if (e.status !== 404) throw e; m.seasons[n] = {}; })), Promise.resolve());
        });
      };
      return lib.movies.concat(lib.shows).reduce((p, x) => p.then(() => one(x)), Promise.resolve())
        .then(() => { store('box.meta', meta); applyMeta(); lib.at = Date.now(); if (S.src === self) S.changed(); return true; }, e => { store('box.meta', meta); throw e; });
    }

    const self = {
      dated: false, tmdb: true, label: () => box.name, hint: '. La TV ne prend pas en charge ce format.', emptyHint: 'Aucune vidéo n’a été trouvée sur les disques de la Freebox.',
      load() {
        if (lib.at || crawling) return Promise.resolve(lib);
        const known = S.get('box.files', []);
        const c = crawl().then(() => { if (S.src === self) S.changed(); return lib; });
        if (!known.length) return c;
        build(known); c.catch(e => S.toast(e.message)); // affichage immédiat, mise à jour ensuite
        return Promise.resolve(lib);
      },
      rescan: () => { crawl().then(() => { if (S.src === self) S.changed(); }, e => S.toast(e.message)); return Promise.resolve(); },
      prepare: prepare, enrich: enrich, stream: x => x.url, convert: () => '',
      progress(x, d) {
        const total = x.info.duration || d.dur || 0, done = total > 0 && d.pos / total > 0.93, p = seen[x.id] || {};
        seen[x.id] = typeof d.seen === 'boolean' ? { pos: 0, seen: d.seen, at: Date.now() } : { pos: done ? 0 : Math.round(d.pos), dur: Math.round(total), seen: done || !!p.seen, at: Date.now() };
        store('box.progress', seen); return Promise.resolve();
      },
      sub: (x, i) => http(x.subs[i].url, { binary: true }).then(r => S.subs.parse(S.subs.decode(new Uint8Array(r.response)), x.subs[i].ext)),
      image(x, kind) {
        const a = x.art || {};
        if (kind === 'poster') return a.poster;
        return a.still || a.backdrop || (x.type === 'movie' ? a.poster : '');
      }
    };
    return self;
  };
})();
