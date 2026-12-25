'use strict';
// Fabrique de petits fichiers MKV et AVI (en-têtes seuls) pour les tests.
const num = (v, n) => { const b = Buffer.alloc(n); b.writeUIntBE(v, 0, n); return b; };
const idBuf = id => num(id, id > 0xffffff ? 4 : id > 0xffff ? 3 : id > 0xff ? 2 : 1);
const el = (id, ...parts) => {
  const d = Buffer.concat(parts.map(p => typeof p === 'number' ? num(p, 4) : typeof p === 'string' ? Buffer.from(p) : p));
  const size = Buffer.alloc(8); size.writeUIntBE(d.length, 2, 6); size[0] = 1;
  return Buffer.concat([idBuf(id), size, d]);
};
const dbl = v => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; };
const mkv = (...seg) => Buffer.concat([el(0x1a45dfa3, el(0x4282, 'matroska')), el(0x18538067, ...seg)]);
function sampleMkv() {
  const info = el(0x1549a966, el(0x2ad7b1, 1000000), el(0x4489, dbl(5400000)));
  const tracks = el(0x1654ae6b,
    el(0xae, el(0x83, 1), el(0x86, 'V_MPEGH/ISO/HEVC'), el(0xe0, el(0xb0, 3840), el(0xba, 2160), el(0x55b0, el(0x55ba, 16)))),
    el(0xae, el(0x83, 2), el(0x86, 'A_DTS'), el(0x22b59c, 'fre'), el(0x536e, 'VF'), el(0xe1, el(0x9f, 6))),
    el(0xae, el(0x83, 2), el(0x86, 'A_AC3'), el(0xe1, el(0x9f, 2))),
    el(0xae, el(0x83, 17), el(0x86, 'S_TEXT/UTF8'), el(0x22b59c, 'fre'), el(0x55aa, 1)));
  const cluster = el(0x1f43b675, Buffer.alloc(200));
  const att = el(0x1941a469, el(0x61a7, el(0x466e, 'cover.jpg'), el(0x4660, 'image/jpeg'), el(0x465c, 'JPEGDATA')));
  const seek = off => el(0x114d9b74, el(0x4dbb, el(0x53ab, num(0x1941a469, 4)), el(0x53ac, off)));
  const off = seek(0).length + info.length + tracks.length + cluster.length;
  return mkv(seek(off), info, tracks, cluster, att); // jaquette placée après le média, trouvée par l'index
}
function sampleAvi() {
  const ck = (id, d) => { const h = Buffer.alloc(8); h.write(id, 'latin1'); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d]); };
  const list = (t, ...c) => ck('LIST', Buffer.concat([Buffer.from(t), ...c]));
  const avih = Buffer.alloc(56); avih.writeUInt32LE(40000, 0); avih.writeUInt32LE(1500, 16);
  const strh = t => { const b = Buffer.alloc(56); b.write(t); return b; };
  const vf = Buffer.alloc(40); vf.writeInt32LE(720, 4); vf.writeInt32LE(304, 8); vf.write('XVID', 16);
  const af = Buffer.alloc(18); af.writeUInt16LE(0x55, 0); af.writeUInt16LE(2, 2);
  const h = list('hdrl', ck('avih', avih), list('strl', ck('strh', strh('vids')), ck('strf', vf)), list('strl', ck('strh', strh('auds')), ck('strf', af)));
  return ck('RIFF', Buffer.concat([Buffer.from('AVI '), h, list('movi', Buffer.alloc(64))]));
}
module.exports = { mkv, el, dbl, sampleMkv, sampleAvi };
