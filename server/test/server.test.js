'use strict';
// Serveur complet avec un faux TMDB et un faux ffmpeg.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { sampleMkv } = require('./fixtures');

test('fiches TMDB, conversion, progression', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'salon-'));
  const vids = path.join(dir, 'v'); fs.mkdirSync(vids);
  fs.writeFileSync(path.join(vids, 'Moon.2009.mkv'), sampleMkv());
  fs.writeFileSync(path.join(vids, 'Colony.S01E02.mkv'), sampleMkv());
  const ff = path.join(dir, 'ffmpeg');
  fs.writeFileSync(ff, `#!/bin/sh\necho $$ > "${dir}/pid"\necho "$@"\nexec sleep 30\n`, { mode: 0o755 });
  const tm = http.createServer((q, r) => {
    const u = new URL(q.url, 'http://x');
    const a = u.pathname.startsWith('/img') ? null : u.pathname.startsWith('/search') ? { results: [{ id: 7 }] }
      : u.pathname.includes('/season/') ? { episodes: [{ episode_number: 2, name: 'Le Mur', still_path: '/s.jpg' }] }
        : { id: 7, title: 'Lune', overview: 'Résumé', vote_average: 7.84, genres: [{ name: 'SF' }], poster_path: '/p.jpg', credits: { cast: [{ name: 'A' }] } };
    r.end(a ? JSON.stringify(a) : 'IMG');
  });
  await new Promise(f => tm.listen(0, '127.0.0.1', f));
  const tb = 'http://127.0.0.1:' + tm.address().port, port = 20000 + Math.floor(Math.random() * 20000), B = 'http://127.0.0.1:' + port;
  const data = path.join(dir, 'd'); fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ folders: [vids], tmdbKey: 'k', code: '123456' }));
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env: { ...process.env, SALON_DATA: data, SALON_PORT: port, SALON_FFMPEG: ff, SALON_TMDB_API: tb, SALON_TMDB_IMG: tb + '/img' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => { const end = new Promise(f => srv.once('exit', f)); srv.kill(); await end; tm.close(); tm.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true }); });
  await new Promise(f => srv.stdout.once('data', f));
  const post = (r, b, h) => fetch(B + r, { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json', ...h } });
  const { token } = await (await post('/api/pair', { code: '123456' })).json();
  const lib = async () => (await fetch(B + '/api/library?t=' + token)).json();
  let l;
  for (let i = 0; i < 50; i++) { l = await lib(); if (l.at && !l.scanning) break; await new Promise(f => setTimeout(f, 50)); }
  const m = l.movies[0];
  assert.deepStrictEqual([m.title, m.overview, m.rating, m.poster, l.convert], ['Lune', 'Résumé', 7.8, true, true]);
  assert.strictEqual(l.shows[0].episodes[0].episodeTitle, 'Le Mur');
  assert.strictEqual(await (await fetch(`${B}/img/${m.id}/poster?t=${token}`)).text(), 'IMG');

  const ac = new AbortController();
  const c = await fetch(`${B}/convert/${m.id}?t=${token}&start=60&audio=0`, { signal: ac.signal });
  const first = Buffer.from((await c.body.getReader().read()).value).toString();
  assert.match(first, /-ss 60 .*-map 0:a:0\? .*-c:v copy -c:a ac3/);
  const pid = Number(fs.readFileSync(path.join(dir, 'pid')));
  ac.abort();
  await new Promise(f => setTimeout(f, 400));
  assert.throws(() => process.kill(pid, 0), 'ffmpeg doit s’arrêter avec la lecture');

  await post('/api/progress/' + m.id, { pos: 100 }, { 'x-salon': token });
  assert.strictEqual((await lib()).movies[0].pos, 100);
  await post('/api/progress/' + m.id, { pos: 5300 }, { 'x-salon': token });
  l = await lib();
  assert.deepStrictEqual([l.movies[0].pos, l.movies[0].seen], [0, true]);
});
