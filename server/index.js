'use strict';
const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream');
const { json } = require('./lib/store');
const lib = require('./lib/library');
const ff = require('./lib/ffmpeg');
const subs = require('./lib/subs');
const tmdb = require('./lib/tmdb');

const PORT = Number(process.env.SALON_PORT) || 8765;
const TV = path.join(__dirname, '..', 'tv');
const cfg = json('config.json', { folders: [], tmdbKey: '', language: 'fr-FR', code: String(crypto.randomInt(100000, 1000000)), tokens: [] });
cfg.flush();

const MIME = {
  mkv: 'video/x-matroska', webm: 'video/webm', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', divx: 'video/x-msvideo',
  ts: 'video/mp2t', m2ts: 'video/mp2t', mts: 'video/mp2t', mpg: 'video/mpeg', mpeg: 'video/mpeg', vob: 'video/mpeg', wmv: 'video/x-ms-wmv', asf: 'video/x-ms-asf', flv: 'video/x-flv', '3gp': 'video/3gpp', ogv: 'video/ogg',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8'
};
const mime = f => MIME[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream';

function send(res, code, body) {
  const b = Buffer.from(JSON.stringify(body));
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': b.length, 'cache-control': 'no-store' });
  res.end(b);
}
function body(req) {
  return new Promise((ok, ko) => {
    let s = '';
    req.setEncoding('utf8');
    req.on('data', d => { s += d; if (s.length > 1e5) { ko(new Error('trop long')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { ko(e); } });
    req.on('error', ko);
  });
}

async function sendFile(req, res, file, extra = {}) {
  const st = await fsp.stat(file);
  const head = { 'content-type': mime(file), 'accept-ranges': 'bytes', 'last-modified': st.mtime.toUTCString(), ...extra };
  let start = 0, end = st.size - 1, code = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = +m[1]; if (m[2]) end = Math.min(end, +m[2]); }
    else start = Math.max(0, st.size - +m[2]);
    if (start > end || start >= st.size) { res.writeHead(416, { 'content-range': `bytes */${st.size}` }); return res.end(); }
    code = 206;
    head['content-range'] = `bytes ${start}-${end}/${st.size}`;
  }
  head['content-length'] = Math.max(0, end - start + 1);
  res.writeHead(code, head);
  if (req.method === 'HEAD' || !st.size) return res.end();
  pipeline(fs.createReadStream(file, { start, end, highWaterMark: 1 << 20 }), res, () => {});
}

/* ---------- Appairage ---------- */
const tries = new Map();
function pair(ip, code) {
  const t = tries.get(ip) || { n: 0, until: 0 };
  if (t.until > Date.now()) return { code: 429, error: 'Trop d’essais, patientez une minute' };
  if (String(code) !== cfg.data.code) {
    if (++t.n >= 8) { t.n = 0; t.until = Date.now() + 60000; }
    tries.set(ip, t);
    return { code: 403, error: 'Code incorrect' };
  }
  tries.delete(ip);
  const token = crypto.randomBytes(24).toString('hex');
  cfg.data.tokens = [...cfg.data.tokens, token].slice(-20);
  cfg.flush();
  return { code: 200, token };
}
const authorized = (req, url) => cfg.data.tokens.includes(req.headers['x-salon'] || url.searchParams.get('t') || '');

/* ---------- Images ---------- */
async function image(req, res, id, kind) {
  const x = lib.state.items.get(id) || lib.state.shows.get(id);
  if (!x) return send(res, 404, {});
  const m = x.meta || {}, cache = { 'cache-control': 'private, max-age=86400' };
  const show = x.type === 'episode' ? [...lib.state.shows.values()].find(s => s.episodes.includes(x)) : null;
  const remote = (p, size) => p ? tmdb.image(p, size).catch(() => null) : null;
  let file = null;
  if (kind === 'poster') {
    file = x.poster || await remote(m.posterPath, 'w342');
    if (!file && x.info?.cover) {
      const c = x.info.cover;
      res.writeHead(200, { 'content-type': c.mime, 'content-length': c.size, ...cache });
      return pipeline(fs.createReadStream(x.path, { start: c.offset, end: c.offset + c.size - 1 }), res, () => {});
    }
  } else {
    file = x.still || x.backdrop || await remote(m.still, 'w780') || await remote(m.backdropPath, kind === 'backdrop' ? 'w1280' : 'w780');
    if (!file && x.path) file = await ff.thumb(x);
    if (!file && x.episodes) file = await ff.thumb(x.episodes[0]);
    if (!file && show) file = show.backdrop || await remote(show.meta?.backdropPath, 'w780');
  }
  if (!file) return send(res, 404, {});
  return sendFile(req, res, file, cache);
}

/* ---------- Administration : uniquement depuis cet ordinateur ---------- */
const lanIps = () => Object.values(os.networkInterfaces()).flat().filter(i => i.family === 'IPv4' && !i.internal).map(i => i.address);
function isLocal(req) {
  const ip = req.socket.remoteAddress || '';
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  const origin = req.headers.origin;
  return /^(::1|127\.|::ffff:127\.)/.test(ip) && ['localhost', '127.0.0.1', '[::1]'].includes(host) &&
    (!origin || origin === `http://${req.headers.host}`);
}
async function admin(req, res, url) {
  const route = url.pathname.slice(6);
  const s = lib.state, c = cfg.data;
  if (req.method === 'POST') {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, {});
    const b = await body(req);
    if (route === '/folders') {
      if (b.add) {
        const dir = path.resolve(String(b.add).replace(/^~(?=\/|$)/, os.homedir()));
        try { if (!(await fsp.stat(dir)).isDirectory()) throw 0; await fsp.readdir(dir); }
        catch { return send(res, 400, { error: 'Dossier introuvable ou accès refusé' }); }
        if (!c.folders.includes(dir)) c.folders.push(dir);
      }
      if (b.remove) c.folders = c.folders.filter(f => f !== b.remove);
    } else if (route === '/tmdb') c.tmdbKey = String(b.key || '').trim();
    else if (route === '/unpair') { c.tokens = []; c.code = String(crypto.randomInt(100000, 1000000)); }
    else if (route !== '/scan') return send(res, 404, {});
    cfg.flush();
    if (route !== '/unpair') rescan();
  } else if (route === '/browse') {
    const dir = path.resolve(url.searchParams.get('dir') || (process.platform === 'darwin' ? '/Volumes' : os.homedir()));
    try {
      const list = (await fsp.readdir(dir, { withFileTypes: true })).filter(e => (e.isDirectory() || e.isSymbolicLink()) && !e.name.startsWith('.')).map(e => e.name).sort((a, b) => a.localeCompare(b));
      return send(res, 200, { dir, parent: path.dirname(dir), list, home: os.homedir() });
    } catch { return send(res, 400, { error: 'Accès refusé à ce dossier' }); }
  } else if (route !== '/state') return send(res, 404, {});
  send(res, 200, {
    code: c.code, folders: c.folders, tmdb: !!c.tmdbKey, ffmpeg: !!ff.bin, devices: c.tokens.length, addresses: lanIps().map(i => `${i}:${PORT}`),
    scanning: s.scanning, scanned: s.scanned, error: s.error, missing: s.missing,
    movies: [...s.items.values()].filter(i => i.type === 'movie').length, shows: s.shows.size, episodes: [...s.items.values()].filter(i => i.type === 'episode').length
  });
}

/* ---------- Routes ---------- */
let again = false;
async function rescan() {
  if (lib.state.scanning) { again = true; return; }
  do { again = false; await lib.scan(cfg.data); } while (again);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (p === '/' || p.startsWith('/admin')) {
    if (!isLocal(req)) return send(res, 403, { error: 'Réglages accessibles uniquement depuis l’ordinateur qui héberge le serveur (http://localhost:' + PORT + ')' });
    return p === '/' ? sendFile(req, res, path.join(__dirname, 'admin.html'), { 'cache-control': 'no-store' }) : admin(req, res, url);
  }
  res.setHeader('access-control-allow-origin', '*');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-headers': 'content-type, x-salon', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-private-network': 'true', 'access-control-max-age': '86400' });
    return res.end();
  }
  if (p === '/tv') { res.writeHead(302, { location: '/tv/' }); return res.end(); }
  if (p.startsWith('/tv/')) {
    const file = path.join(TV, path.normalize(decodeURIComponent(p.slice(4)) || 'index.html'));
    if (!file.startsWith(TV + path.sep) || !fs.existsSync(file)) return send(res, 404, {});
    return sendFile(req, res, file, { 'cache-control': 'no-store' });
  }
  if (p === '/api/ping') return send(res, 200, { app: 'salon', name: os.hostname().replace(/\.local$/, '') });
  if (p === '/api/pair' && req.method === 'POST') { const r = pair(req.socket.remoteAddress, (await body(req)).code); return send(res, r.code, r); }

  if (!authorized(req, url)) return send(res, 401, { error: 'Appareil non appairé' });
  if (p === '/api/library') return send(res, 200, { ...lib.publicLibrary(), convert: !!ff.bin });
  if (p === '/api/rescan' && req.method === 'POST') { rescan(); return send(res, 200, {}); }

  const m = /^\/(api\/progress|img|sub|stream|convert)\/([0-9a-f]{16})(?:\/([^/]*))?$/.exec(p);
  if (!m) return send(res, 404, {});
  const [, route, id, arg] = m;
  if (route === 'api/progress' && req.method === 'POST') return send(res, lib.setProgress(id, await body(req)) ? 200 : 404, {});
  if (route === 'img') return image(req, res, id, arg);
  const x = lib.state.items.get(id);
  if (!x) return send(res, 404, {});
  if (route === 'sub') { const s = x.subs[Number(arg)]; return s ? send(res, 200, await subs.load(s.path)) : send(res, 404, {}); }
  if (route === 'stream') return sendFile(req, res, x.path);
  if (route === 'convert') {
    if (!ff.bin) return send(res, 501, { error: 'ffmpeg absent' });
    if (req.method === 'HEAD') { res.writeHead(200, { 'content-type': 'video/mp2t' }); return res.end(); }
    return ff.convert(x.path, x.info, Math.max(0, Number(url.searchParams.get('start')) || 0), Math.max(0, parseInt(url.searchParams.get('audio')) || 0), res);
  }
  send(res, 404, {});
}

const server = http.createServer((req, res) => handle(req, res).catch(e => {
  if (e.code !== 'ENOENT') console.warn(req.method, req.url.split('?')[0], e.message);
  if (!res.headersSent) send(res, e.code === 'ENOENT' ? 404 : e instanceof SyntaxError ? 400 : 500, { error: 'Fichier indisponible' }); else res.destroy();
}));
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé : TvMAX tourne peut-être déjà.` : e.message); process.exit(1); });
server.listen(PORT, () => {
  console.log(`\n  TvMAX est prêt.\n\n  Réglages    http://localhost:${PORT}/\n  Adresse TV  ${lanIps().map(i => i + ':' + PORT).join('  ou  ') || '(pas de réseau)'}\n  Code TV     ${cfg.data.code}\n  ffmpeg      ${ff.bin || 'absent (facultatif)'}\n`);
  rescan();
  setInterval(rescan, 15 * 60000).unref();
});
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { lib.flush(); process.exit(0); });
