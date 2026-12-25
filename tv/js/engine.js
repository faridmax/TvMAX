'use strict';
// Trois moteurs, une seule interface : AVPlay (Samsung), Media3 (Android TV), <video> dans un navigateur.
// Rappels : ready, time(s), end, error(msg), busy(bool), text(chaîne, ms)
(() => {
  const media = () => S.$('media');

  S.TvEngine = function (cb) {
    const av = window.webapis.avplay;
    let url = '', alive = false, seeking = false, queued = null, resumeAt = 0;
    const guard = (f, d) => { try { return f(); } catch (e) { return d; } };
    const state = () => guard(() => av.getState(), 'NONE');
    const self = {
      open(u, opt) {
        self.close();
        url = u; alive = true;
        media().innerHTML = '<object type="application/avplayer"></object>';
        try {
          av.open(url);
          av.setListener({
            onbufferingstart: () => cb.busy(true), onbufferingcomplete: () => cb.busy(false),
            oncurrentplaytime: ms => { if (alive && !seeking) cb.time(ms / 1000); },
            onstreamcompleted: () => { if (alive) cb.end(); },
            onerror: e => { if (alive) cb.error(String(e)); },
            onsubtitlechange: (ms, txt) => cb.text(txt, Number(ms))
          });
          av.setDisplayRect(0, 0, 1920, 1080);
          self.ratio(opt.ratio);
          if (opt.uhd) guard(() => av.setStreamingProperty('SET_MODE_4K', 'true'));
          av.prepareAsync(() => {
            if (!alive) return;
            const go = () => { if (!alive) return; try { av.play(); cb.busy(false); cb.ready(); } catch (e) { cb.error(e.name || String(e)); } };
            if (opt.start > 0) { try { av.seekTo(Math.round(opt.start * 1000), go, go); } catch (e) { go(); } } else go();
          }, e => { if (alive) cb.error((e && e.name) || String(e)); });
        } catch (e) { cb.error(e.name || String(e)); }
      },
      close() { alive = false; seeking = false; queued = null; guard(() => av.stop()); guard(() => av.close()); media().innerHTML = ''; },
      play() { guard(() => av.play()); }, pause() { guard(() => av.pause()); },
      playing: () => state() === 'PLAYING',
      duration: () => guard(() => av.getDuration(), 0) / 1000,
      seek(s) {
        if (seeking) { queued = s; return; }
        seeking = true;
        const done = () => { seeking = false; if (queued != null) { const q = queued; queued = null; self.seek(q); } };
        try { av.seekTo(Math.round(s * 1000), done, done); } catch (e) { done(); }
      },
      ratio(m) { guard(() => av.setDisplayMethod(m === 'fill' ? 'PLAYER_DISPLAY_MODE_FULL_SCREEN' : m === 'auto' ? 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO' : 'PLAYER_DISPLAY_MODE_LETTER_BOX')); },
      tracks() {
        return guard(() => av.getTotalTrackInfo(), []).map(t => {
          let x = {}; try { x = JSON.parse(t.extra_info); } catch (e) { /* infos absentes */ }
          return { index: t.index, type: t.type, lang: x.language || x.track_lang || '', codec: x.fourCC || '', ch: Number(x.channels) || 0 };
        });
      },
      audio(i) { av.setSelectTrack('AUDIO', i); },
      text(i) { if (i == null) guard(() => av.setSilentSubtitle(true)); else { guard(() => av.setSilentSubtitle(false)); av.setSelectTrack('TEXT', i); } },
      sleep() { resumeAt = guard(() => av.getCurrentTime(), 0); guard(() => av.suspend()); },
      wake() { try { av.restore(url, resumeAt, true); } catch (e) { cb.error(e.name || String(e)); } }
    };
    return self;
  };

  // Android : les ordres partent vers VideoPlayer.java, qui répond par S.emit.
  let current = null, opened = 0;
  S.emit = (name, d) => { if (current && d.id === opened) current(name, d); };
  S.AndroidEngine = function (cb) {
    const N = window.TvMaxNative;
    let playing = false, dur = 0, list = [];
    const on = (name, d) => {
      if (name === 'time' || name === 'ready') { playing = d.playing; dur = d.dur; }
      if (name === 'ready') { list = d.tracks; cb.ready(); }
      else if (name === 'time') cb.time(d.pos);
      else if (name === 'busy') cb.busy(d.on);
      else if (name === 'text') cb.text(d.text, 0);
      else if (name === 'end') { playing = false; cb.end(); }
      else if (name === 'error') { playing = false; cb.error(d.message); }
    };
    return {
      open(u, opt) { current = on; opened++; playing = true; dur = 0; list = []; N.ratio(opt.ratio); N.open(opened, u, opt.start || 0); },
      close() { if (current === on) { current = null; N.close(); } },
      play() { playing = true; N.play(); }, pause() { playing = false; N.pause(); }, playing: () => playing,
      duration: () => dur, seek(s) { N.seek(s); }, ratio(m) { N.ratio(m); }, tracks: () => list,
      audio(i) { N.audio(i); }, text(i) { N.text(i == null ? -1 : i); },
      sleep() { playing = false; }, wake() {} // MainActivity met en pause et reprend elle-même
    };
  };

  S.WebEngine = function (cb) {
    let v = null, wasPlaying = false;
    const self = {
      open(u, opt) {
        self.close();
        v = document.createElement('video');
        const mine = v, on = (n, f) => mine.addEventListener(n, () => { if (v === mine) f(); });
        on('loadedmetadata', () => { if (opt.start > 0) v.currentTime = opt.start; self.ratio(opt.ratio); cb.ready(); });
        on('timeupdate', () => cb.time(v.currentTime)); on('ended', cb.end); on('waiting', () => cb.busy(true));
        on('playing', () => cb.busy(false)); on('seeked', () => cb.busy(false)); on('canplay', () => cb.busy(false));
        on('error', () => cb.error(v.error ? 'format non pris en charge' : 'lecture impossible'));
        media().appendChild(v); v.src = u;
        const p = v.play(); if (p) p.catch(() => {});
      },
      close() { const old = v; v = null; if (old) { old.pause(); old.removeAttribute('src'); old.load(); } media().innerHTML = ''; },
      play() { const p = v.play(); if (p) p.catch(() => {}); }, pause() { v.pause(); }, playing: () => !!v && !v.paused,
      duration: () => v && isFinite(v.duration) ? v.duration : 0, seek(s) { v.currentTime = s; },
      ratio(m) { v.style.objectFit = m === 'fill' ? 'fill' : m === 'auto' ? 'cover' : 'contain'; },
      tracks: () => [], audio() {}, text() {}, sleep() { wasPlaying = !v.paused; v.pause(); }, wake() { if (wasPlaying) self.play(); }
    };
    return self;
  };
})();
