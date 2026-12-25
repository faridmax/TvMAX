'use strict';
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { parsePath, showKey, SEASON_DIR } = require('./names');
const { probe } = require('./probe');
const { json } = require('./store');
const tmdb = require('./tmdb');

const VIDEO = new Set('.mkv .mp4 .m4v .mov .avi .divx .webm .ts .m2ts .mts .mpg .mpeg .vob .wmv .asf .flv .3gp .ogv'.split(' '));
const SUBS = new Set(['.srt', '.vtt', '.ass', '.ssa']);
const SKIP = new Set(['node_modules', '$recycle.bin', 'system volume information', 'library', 'lost+found', '@eadir', 'sample', 'samples', 'extras', 'trailers']);
const id = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);

const cache = json('library.json', { files: {}, meta: {}, seasons: {} });
const progress = json('progress.json', {});
const state = { items: new Map(), shows: new Map(), scanning: false, scanned: 0, at: 0, error: null, missing: [] };

async function* walk(dir, depth = 0) {
  const list = await fs.readdir(dir, { withFileTypes: true });
  const files = list.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => e.name);
  yield { dir, files };
  if (depth >= 12) return;
  for (const e of list) {
    if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name.toLowerCase()) || /\.(app|photoslibrary|bundle)$/i.test(e.name)) continue;
    try { yield* walk(path.join(dir, e.name), depth + 1); } catch (err) { console.warn('Dossier ignoré :', e.name, err.code); }
  }
}

const tag = (xml, t) => {
  const m = new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i').exec(xml);
  return m && m[1].replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim() || null;
};
async function readNfo(file) {
  try {
    const x = (await fs.readFile(file, 'utf8')).slice(0, 200000);
    return {
      title: tag(x, 'title'), overview: tag(x, 'plot'), year: Number((tag(x, 'year') || tag(x, 'premiered') || '').slice(0, 4)) || null,
      rating: Number(tag(x, 'rating')) || null, genres: [...x.matchAll(/<genre>([^<]+)<\/genre>/gi)].map(m => m[1]).slice(0, 3)
    };
  } catch { return null; }
}

function findImage(dir, files, names) {
  for (const n of names) for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
    const f = files.find(x => x.toLowerCase() === (n + ext).toLowerCase());
    if (f) return path.join(dir, f);
  }
  return null;
}

async function indexFile(root, dir, name, files, alone) {
  const file = path.join(dir, name);
  const st = await fs.stat(file);
  const old = cache.data.files[file];
  let info = old && old.size === st.size && old.mtime === st.mtimeMs ? old.info : null;
  if (!info) {
    info = await probe(file);
    cache.data.files[file] = { size: st.size, mtime: st.mtimeMs, info, added: old?.added || Date.now() };
    cache.save();
  }
  const stem = path.basename(name, path.extname(name));
  const parsed = parsePath(file);
  const item = {
    id: id(file), path: file, mtime: st.mtimeMs, added: Math.max(st.birthtimeMs || 0, st.mtimeMs) || cache.data.files[file].added,
    folder: [path.basename(root), ...path.relative(root, dir).split(path.sep).filter(Boolean)].join('/'),
    file: name, info, ...parsed
  };
  item.subs = files.filter(f => SUBS.has(path.extname(f).toLowerCase()) && (path.basename(f, path.extname(f)) === stem || f.startsWith(stem + '.')))
    .map(f => ({ path: path.join(dir, f), label: path.basename(f, path.extname(f)).slice(stem.length).replace(/^\./, '') || 'Externe' }));
  item.poster = findImage(dir, files, [stem + '-poster', stem, ...(alone && item.type === 'movie' ? ['poster', 'folder', 'cover', 'movie'] : [])]);
  item.backdrop = findImage(dir, files, [stem + '-fanart', stem + '-backdrop', ...(alone && item.type === 'movie' ? ['fanart', 'backdrop'] : [])]);
  item.still = findImage(dir, files, [stem + '-thumb']);
  const nfo = files.find(f => f.toLowerCase() === (stem + '.nfo').toLowerCase()) || (alone && files.find(f => f.toLowerCase() === 'movie.nfo'));
  if (nfo) {
    const n = await readNfo(path.join(dir, nfo));
    if (n) item.nfo = n;
  }
  return item;
}

async function indexShow(first, eps) {
  const dir = path.dirname(first.path);
  const home = SEASON_DIR.test(path.basename(dir)) ? path.dirname(dir) : dir;
  let files = [];
  try { files = await fs.readdir(home); } catch {}
  return {
    id: id('show:' + showKey(first.title)), type: 'show', title: first.title, year: eps.find(e => e.year)?.year || null,
    poster: findImage(home, files, ['poster', 'folder', 'cover']), backdrop: findImage(home, files, ['fanart', 'backdrop']),
    nfo: files.includes('tvshow.nfo') ? await readNfo(path.join(home, 'tvshow.nfo')) : null,
    episodes: eps.sort((a, b) => a.season - b.season || a.episode - b.episode)
  };
}

async function scan(config) {
  if (state.scanning) return;
  Object.assign(state, { scanning: true, scanned: 0, error: null, missing: [] });
  try {
    const items = new Map();
    for (const root of config.folders) {
      try {
        for await (const { dir, files } of walk(root)) {
          const vids = files.filter(f => VIDEO.has(path.extname(f).toLowerCase()) && !/[-_. ]sample\./i.test(f));
          for (const v of vids) {
            try { const it = await indexFile(root, dir, v, files, vids.length === 1); items.set(it.id, it); state.scanned++; }
            catch (e) { console.warn('Fichier ignoré :', v, e.message); }
          }
        }
      } catch (e) {
        state.missing.push(root); // disque débranché : on garde ce qu'on savait déjà
        console.warn('Dossier inaccessible :', root, e.code || e.message);
      }
    }
    const groups = new Map();
    for (const it of items.values()) if (it.type === 'episode') {
      const k = showKey(it.title);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(it);
    }
    const shows = new Map();
    for (const eps of groups.values()) { const s = await indexShow(eps[0], eps); shows.set(s.id, s); }
    state.items = items; state.shows = shows; state.at = Date.now();
    if (config.tmdbKey) await enrich(config);
  } catch (e) { state.error = e.message; console.error(e); }
  finally { state.scanning = false; }
}

async function enrich(config) {
  const api = tmdb.client(config.tmdbKey, config.language);
  const { meta, seasons } = cache.data;
  const key = x => `${x.type}:${showKey(x.title)}:${x.year || ''}`;
  const todo = [...state.shows.values(), ...[...state.items.values()].filter(i => i.type === 'movie')];
  for (const x of todo) {
    try {
      const k = key(x);
      if (!meta[k]) { meta[k] = await api.lookup(x.type === 'show' ? 'tv' : 'movie', x.title, x.year); cache.save(); }
      x.meta = meta[k].none ? null : meta[k];
      if (x.type === 'show' && x.meta) for (const n of new Set(x.episodes.map(e => e.season))) {
        const sk = x.meta.tmdb + ':' + n;
        const known = seasons[sk];
        if (!known || x.episodes.some(e => e.season === n && !known[e.episode]) && Date.now() - (known.at || 0) > 864e5) { seasons[sk] = { ...await api.season(x.meta.tmdb, n), at: Date.now() }; cache.save(); }
        for (const e of x.episodes) if (e.season === n) e.meta = seasons[sk][e.episode] || null;
      }
    } catch (e) {
      if (e.status === 401) { state.error = 'Clé TMDB refusée'; return; }
      console.warn('TMDB :', x.title, e.message);
    }
  }
}

// Vue envoyée à la TV : jamais de chemin absolu.
function publicItem(x) {
  const m = x.meta || {}, n = x.nfo || {}, ep = x.type === 'episode';
  const p = progress.data[x.id];
  const { cover, ...info } = x.info;
  return {
    id: x.id, type: x.type, title: ep ? x.title : n.title || m.title || x.title, year: n.year || x.year || m.year || null,
    season: x.season, episode: x.episode, episodeTitle: ep ? n.title || m.title || x.episodeTitle : undefined,
    overview: n.overview || m.overview || '', rating: n.rating || m.rating || null, genres: n.genres?.length ? n.genres : m.genres || [], cast: m.cast || [],
    poster: !!(x.poster || m.posterPath || cover), backdrop: !!(x.backdrop || m.backdropPath || m.still || x.still),
    added: x.added, folder: x.folder, file: x.file, ext: path.extname(x.file).slice(1).toLowerCase(), info,
    subs: x.subs.map((s, i) => ({ i, label: s.label })),
    pos: p?.pos || 0, seen: !!p?.seen, at: p?.at || 0
  };
}
function publicShow(s) {
  const m = s.meta || {}, n = s.nfo || {};
  return {
    id: s.id, type: 'show', title: n.title || m.title || s.title, year: n.year || s.year || m.year || null,
    overview: n.overview || m.overview || '', rating: n.rating || m.rating || null, genres: n.genres?.length ? n.genres : m.genres || [], cast: m.cast || [],
    poster: !!(s.poster || m.posterPath), backdrop: !!(s.backdrop || m.backdropPath),
    added: Math.max(...s.episodes.map(e => e.added)), episodes: s.episodes.map(publicItem)
  };
}
const publicLibrary = () => ({
  scanning: state.scanning, at: state.at,
  movies: [...state.items.values()].filter(i => i.type === 'movie').map(publicItem),
  shows: [...state.shows.values()].map(publicShow)
});

function setProgress(itemId, { pos, dur, seen }) {
  const x = state.items.get(itemId);
  if (!x) return false;
  const total = x.info.duration || Number(dur) || 0;
  if (typeof seen === 'boolean') progress.data[itemId] = { pos: 0, seen, at: Date.now() };
  else {
    pos = Math.max(0, Number(pos) || 0);
    const done = total > 0 && pos / total > 0.93;
    progress.data[itemId] = { pos: done ? 0 : Math.round(pos), seen: done || !!progress.data[itemId]?.seen, at: Date.now() };
  }
  progress.save();
  return true;
}

module.exports = { state, scan, publicLibrary, setProgress, flush() { cache.flush(); progress.flush(); } };
