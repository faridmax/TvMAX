'use strict';
// Chargé avant tv/js : fournit à JavaScriptCore ce qu'un navigateur offre d'habitude.
// Les fonctions natives (__…) sont définies dans Sources/Moteur.swift.
var window = this;
var location = { protocol: 'app:', host: '' };
var document = { documentElement: { classList: { add() {} } }, getElementById: () => null };
var localStorage = { getItem: k => __lire(k), setItem: (k, v) => __ecrire(k, String(v)) };
var console = { log: (...a) => __journal(a.join(' ')), warn: (...a) => __journal(a.join(' ')), error: (...a) => __journal(a.join(' ')) };

(() => {
  let n = 0;
  const jobs = {};
  window.setTimeout = (f, ms) => { const id = ++n; jobs[id] = f; __minuteur(id, ms || 0); return id; };
  window.clearTimeout = id => { delete jobs[id]; };
  window.__sonner = id => { const f = jobs[id]; delete jobs[id]; if (f) f(); };

  const reqs = {};
  window.XMLHttpRequest = class {
    constructor() { this.h = {}; this.status = 0; this.timeout = 0; this.responseType = ''; this.responseText = ''; this.response = null; }
    open(m, u) { this.m = m; this.u = u; }
    setRequestHeader(k, v) { this.h[k] = v; }
    getResponseHeader(k) { const v = this.r[k.toLowerCase()]; return v == null ? null : v; }
    send(body) { const id = ++n; reqs[id] = this; __http(id, this.m, this.u, this.h, body == null ? null : String(body), this.timeout, this.responseType === 'arraybuffer'); }
  };
  // status 0 : pas de réponse
  window.__repondre = (id, status, headers, corps) => {
    const x = reqs[id]; delete reqs[id]; if (!x) return;
    x.status = status; x.r = headers || {};
    if (!status) return x.onerror && x.onerror();
    x.response = corps; if (typeof corps === 'string') x.responseText = corps;
    if (x.onload) x.onload();
  };

  // XML : l'analyse est native, seules les méthodes utilisées par sources.js sont reproduites.
  class Noeud {
    constructor(j) { this.nom = j.n; this.a = j.a || {}; this.txt = j.t || ''; this.fils = (j.c || []).map(c => new Noeud(c)); }
    get textContent() { return this.txt + this.fils.map(f => f.textContent).join(''); }
    getAttribute(k) { return k in this.a ? this.a[k] : null; }
    getElementsByTagName(t) { const l = []; this.fils.forEach(f => { if (f.nom === t) l.push(f); l.push(...f.getElementsByTagName(t)); }); return l; }
  }
  window.DOMParser = class { parseFromString(s) { return new Noeud(JSON.parse(__xml(s))); } };

  const CP1252 = '€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ';
  window.TextDecoder = class {
    constructor(type, o) { this.type = type; this.fatal = !!(o && o.fatal); }
    decode(b) {
      const l = b.length; let s = '', i = 0;
      if (this.type === 'windows-1252') { for (; i < l; i++) s += b[i] >= 0x80 && b[i] < 0xa0 ? CP1252[b[i] - 0x80] : String.fromCharCode(b[i]); return s; }
      if (this.type.indexOf('utf-16') === 0) { const be = this.type === 'utf-16be' ? 1 : 0; for (; i + 1 < l; i += 2) s += String.fromCharCode(be ? b[i] << 8 | b[i + 1] : b[i + 1] << 8 | b[i]); return s.replace(/^\ufeff/, ''); }
      while (i < l) {
        const c = b[i++];
        if (c < 0x80) { s += String.fromCharCode(c); continue; }
        const k = c >= 0xc2 && c < 0xe0 ? 1 : c >= 0xe0 && c < 0xf0 ? 2 : c >= 0xf0 && c < 0xf5 ? 3 : 0;
        let v = c & (0x3f >> k), j = 0;
        while (k && j < k && i + j < l && (b[i + j] & 0xc0) === 0x80) v = v << 6 | b[i + j++] & 0x3f;
        if (!k || j < k || (k === 2 && (v < 0x800 || (v >= 0xd800 && v < 0xe000))) || (k === 3 && (v < 0x10000 || v > 0x10ffff))) { if (this.fatal) throw new TypeError('UTF-8 invalide'); s += '\ufffd'; continue; }
        i += k; s += String.fromCodePoint(v);
      }
      return s.replace(/^\ufeff/, '');
    }
  };
})();
