'use strict';
// Focus à la télécommande : le voisin le plus proche dans la direction voulue.
(() => {
  const N = S.nav = { cur: null, onmove: null };
  N.scope = () => !S.$('sheet').hidden ? S.$('sheet') : !S.$('player').hidden ? S.$('player') : S.$('ui');
  const list = root => Array.prototype.filter.call(root.querySelectorAll('.f'), e => e.offsetParent !== null);

  function reveal(e) {
    for (let p = e.parentElement; p && p.id !== 'stage'; p = p.parentElement) {
      const row = p.classList.contains('row'), col = p.classList.contains('scroll') || p.classList.contains('box');
      if (!row && !col) continue;
      let x = 0, y = 0;
      for (let n = e; n && n !== p; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; if (n.offsetParent && !p.contains(n.offsetParent)) { x -= p.offsetLeft; y -= p.offsetTop; break; } }
      if (row) {
        if (x < p.scrollLeft + 40) p.scrollLeft = x - 40;
        else if (x + e.offsetWidth > p.scrollLeft + p.clientWidth - 40) p.scrollLeft = x + e.offsetWidth - p.clientWidth + 40;
      } else if (y - 90 < p.scrollTop) p.scrollTop = y - 90 < 160 ? 0 : y - 90;
      else if (y + e.offsetHeight + 40 > p.scrollTop + p.clientHeight) p.scrollTop = y + e.offsetHeight + 40 - p.clientHeight;
    }
  }
  N.focus = (e, quiet) => {
    if (!e) return;
    if (N.cur) N.cur.classList.remove('focus');
    N.cur = e;
    e.classList.add('focus');
    if (!quiet) reveal(e);
    if (N.onmove) N.onmove(e);
  };
  N.first = sel => { const root = N.scope(); N.focus((sel && root.querySelector(sel)) || root.querySelector('.f.main') || root.querySelector('#win .f') || list(root)[0]); };
  N.alive = () => N.cur && N.cur.isConnected !== false && document.contains(N.cur) && N.scope().contains(N.cur) && N.cur.offsetParent !== null;

  // Le menu et le contenu sont deux zones séparées : haut et bas restent dans la zone,
  // gauche entre dans le menu depuis le bord, droite revient là où l'on était.
  let last = null;
  N.move = dir => {
    if (!N.alive()) return N.first();
    const menu = N.cur.closest('#nav');
    if (menu && dir === 'right') return N.focus(last && document.contains(last) && last.offsetParent !== null ? last : S.$('win').querySelector('.f.main, .card, .line, .keys .f, .f'));
    if (menu && dir === 'left') return;
    const a = N.cur.getBoundingClientRect(), h = dir === 'left' || dir === 'right';
    const ax = (a.left + a.right) / 2, ay = (a.top + a.bottom) / 2;
    const row = N.cur.closest('.row');
    let best = null, score = Infinity;
    list(N.scope()).forEach(e => {
      if (e === N.cur || e.closest('#nav') !== menu) return;
      const er = e.closest('.row');
      if (h && row && er && er !== row) return;
      const b = e.getBoundingClientRect(), dx = (b.left + b.right) / 2 - ax, dy = (b.top + b.bottom) / 2 - ay;
      const main = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
      if (main < 4) return;
      const gap = h ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
      const same = h ? Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4 : false;
      if (h && !same) return;
      const s = main + gap * (h ? 3 : 0.6) + Math.abs(h ? dy : dx) * 0.15;
      if (s < score) { score = s; best = e; }
    });
    if (best) return N.focus(best);
    const nav = S.$('nav');
    if (dir === 'left' && !nav.hidden && N.scope() === S.$('ui')) { last = N.cur; N.focus(nav.querySelector('.on') || nav.querySelector('.f')); }
  };

  // Souris (utile aussi avec le pointeur de certaines télécommandes).
  document.addEventListener('mouseover', e => { const f = e.target.closest && e.target.closest('.f'); if (f && N.scope().contains(f)) N.focus(f, true); });
  document.addEventListener('click', e => { const f = e.target.closest && e.target.closest('.f'); if (f && N.scope().contains(f)) { N.focus(f, true); S.ok(f); } });
})();
