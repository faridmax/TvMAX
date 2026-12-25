'use strict';
// Partagé entre l'app TV et le serveur : syntaxe limitée à Chromium 56.
((root, make) => { if (typeof module !== 'undefined' && module.exports) module.exports = make(); else root.S.probe = make(); })(typeof window !== 'undefined' ? window : this, () => {
// Lit les en-têtes MKV/WebM, MP4/MOV et AVI sans dépendance externe.

// Sous-ensemble de Buffer qui existe aussi sur la TV.
class Bytes extends Uint8Array {
  get view() { return new DataView(this.buffer, this.byteOffset, this.byteLength); }
  readUInt16BE(o) { return this.view.getUint16(o); }
  readUInt32BE(o) { return this.view.getUint32(o); }
  readUInt64BE(o) { return this.view.getUint32(o) * 4294967296 + this.view.getUint32(o + 4); }
  readDoubleBE(o) { return this.view.getFloat64(o); }
  readFloatBE(o) { return this.view.getFloat32(o); }
  readUInt16LE(o) { return this.view.getUint16(o, true); }
  readUInt32LE(o) { return this.view.getUint32(o, true); }
  readInt32LE(o) { return this.view.getInt32(o, true); }
  latin1(a, b) { let t = ''; for (let i = a; i < Math.min(b, this.length); i++) t += String.fromCharCode(this[i]); return t; }
}

const CODECS = {
  'V_MPEG4/ISO/AVC': 'H.264', 'V_MPEGH/ISO/HEVC': 'HEVC', V_AV1: 'AV1', V_VP9: 'VP9', V_VP8: 'VP8', V_MPEG2: 'MPEG-2',
  'V_MPEG4/ISO/ASP': 'MPEG-4', 'V_MPEG4/ISO/SP': 'MPEG-4',
  'V_MS/VFW/FOURCC': 'VFW', A_AC3: 'AC3', A_EAC3: 'E-AC3', A_DTS: 'DTS', A_TRUEHD: 'TrueHD', A_FLAC: 'FLAC', A_OPUS: 'Opus', A_VORBIS: 'Vorbis',
  A_AAC: 'AAC', 'A_MPEG/L3': 'MP3', 'A_MPEG/L2': 'MP2', 'A_PCM/INT/LIT': 'PCM',
  'S_TEXT/UTF8': 'SRT', 'S_TEXT/ASS': 'ASS', 'S_TEXT/SSA': 'SSA', 'S_HDMV/PGS': 'PGS', S_VOBSUB: 'VobSub', 'S_TEXT/WEBVTT': 'VTT',
  avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC', hev1: 'HEVC', dvh1: 'HEVC', dvhe: 'HEVC', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4',
  mp4a: 'AAC', 'ac-3': 'AC3', 'ec-3': 'E-AC3', dtsc: 'DTS', dtsh: 'DTS', dtsl: 'DTS', dtse: 'DTS', mlpa: 'TrueHD', fLaC: 'FLAC', Opus: 'Opus', alac: 'ALAC',
  tx3g: 'Texte', wvtt: 'VTT', stpp: 'TTML', c608: 'CC',
  XVID: 'MPEG-4', DIVX: 'MPEG-4', DX50: 'MPEG-4', FMP4: 'MPEG-4', H264: 'H.264', MJPG: 'MJPEG'
};
function codecName(id) {
  if (!id) return '?';
  id = id.replace(/\0+$/, '').trim();
  return CODECS[id] || (id.startsWith('A_AAC') ? 'AAC' : id.startsWith('A_DTS') ? 'DTS' : id.replace(/^[VAS]_/, ''));
}

/* ---------- Matroska ---------- */
function vint(b, o, keepMarker) {
  const first = b[o];
  if (!first) return null;
  const len = Math.clz32(first) - 23;
  if (o + len > b.length) return null;
  let v = keepMarker ? first : first & (0xff >> len);
  let ones = (first & (0xff >> len)) === (0xff >> len);
  for (let i = 1; i < len; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 0xff) ones = false; }
  return { v, len, unknown: !keepMarker && ones };
}
function header(b, o) {
  const id = vint(b, o, true);
  if (!id) return null;
  const sz = vint(b, o + id.len, false);
  return sz && { id: id.v, size: sz.v, unknown: sz.unknown, head: id.len + sz.len };
}
function* kids(b) {
  let o = 0;
  while (o < b.length) {
    const h = header(b, o);
    if (!h || h.unknown) return;
    yield { id: h.id, d: b.subarray(o + h.head, o + h.head + h.size) };
    o += h.head + h.size;
  }
}
const uint = d => { let v = 0; for (const x of d) v = v * 256 + x; return v; };
const float = d => d.length === 8 ? d.readDoubleBE(0) : d.length === 4 ? d.readFloatBE(0) : 0;
const text = d => new TextDecoder('utf-8').decode(d).replace(/\0+$/, '');

function mkvTrack(d) {
  const t = { type: 0, codec: '', lang: 'eng', name: '', def: true };
  for (const e of kids(d)) {
    if (e.id === 0x83) t.type = uint(e.d);
    else if (e.id === 0x86) t.codec = text(e.d);
    else if (e.id === 0x22b59c) t.lang = text(e.d);
    else if (e.id === 0x22b59d) t.bcp = text(e.d);
    else if (e.id === 0x536e) t.name = text(e.d);
    else if (e.id === 0x88) t.def = !!uint(e.d);
    else if (e.id === 0x55aa) t.forced = !!uint(e.d);
    else if (e.id === 0x41e4) { for (const m of kids(e.d)) if (m.id === 0x41e7 && [0x64766343, 0x64767643].includes(uint(m.d))) t.dv = true; }
    else if (e.id === 0xe0) for (const v of kids(e.d)) {
      if (v.id === 0xb0) t.w = uint(v.d);
      else if (v.id === 0xba) t.h = uint(v.d);
      else if (v.id === 0x55b0) for (const c of kids(v.d)) if (c.id === 0x55ba) t.transfer = uint(c.d);
    }
    else if (e.id === 0xe1) for (const a of kids(e.d)) if (a.id === 0x9f) t.ch = uint(a.d);
  }
  return t;
}

async function probeMkv(r) {
  const out = { container: 'Matroska', duration: 0, tracks: [], cover: null };
  let h = header(await r.at(0, 64), 0);
  if (!h || h.id !== 0x1a45dfa3) throw new Error('EBML invalide');
  let pos = h.head + h.size;
  h = header(await r.at(pos, 16), 0);
  if (!h || h.id !== 0x18538067) throw new Error('Segment absent');
  const base = pos + h.head;
  const end = h.unknown ? r.size : Math.min(r.size, base + h.size);
  const seek = {}, seen = new Set();

  const visit = async (p, e) => {
    if (seen.has(e.id) || e.size > 32e6 && e.id !== 0x1941a469) return;
    const body = p + e.head;
    if (e.id === 0x114d9b74) {
      for (const s of kids(await r.at(body, e.size))) {
        let id = 0, off = 0;
        for (const x of kids(s.d)) { if (x.id === 0x53ab) id = uint(x.d); else if (x.id === 0x53ac) off = uint(x.d); }
        if (id) seek[id] = base + off;
      }
    } else if (e.id === 0x1549a966) {
      let scale = 1e6, dur = 0;
      for (const x of kids(await r.at(body, e.size))) {
        if (x.id === 0x2ad7b1) scale = uint(x.d); else if (x.id === 0x4489) dur = float(x.d); else if (x.id === 0x7ba9) out.title = text(x.d);
      }
      out.duration = dur * scale / 1e9;
    } else if (e.id === 0x1654ae6b) {
      for (const x of kids(await r.at(body, e.size))) if (x.id === 0xae) out.tracks.push(mkvTrack(x.d));
    } else if (e.id === 0x1941a469) {
      let q = body;
      while (q < body + e.size) {
        const f = header(await r.at(q, 16), 0);
        if (!f || f.unknown) break;
        if (f.id === 0x61a7) {
          let name = '', mime = '', data = null, z = q + f.head;
          while (z < q + f.head + f.size) {
            const x = header(await r.at(z, 16), 0);
            if (!x || x.unknown) break;
            if (x.id === 0x466e) name = text(await r.at(z + x.head, Math.min(x.size, 1000)));
            else if (x.id === 0x4660) mime = text(await r.at(z + x.head, Math.min(x.size, 200)));
            else if (x.id === 0x465c) data = { offset: z + x.head, size: x.size };
            z += x.head + x.size;
          }
          if (data && data.size < 2e7 && /^image\/(jpeg|png)$/.test(mime) && (!out.cover || /^cover\./i.test(name))) out.cover = Object.assign(data, { mime });
        }
        q += f.head + f.size;
      }
    } else return;
    if (e.id !== 0x114d9b74) seen.add(e.id);
  };

  pos = base;
  for (let i = 0; pos < end && i < 200; i++) {
    const e = header(await r.at(pos, 16), 0);
    if (!e || e.id === 0x1f43b675 || e.unknown) break; // premier Cluster : la suite est du média
    await visit(pos, e);
    pos += e.head + e.size;
  }
  for (const id of [0x1549a966, 0x1654ae6b, 0x1941a469]) {
    if (seen.has(id) || !seek[id] || seek[id] >= r.size) continue;
    const e = header(await r.at(seek[id], 16), 0);
    if (e && e.id === id && !e.unknown) await visit(seek[id], e);
  }
  return out;
}

/* ---------- MP4 / MOV ---------- */
function* boxes(b, o = 0) {
  while (o + 8 <= b.length) {
    let size = b.readUInt32BE(o), head = 8;
    const type = b.latin1(o + 4, o + 8);
    if (size === 1 && o + 16 <= b.length) { size = b.readUInt64BE(o + 8); head = 16; }
    if (size === 0) size = b.length - o;
    if (size < head) return;
    yield { type, d: b.subarray(o + head, o + size) };
    o += size;
  }
}
const child = (b, type) => { for (const x of boxes(b)) if (x.type === type) return x.d; return null; };

function mp4Track(d) {
  const mdia = child(d, 'mdia'); if (!mdia) return null;
  const hdlr = child(mdia, 'hdlr'), mdhd = child(mdia, 'mdhd');
  const kind = hdlr ? hdlr.latin1(8, 12) : '';
  const type = { vide: 1, soun: 2, sbtl: 17, subt: 17, text: 17, clcp: 17 }[kind];
  if (!type) return null;
  const t = { type, lang: 'und', name: '', def: true };
  if (mdhd) {
    const c = mdhd.readUInt16BE(mdhd[0] === 1 ? 32 : 20);
    if (c >= 0x400 && c !== 0x7fff) t.lang = String.fromCharCode((c >> 10 & 31) + 96, (c >> 5 & 31) + 96, (c & 31) + 96);
  }
  const tkhd = child(d, 'tkhd');
  if (tkhd) t.def = !!(tkhd[3] & 1);
  const minf = child(mdia, 'minf'), stbl = minf && child(minf, 'stbl'), stsd = stbl && child(stbl, 'stsd');
  if (stsd && stsd.length > 16) for (const e of boxes(stsd, 8)) {
    t.codec = e.type;
    if (type === 1 && e.d.length >= 78) {
      t.w = e.d.readUInt16BE(24); t.h = e.d.readUInt16BE(26);
      for (const x of boxes(e.d, 78)) {
        if (x.type === 'colr' && /^ncl[xc]/.test(x.d.latin1(0, 4))) t.transfer = x.d.readUInt16BE(6);
        if (x.type === 'dvcC' || x.type === 'dvvC') t.dv = true;
      }
    } else if (type === 2 && e.d.length >= 20) t.ch = e.d.readUInt16BE(16);
    break;
  }
  return t;
}

async function probeMp4(r) {
  const out = { container: 'MP4', duration: 0, tracks: [] };
  let pos = 0;
  for (let i = 0; pos + 8 <= r.size && i < 5000; i++) {
    const b = await r.at(pos, 16);
    let size = b.readUInt32BE(0), head = 8;
    const type = b.latin1(4, 8);
    if (size === 1) { size = b.readUInt64BE(8); head = 16; }
    if (size === 0) size = r.size - pos;
    if (size < head) break;
    if (type === 'moov') {
      const m = await r.at(pos + head, Math.min(size - head, 128e6));
      const mv = child(m, 'mvhd');
      if (mv) out.duration = mv[0] === 1 ? mv.readUInt64BE(24) / mv.readUInt32BE(20) : mv.readUInt32BE(16) / mv.readUInt32BE(12);
      for (const x of boxes(m)) if (x.type === 'trak') { const t = mp4Track(x.d); if (t) out.tracks.push(t); }
      return out;
    }
    pos += size;
  }
  throw new Error('moov absent');
}

/* ---------- AVI ---------- */
const WAVE = { 1: 'PCM', 0x50: 'MP2', 0x55: 'MP3', 0xff: 'AAC', 0x2000: 'AC3', 0x2001: 'DTS' };
async function probeAvi(r) {
  const b = await r.at(0, 65536);
  if (b.latin1(0, 4) !== 'RIFF') throw new Error('RIFF absent');
  const out = { container: 'AVI', duration: 0, tracks: [] };
  let cur = null;
  const walk = (o, end) => {
    while (o + 8 <= end) {
      const id = b.latin1(o, o + 4), size = b.readUInt32LE(o + 4), d = o + 8;
      if (id === 'LIST') { if (b.latin1(d, d + 4) === 'movi') return; walk(d + 4, Math.min(end, d + size)); }
      else if (d + Math.min(size, 40) > end) return;
      else if (id === 'avih') out.duration = b.readUInt32LE(d) * b.readUInt32LE(d + 16) / 1e6;
      else if (id === 'strh') cur = b.latin1(d, d + 4);
      else if (id === 'strf' && cur === 'vids') out.tracks.push({ type: 1, w: b.readInt32LE(d + 4), h: Math.abs(b.readInt32LE(d + 8)), codec: b.latin1(d + 16, d + 20).toUpperCase() });
      else if (id === 'strf' && cur === 'auds') out.tracks.push({ type: 2, codec: WAVE[b.readUInt16LE(d)] || '?', ch: b.readUInt16LE(d + 2), lang: 'und' });
      o = d + size + (size & 1);
    }
  };
  walk(12, b.length);
  return out;
}

const PROBES = { '.mkv': probeMkv, '.webm': probeMkv, '.mka': probeMkv, '.mp4': probeMp4, '.m4v': probeMp4, '.mov': probeMp4, '.avi': probeAvi, '.divx': probeAvi };

// reader : { size, at(position, longueur) -> Promise<Bytes> }
async function probe(reader, ext) {
  const info = { container: ext.slice(1).toUpperCase(), size: reader.size, duration: 0, video: null, audio: [], subs: [] };
  if (!PROBES[ext]) return info;
  let raw;
  try { raw = await PROBES[ext](reader); }
  catch (e) { if (e.network) throw e; return Object.assign(info, { error: e.message }); }
    info.container = ext === '.webm' ? 'WebM' : ext === '.mov' ? 'MOV' : raw.container;
    info.duration = Number.isFinite(raw.duration) ? Math.round(raw.duration) : 0;
    if (raw.cover) info.cover = raw.cover;
    for (const t of raw.tracks) {
      const lang = t.bcp || t.lang || 'und';
      if (t.type === 1 && !info.video) info.video = { codec: codecName(t.codec), w: t.w || 0, h: t.h || 0, hdr: t.dv ? 'Dolby Vision' : t.transfer === 16 ? 'HDR10' : t.transfer === 18 ? 'HLG' : null };
      else if (t.type === 2) info.audio.push({ codec: codecName(t.codec), ch: t.ch || 0, lang, name: t.name || '', def: !!t.def });
      else if (t.type === 17) info.subs.push({ codec: codecName(t.codec), lang, name: t.name || '', forced: !!t.forced });
    }
  return info;
}
return { probe, Bytes };
});
