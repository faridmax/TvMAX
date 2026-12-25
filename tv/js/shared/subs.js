'use strict';
// Partagé entre l'app TV et le serveur : syntaxe limitée à Chromium 56.
((root, make) => { if (typeof module !== 'undefined' && module.exports) module.exports = make(); else root.S.subs = make(); })(typeof window !== 'undefined' ? window : this, () => {
// Convertit SRT, VTT et ASS/SSA en liste de répliques {s, e, t} (millisecondes).

function decode(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
const ms = s => {
  const p = s.trim().replace(',', '.').split(':').map(Number);
  return Math.round(((p.length === 3 ? p[0] * 3600 : 0) + p[p.length - 2] * 60 + p[p.length - 1]) * 1000);
};
const strip = s => s.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

function parse(src, ext) {
  const s = src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const cues = [];
  if (ext === '.ass' || ext === '.ssa') {
    let fmt = null;
    for (const line of s.split('\n')) {
      if (/^Format:/i.test(line) && /\bText\b/i.test(line)) fmt = line.slice(7).split(',').map(x => x.trim().toLowerCase());
      else if (fmt && /^Dialogue:/i.test(line)) {
        const p = line.slice(9).split(',');
        const t = strip(p.slice(fmt.length - 1).join(',').replace(/\\[Nn]/g, '\n').replace(/\\h/g, ' '));
        if (t) cues.push({ s: ms(p[fmt.indexOf('start')]), e: ms(p[fmt.indexOf('end')]), t });
      }
    }
  } else {
    const lines = s.split('\n');
    const time = /^\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;
    for (let i = 0; i < lines.length; i++) {
      const m = time.exec(lines[i]);
      if (!m) continue;
      const body = [];
      while (++i < lines.length && lines[i].trim() && !time.test(lines[i])) body.push(lines[i]);
      if (i < lines.length && time.test(lines[i])) i--;
      const t = strip(body.join('\n'));
      if (t) cues.push({ s: ms(m[1]), e: ms(m[2]), t });
    }
  }
  return cues.filter(c => c.e > c.s).sort((a, b) => a.s - b.s);
}
return { parse, decode };
});
