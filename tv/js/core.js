'use strict';
// Outils communs : stockage, réseau, formatage, icônes.
var S = window.S = {};
S.android = !!window.TvMaxNative; // app Android TV : voir android/
S.tv = S.android || (typeof window.webapis !== 'undefined' && !!window.webapis.avplay);
if (S.android) document.documentElement.classList.add('android');
S.ip = () => { try { return S.android ? window.TvMaxNative.ip() : window.webapis.network.getIp(); } catch (e) { return ''; } };
S.gateway = () => { try { return S.android ? window.TvMaxNative.gateway() : window.webapis.network.getGateway(); } catch (e) { return ''; } };
S.$ = id => document.getElementById(id);
S.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
S.get = (k, d) => { try { const v = localStorage.getItem('salon.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
S.set = (k, v) => localStorage.setItem('salon.' + k, JSON.stringify(v));

const ICON = {
  play: '<path d="M7 4l13 8-13 8z"/>', pause: '<path d="M8 5v14M16 5v14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>',
  folder: '<path d="M3 6h6l2 3h10v10H3zM3 12h18"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19"/>',
  sort: '<path d="M3 6h13M3 11h9M3 16h6M18 10v9M15 16l3 3 3-3"/>', reload: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5"/>',
  back: '<path d="M11 5l-7 7 7 7M20 5l-7 7 7 7"/>', fwd: '<path d="M13 5l7 7-7 7M4 5l7 7-7 7"/>', next: '<path d="M5 4l11 8-11 8zM19 4v16"/>',
  audio: '<path d="M4 9v6h4l6 5V4L8 9zM18 8a6 6 0 0 1 0 8"/>', subs: '<path d="M3 5h18v14H3zM6 11h5M14 11h4M6 15h8M17 15h1"/>', ratio: '<path d="M3 5h18v14H3zM7 9h3M7 9v3M17 15h-3M17 15v-3"/>'
};
S.icon = n => '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[n] + '</svg>';

S.time = s => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; };
S.dur = s => { const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60 < 10 ? '0' : '') + m % 60 : m + ' min'; };
S.spoken = s => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60, n = (v, u) => v ? v + ' ' + u + (v > 1 ? 's' : '') : ''; return [n(h, 'heure'), n(m, 'minute'), h ? '' : n(x, 'seconde')].filter(Boolean).join(' ') || 'début'; };
S.size = b => b > 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' Go' : Math.max(1, Math.round(b / 1e6)) + ' Mo';
S.quality = v => !v || !v.w ? '' : v.w > 3000 || v.h > 1700 ? '4K' : v.w > 1700 || v.h > 1000 ? '1080p' : v.w > 1200 || v.h > 700 ? '720p' : 'SD';
S.channels = n => ({ 1: 'mono', 2: 'stéréo', 6: '5.1', 7: '6.1', 8: '7.1' }[n] || (n ? n + ' canaux' : ''));
const LANG = { fr: 'Français', fre: 'Français', fra: 'Français', en: 'Anglais', eng: 'Anglais', es: 'Espagnol', spa: 'Espagnol', de: 'Allemand', ger: 'Allemand', deu: 'Allemand', it: 'Italien', ita: 'Italien', pt: 'Portugais', por: 'Portugais', ja: 'Japonais', jpn: 'Japonais', ar: 'Arabe', ara: 'Arabe', ru: 'Russe', rus: 'Russe', zh: 'Chinois', chi: 'Chinois', ko: 'Coréen', kor: 'Coréen', nl: 'Néerlandais', dut: 'Néerlandais' };
S.lang = c => { const k = String(c || '').toLowerCase().split('-')[0]; return !k || k === 'und' ? 'Langue inconnue' : LANG[k] || k; };
S.isLang = (code, want) => S.lang(code) === S.lang(want);

let toastTimer;
// Durée d'affichage des commandes et des messages, en secondes (0 = jusqu'à une action). Réglable : tout le monde ne lit pas à la même vitesse.
S.hold = () => Number(S.get('osd', 5));
S.toast = msg => { const t = S.$('toast'); t.hidden = false; t.textContent = msg; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; t.textContent = ''; }, 1000 * Math.max(5, S.hold() || 20)); };
// Texte invisible, lu par le guide vocal de la TV.
S.speak = t => { const e = S.$('say'); e.textContent = ''; setTimeout(() => { e.textContent = t; }, 60); };

/* ---------- Serveur ---------- */
S.request = (host, route, data, timeout) => new Promise((ok, ko) => {
  const x = new XMLHttpRequest();
  x.open(data ? 'POST' : 'GET', 'http://' + host + route);
  x.timeout = timeout || 15000;
  if (data) x.setRequestHeader('content-type', 'application/json');
  const token = S.get('token', '');
  if (token && host === S.get('host', '')) x.setRequestHeader('x-salon', token);
  x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) { /* corps vide */ } if (x.status < 300) ok(j); else ko({ status: x.status, message: j.error || 'Erreur ' + x.status }); };
  x.onerror = x.ontimeout = () => ko({ status: 0, message: 'Serveur injoignable' });
  x.send(data ? JSON.stringify(data) : null);
});

// Cherche le serveur sur le réseau local de la TV (réseau en /24).
S.discover = onFound => {
  const ip = S.ip();
  const hosts = [];
  if (location.protocol === 'http:') hosts.push(location.host);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) { const net = ip.replace(/\d+$/, ''); for (let i = 1; i < 255; i++) if (net + i !== ip) hosts.push(net + i + ':8765'); }
  const worker = () => {
    const h = hosts.shift();
    if (!h) return Promise.resolve();
    return S.request(h, '/api/ping', null, 1500).then(r => { if (r.app === 'salon') onFound(h, r.name); }, () => {}).then(worker);
  };
  return Promise.all(Array.from({ length: 24 }, worker));
};
