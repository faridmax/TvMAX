'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.SALON_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'salon-'));
const { parsePath } = require('../lib/names');
const { parse, decode } = require('../lib/subs');
const { probe } = require('../lib/probe');
const { convertArgs } = require('../lib/ffmpeg');
const { mkv, sampleMkv, sampleAvi } = require('./fixtures');

test('noms de films', () => {
  const t = (f, title, year) => { const r = parsePath('/v/' + f); assert.deepStrictEqual([r.type, r.title, r.year], ['movie', title, year]); };
  t('Dunkirk.2017.MULTi.1080p.BluRay.x264-GRP.mkv', 'Dunkirk', 2017);
  t('Moon (2009).mp4', 'Moon', 2009);
  t('1917.2019.2160p.UHD.mkv', '1917', 2019);
  t('2001 A Space Odyssey (1968).mkv', '2001 A Space Odyssey', 1968);
  t('Vacances ete.mov', 'Vacances ete', null);
  t('[ Site.com ] Mad Max Fury Road -21228.vf.Dvdrip.xvid.avi', 'Mad Max Fury Road', null);
  t('Films de Noël/12 hommes en colere.mkv', '12 hommes en colere', null);
  t('2012.mkv', '2012', null);
  t('[GRP] Le Fabuleux Destin [1080p].mkv', 'Le Fabuleux Destin', null);
});
test('noms de séries', () => {
  const t = (f, title, s, e, et) => { const r = parsePath('/v/' + f); assert.deepStrictEqual([r.type, r.title, r.season, r.episode, r.episodeTitle], ['episode', title, s, e, et]); };
  t('Planet.Earth.III.S01E02.Ocean.1080p.mkv', 'Planet Earth III', 1, 2, 'Ocean');
  t('Colony/Saison 2/03 - Le mur.mkv', 'Colony', 2, 3, 'Le mur');
  t('GOT (S01 à S08)/Game.Of.Thrones.Saison.8.MULTI.1080p/01 - Winterfell.mkv', 'Game Of Thrones', 8, 1, 'Winterfell');
  t('Justified/S01E04.mkv', 'Justified', 1, 4, null);
  t('Justified - 1x05 - Titre.avi', 'Justified', 1, 5, 'Titre');
});
test('sous-titres SRT, ASS et encodage', () => {
  assert.deepStrictEqual(parse('1\r\n00:00:01,500 --> 00:00:02,000\r\n<i>Salut</i>\r\nvous\r\n\r\n2\n00:01:00,000 --> 00:01:01,000\nFin', '.srt'),
    [{ s: 1500, e: 2000, t: 'Salut\nvous' }, { s: 60000, e: 61000, t: 'Fin' }]);
  assert.deepStrictEqual(parse('[Events]\nFormat: Layer, Start, End, Text\nDialogue: 0,0:00:01.00,0:00:02.50,{\\an8}Oui, non\\Nbien', '.ass'), [{ s: 1000, e: 2500, t: 'Oui, non\nbien' }]);
  assert.strictEqual(decode(Buffer.from([0xe9, 0x74, 0xe9])), 'été');
});
const tmp = (n, b) => { const f = path.join(process.env.SALON_DATA, n); fs.writeFileSync(f, b); return f; };
test('MKV : pistes, durée, HDR, jaquette', async () => {
  const f = tmp('a.mkv', sampleMkv());
  const i = await probe(f);
  assert.strictEqual(i.duration, 5400);
  assert.deepStrictEqual(i.video, { codec: 'HEVC', w: 3840, h: 2160, hdr: 'HDR10' });
  assert.deepStrictEqual(i.audio.map(a => [a.codec, a.ch, a.lang, a.name]), [['DTS', 6, 'fre', 'VF'], ['AC3', 2, 'eng', '']]);
  assert.deepStrictEqual(i.subs.map(s => [s.codec, s.lang, s.forced]), [['SRT', 'fre', true]]);
  assert.strictEqual(fs.readFileSync(f).toString('latin1', i.cover.offset, i.cover.offset + i.cover.size), 'JPEGDATA');
});
test('AVI', async () => {
  const i = await probe(tmp('a.avi', sampleAvi()));
  assert.deepStrictEqual([i.duration, i.video.codec, i.video.w, i.video.h, i.audio[0].codec], [60, 'MPEG-4', 720, 304, 'MP3']);
});
test('fichiers abîmés : jamais d’exception', async () => {
  const good = sampleMkv();
  for (let n = 0; n < good.length; n += 7) await probe(tmp('t.mkv', good.subarray(0, n)));
  for (const ext of ['mkv', 'mp4', 'avi']) for (let k = 0; k < 40; k++) await probe(tmp('r.' + ext, require('crypto').randomBytes(300)));
  assert.ok((await probe(tmp('x.mp4', Buffer.alloc(0)))).error);
});
test('conversion : vidéo copiée quand la TV sait la lire', () => {
  const a = convertArgs('/f.mkv', { video: { codec: 'HEVC' }, audio: [{ ch: 2 }, { ch: 8 }] }, 90, 1).join(' ');
  assert.match(a, /-ss 90 -i \/f\.mkv -map 0:v:0 -map 0:a:1\? .*-c:v copy -c:a ac3 -b:a 640k -ac 6/);
  assert.match(convertArgs('/f.avi', { video: { codec: 'WVC1' }, audio: [] }, 0, 0).join(' '), /libx264/);
});
