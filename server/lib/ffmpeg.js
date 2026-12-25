'use strict';
// ffmpeg est facultatif : vignettes et conversion à la volée des pistes refusées par la TV.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { DATA } = require('./store');

function find() {
  const names = [process.env.SALON_FFMPEG, path.join(__dirname, '..', 'bin', 'ffmpeg'), ...(process.env.PATH || '').split(path.delimiter).filter(Boolean).map(d => path.join(d, 'ffmpeg')), '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'];
  for (const n of names) if (n) try { fs.accessSync(n, fs.constants.X_OK); return n; } catch {}
  return null;
}
const bin = find();

const COPY_VIDEO = new Set(['H.264', 'HEVC', 'MPEG-2']);
function convertArgs(file, info, start, audio) {
  const copy = info.video && COPY_VIDEO.has(info.video.codec);
  const ch = info.audio[audio]?.ch || 2;
  return ['-hide_banner', '-loglevel', 'error', '-nostdin', ...(start > 0 ? ['-ss', String(start)] : []), '-i', file,
    '-map', '0:v:0', '-map', `0:a:${audio}?`, '-sn', '-dn',
    ...(copy ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p']),
    '-c:a', 'ac3', '-b:a', ch > 2 ? '640k' : '256k', '-ac', ch > 2 ? '6' : '2',
    '-f', 'mpegts', 'pipe:1'];
}

function convert(file, info, start, audio, res) {
  const p = spawn(bin, convertArgs(file, info, start, audio), { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  p.stderr.on('data', d => { err = (err + d).slice(-2000); });
  p.on('error', e => { console.warn('ffmpeg :', e.message); res.destroy(); });
  p.on('close', code => { if (code && !res.destroyed) console.warn('ffmpeg :', err.trim()); });
  res.on('close', () => p.kill('SIGKILL'));
  res.writeHead(200, { 'content-type': 'video/mp2t', 'cache-control': 'no-store' });
  p.stdout.pipe(res);
}

const run = (cmd, args) => new Promise(ok => execFile(cmd, args, { timeout: 25000, killSignal: 'SIGKILL' }, e => ok(!e)));
let queue = Promise.resolve();
const pending = new Map();

async function make(item, out) {
  if (bin) {
    const at = Math.max(1, Math.round((item.info.duration || 60) * 0.12));
    await run(bin, ['-loglevel', 'error', '-nostdin', '-ss', String(at), '-i', item.path, '-frames:v', '1', '-vf', 'scale=640:-2', '-q:v', '4', '-y', out]);
  } else if (process.platform === 'darwin' && /\.(mp4|m4v|mov)$/i.test(item.path)) {
    const dir = await fsp.mkdtemp(path.join(DATA, 'img', 'ql-'));
    try {
      await run('/usr/bin/qlmanage', ['-t', '-s', '640', '-o', dir, item.path]);
      const [f] = await fsp.readdir(dir);
      if (f) await fsp.rename(path.join(dir, f), out);
    } finally { await fsp.rm(dir, { recursive: true, force: true }); }
  }
  try { return (await fsp.stat(out)).size > 0; } catch { return false; }
}

// Une seule vignette à la fois, pour ne pas gêner la lecture en cours.
async function thumb(item) {
  const out = path.join(DATA, 'img', `thumb-${item.id}-${Math.round(item.mtime)}.jpg`);
  try { return (await fsp.stat(out)).size > 0 ? out : null; } catch {}
  if (!pending.has(out)) {
    const job = queue.then(() => make(item, out)).then(async ok => {
      if (ok) return out;
      await fsp.writeFile(out, ''); // échec mémorisé
      return null;
    }).catch(() => null).finally(() => pending.delete(out));
    queue = job;
    pending.set(out, job);
  }
  return pending.get(out);
}
module.exports = { bin, convert, convertArgs, thumb };
