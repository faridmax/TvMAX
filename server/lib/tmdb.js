'use strict';
// Fiches et affiches TMDB. N'est appelé que si l'utilisateur a saisi une clé.
const fs = require('fs/promises');
const path = require('path');
const { DATA } = require('./store');

const API = process.env.SALON_TMDB_API || 'https://api.themoviedb.org/3';
const IMG = process.env.SALON_TMDB_IMG || 'https://image.tmdb.org/t/p';

function client(key, language) {
  const bearer = key.length > 40;
  async function get(route, params = {}) {
    const q = new URLSearchParams({ language, ...params });
    if (!bearer) q.set('api_key', key);
    for (let i = 0; ; i++) {
      const r = await fetch(`${API}${route}?${q}`, { headers: bearer ? { authorization: 'Bearer ' + key } : {}, signal: AbortSignal.timeout(15000) });
      if (r.status === 429 && i < 4) { await new Promise(f => setTimeout(f, 1500 * (i + 1))); continue; }
      if (r.status === 404) return null;
      if (!r.ok) throw Object.assign(new Error('TMDB ' + r.status), { status: r.status });
      return r.json();
    }
  }
  async function lookup(kind, title, year) {
    const yearKey = kind === 'tv' ? 'first_air_date_year' : 'year';
    let res = await get('/search/' + kind, year ? { query: title, [yearKey]: year } : { query: title });
    if (year && !res?.results?.length) res = await get('/search/' + kind, { query: title });
    const best = res?.results?.[0];
    if (!best) return { none: true };
    const d = await get(`/${kind}/${best.id}`, { append_to_response: 'credits' }) || best;
    return {
      tmdb: d.id, title: d.title || d.name, overview: d.overview || '',
      year: Number((d.release_date || d.first_air_date || '').slice(0, 4)) || null,
      rating: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
      genres: (d.genres || []).map(g => g.name).slice(0, 3),
      cast: (d.credits?.cast || []).slice(0, 6).map(c => c.name),
      posterPath: d.poster_path || null, backdropPath: d.backdrop_path || null
    };
  }
  async function season(id, n) {
    const d = await get(`/tv/${id}/season/${n}`);
    const out = {};
    for (const e of d?.episodes || []) out[e.episode_number] = { title: e.name, overview: e.overview || '', still: e.still_path || null };
    return out;
  }
  return { lookup, season };
}

async function image(p, size) {
  if (!/^\/[\w.-]+$/.test(p)) return null;
  const file = path.join(DATA, 'img', `tmdb-${size}-${p.slice(1)}`);
  try { await fs.access(file); return file; } catch {}
  const r = await fetch(`${IMG}/${size}${p}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) return null;
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  await fs.writeFile(tmp, Buffer.from(await r.arrayBuffer()));
  await fs.rename(tmp, file);
  return file;
}
module.exports = { client, image };
