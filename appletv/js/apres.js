'use strict';
// Chargé après tv/js : relie la source Freebox à l'interface native.
(() => {
  let passerelle = '', parId = {};
  S.gateway = () => passerelle;
  S.player = { open: false };
  S.toast = m => __dire('message', String(m));

  const piste = t => ({ langue: S.lang(t.lang), codec: t.codec || '', canaux: S.channels(t.ch), nom: t.name || '', force: !!t.forced });
  const lisse = x => ({
    id: x.id, type: x.type, titre: x.title, annee: x.year || null, saison: x.season == null ? null : x.season, episode: x.episode == null ? null : x.episode, nomEpisode: x.episodeTitle || null,
    resume: x.overview || '', note: x.rating || null, genres: x.genres || [], acteurs: x.cast || [],
    affiche: S.src.image(x, 'poster') || null, vignette: S.src.image(x, 'thumb') || null, fond: (x.art || {}).backdrop || null,
    dossier: x.folder || '', fichier: x.file || '', url: x.url || null, position: x.pos || 0, vu: !!x.seen, date: x.at || 0,
    duree: x.info && x.info.duration || x.dur || 0, taille: x.info && x.info.size || 0, conteneur: x.info && x.info.container || '',
    qualite: x.info ? S.quality(x.info.video) : '', hdr: x.info && x.info.video && x.info.video.hdr || null,
    video: x.info && x.info.video ? { codec: x.info.video.codec, l: x.info.video.w, h: x.info.video.h } : null,
    audio: (x.info && x.info.audio || []).map(piste), sousTitres: (x.info && x.info.subs || []).map(piste),
    externes: (x.subs || []).map(s => ({ nom: s.label, url: s.url })), episodes: x.type === 'show' ? x.episodes.map(lisse) : null
  });
  const envoyer = l => {
    parId = {};
    l.movies.forEach(m => { parId[m.id] = m; });
    l.shows.forEach(s => s.episodes.forEach(e => { parId[e.id] = e; }));
    __dire('bibliotheque', JSON.stringify({ films: l.movies.map(lisse), series: l.shows.map(lisse) }));
  };
  const charger = () => S.src.load().then(envoyer, e => __dire('panne', e.message || 'Erreur'));
  S.changed = charger;

  const ouvrir = b => { S.set('box', b); S.src = S.BoxSource(b); __dire('source', b.name); return charger(); };
  window.TV = {
    // Essaie la dernière Freebox connue, puis chaque adresse possible.
    demarrer(adresses) {
      const connue = S.get('box', null), l = (connue ? [connue.host] : []).concat(adresses);
      const suivante = i => {
        if (i >= l.length) return __dire('absente', '');
        passerelle = l[i];
        return S.findBox().then(ouvrir, () => suivante(i + 1));
      };
      suivante(0);
    },
    actualiser() { if (S.src) S.src.rescan(); },
    preparer(id) { const x = parId[id]; if (x) { const f = () => __dire('fiche', JSON.stringify(lisse(x))); S.src.prepare(x).then(f, f); } },
    progres(id, pos, dur) { const x = parId[id]; if (!x) return; const d = x.info.duration || dur; x.at = Date.now(); if (d && pos / d > 0.93) { x.pos = 0; x.seen = true; } else x.pos = Math.round(pos); S.src.progress(x, { pos: pos, dur: dur }); },
    marquer(id, vu) { const x = parId[id]; if (!x) return; x.seen = vu; x.pos = 0; x.at = Date.now(); S.src.progress(x, { seen: vu }); },
    lecture(b) { S.player.open = b; },
    cle: () => S.get('tmdb', ''),
    poserCle(k) { S.set('tmdb', k); if (!S.src) return; if (!k) return S.toast('Affiches désactivées au prochain lancement'); S.src.enrich().then(() => S.toast('Fiches à jour'), e => S.toast(e.message)); }
  };
})();
