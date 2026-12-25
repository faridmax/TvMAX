'use strict';
// Partagé entre l'app TV et le serveur : syntaxe limitée à Chromium 56.
((root, make) => { if (typeof module !== 'undefined' && module.exports) module.exports = make(); else root.S.names = make(); })(typeof window !== 'undefined' ? window : this, () => {
// Déduit titre, année, saison et épisode à partir du chemin d'un fichier.
const baseName = p => p.slice(p.lastIndexOf('/') + 1);
const dirName = p => p.slice(0, Math.max(0, p.lastIndexOf('/')));
const extName = p => { const b = baseName(p), i = b.lastIndexOf('.'); return i > 0 ? b.slice(i) : ''; };

const JUNK = /\b(2160p|1080[pi]|720p|576p|480p|4k|uhd|hdr10?\+?|dv|dolby|bluray|blu-ray|bdrip|brrip|b[dr]remux|remux|web-?dl|web-?rip|web|hdtv|hdrip|dvdrip|dvd|dvdscr|x26[45]|h\.?26[45]|hevc|avc|xvid|divx|av1|10bits?|8bits?|aac\d?|e?ac-?3|ddp?\d?|dts(-?hd)?|truehd|atmos|flac|multi|vff|vfi|vfq|vf2?|vostfr|vost|truefrench|french|subfrench|proper|repack|extended|unrated|integrale|imax|nf|amzn|dsnp)\b/i;
const SEASON_DIR = /^(season|saison|series|s)[ ._-]*(\d{1,2})$/i;
const EPISODE = [
  /\bs(\d{1,2})[ ._-]*e(\d{1,3})(?:[ ._-]*e?\d{1,3}\b(?!p))?/i,
  /\b(\d{1,2})x(\d{2,3})\b/i,
  /\b(?:saison|season)[ ._-]*(\d{1,2})[ ._-]*(?:episode|épisode|ep)[ ._-]*(\d{1,3})\b/i
];

function clean(s) {
  return s.replace(/\s-\d{5,}\b.*$/, '').replace(/[._]+/g, ' ').replace(/[[({]\s*[\])}]/g, ' ').replace(/\s+/g, ' ')
    .replace(/^[\s\-–:([]+|[\s\-–:([]+$/g, '').trim();
}

function cutJunk(s) {
  const m = JUNK.exec(s);
  return m ? s.slice(0, m.index) : s;
}

// Retire l'année sauf si elle constitue le titre (« 1917 », « 2012 »).
function splitYear(s) {
  let year = null, at = -1, m;
  const re = /(?:^|[\s([.])((?:19|20)\d{2})(?=$|[\s)\].])/g;
  while ((m = re.exec(s))) {
    const pos = m.index + m[0].indexOf(m[1]);
    if (clean(s.slice(0, pos))) { year = Number(m[1]); at = pos; }
    re.lastIndex = m.index + m[0].length;
  }
  return year ? { title: clean(s.slice(0, at)), year } : { title: clean(s), year: null };
}

function parseTitle(raw) {
  const s = raw.replace(/_/g, ' ').replace(/\./g, ' ');
  const y = splitYear(s);
  const cut = clean(cutJunk(y.title));
  return { title: cut || y.title || clean(raw), year: y.year };
}

function parsePath(file) {
  file = file.replace(/\\/g, '/');
  const base = baseName(file).slice(0, baseName(file).length - extName(file).length).replace(/^\[[^\]]*\]\s*/, '');
  const dir = dirName(file);
  const parent = baseName(dir);
  const seasonDir = SEASON_DIR.exec(parent);
  const spaced = base.replace(/[._]/g, ' ');

  let hit = null;
  for (const re of EPISODE) {
    const m = re.exec(spaced);
    if (m) { hit = { index: m.index, end: m.index + m[0].length, season: +m[1], episode: +m[2] }; break; }
  }
  if (!hit && seasonDir) {
    const m = /^(?:e|ep|episode|épisode)?[ -]*(\d{1,3})\b/i.exec(spaced);
    if (m) hit = { index: 0, end: m[0].length, season: +seasonDir[2], episode: +m[1] };
  }
  // « Série.Saison.1.MULTI.1080p/01 - Titre.mkv » : la saison et le titre sont dans le dossier.
  if (!hit) {
    const d = /^(.*?\S)[ ._-]+(?:saison|season|s)[ ._-]?(\d{1,2})\b/i.exec(parent.replace(/^\[[^\]]*\]\s*/, '')), m = /^(\d{1,3})\s*[-–. ]\s*(?=\S)/.exec(spaced);
    if (d && m) { const show = parseTitle(d[1]); return { type: 'episode', title: show.title, year: show.year, season: +d[2], episode: +m[1], episodeTitle: clean(cutJunk(spaced.slice(m[0].length))) || null }; }
  }
  if (!hit) return Object.assign({ type: 'movie' }, parseTitle(base));

  let show = parseTitle(spaced.slice(0, hit.index));
  if (!show.title) show = parseTitle(seasonDir ? baseName(dirName(dir)) : parent);
  return {
    type: 'episode', title: show.title, year: show.year,
    season: hit.season, episode: hit.episode,
    episodeTitle: clean(cutJunk(spaced.slice(hit.end))) || null
  };
}

const showKey = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() || t;
return { parsePath, parseTitle, showKey, SEASON_DIR };
});
