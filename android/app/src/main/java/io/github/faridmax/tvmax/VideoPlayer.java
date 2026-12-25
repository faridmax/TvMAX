package io.github.faridmax.tvmax;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.SurfaceView;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.text.Cue;
import androidx.media3.common.text.CueGroup;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.SubtitleView;

import java.util.ArrayList;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Lecteur Media3. Les décodeurs de la TV d'abord, puis FFmpeg pour le son qu'elle ne sait pas lire (DTS, TrueHD…). */
@OptIn(markerClass = UnstableApi.class)
class VideoPlayer implements Player.Listener {
    interface Events { void send(String event, JSONObject data); }

    private final Activity activity;
    private final Events events;
    private final AspectRatioFrameLayout frame;
    private final SurfaceView surface;
    private final SubtitleView images; // sous-titres en image (PGS, VobSub) ; le texte est affiché par l'interface
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = this::tick;
    private ExoPlayer player;
    private int id;
    private boolean ready;

    VideoPlayer(Activity activity, ViewGroup root, Events events) {
        this.activity = activity;
        this.events = events;
        int full = ViewGroup.LayoutParams.MATCH_PARENT;
        frame = new AspectRatioFrameLayout(activity);
        surface = new SurfaceView(activity);
        images = new SubtitleView(activity);
        frame.addView(surface, new FrameLayout.LayoutParams(full, full));
        frame.addView(images, new FrameLayout.LayoutParams(full, full));
        frame.setVisibility(View.GONE);
        root.addView(frame, new FrameLayout.LayoutParams(full, full, Gravity.CENTER));
    }

    void open(int id, String url, long start) {
        close();
        this.id = id;
        ready = false;
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(activity)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)
            .setEnableDecoderFallback(true);
        // Un tiers de la mémoire permise au plus : beaucoup de TV n'accordent que 256 Mo.
        int memory = ((ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE)).getLargeMemoryClass();
        DefaultLoadControl load = new DefaultLoadControl.Builder()
            .setTargetBufferBytes(Math.min(128, Math.max(32, memory / 3)) * 1024 * 1024)
            .build();
        player = new ExoPlayer.Builder(activity, renderers).setLoadControl(load).build();
        player.setAudioAttributes(new AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MOVIE).build(), true);
        player.addListener(this);
        if (BuildConfig.DEBUG) player.addAnalyticsListener(new androidx.media3.exoplayer.util.EventLogger());
        frame.setVisibility(View.VISIBLE);
        player.setVideoSurfaceView(surface);
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        player.setMediaItem(MediaItem.fromUri(url), start);
        player.setPlayWhenReady(true);
        player.prepare();
    }

    void close() {
        handler.removeCallbacks(tick);
        if (player == null) return;
        player.release();
        player = null;
        images.setCues(null);
        frame.setVisibility(View.GONE);
    }

    void play() { if (player != null) player.play(); }
    void pause() { if (player != null) player.pause(); }
    void seek(long ms) { if (player != null) { player.seekTo(ms); send("time", state()); } }

    void ratio(String mode) {
        frame.setResizeMode("fill".equals(mode) ? AspectRatioFrameLayout.RESIZE_MODE_FILL
            : "auto".equals(mode) ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM : AspectRatioFrameLayout.RESIZE_MODE_FIT);
    }

    /** L'app passe en arrière-plan : les décodeurs sont rendus au système, la position est gardée. */
    void sleep() { if (player != null) { player.pause(); player.stop(); } }
    void wake() { if (player != null && player.getPlaybackState() == Player.STATE_IDLE && player.getPlayerError() == null) player.prepare(); }

    void audio(int i) { select(C.TRACK_TYPE_AUDIO, i); }
    void text(int i) { select(C.TRACK_TYPE_TEXT, i); }

    private List<Tracks.Group> groups(int type) {
        List<Tracks.Group> out = new ArrayList<>();
        if (player != null) for (Tracks.Group g : player.getCurrentTracks().getGroups()) if (g.getType() == type) out.add(g);
        return out;
    }

    private void select(int type, int i) {
        if (player == null) return;
        List<Tracks.Group> all = groups(type);
        images.setCues(null);
        boolean on = i >= 0 && i < all.size();
        var params = player.getTrackSelectionParameters().buildUpon().setTrackTypeDisabled(type, !on).clearOverridesOfType(type);
        if (on) params.addOverride(new TrackSelectionOverride(all.get(i).getMediaTrackGroup(), 0));
        player.setTrackSelectionParameters(params.build());
    }

    private JSONObject state() {
        JSONObject o = new JSONObject();
        try {
            long d = player.getDuration();
            o.put("pos", player.getCurrentPosition() / 1000.0).put("dur", d == C.TIME_UNSET ? 0 : d / 1000.0)
                .put("playing", player.getPlayWhenReady() && player.getPlaybackState() != Player.STATE_IDLE && player.getPlaybackState() != Player.STATE_ENDED);
        } catch (JSONException e) { throw new IllegalStateException(e); }
        return o;
    }

    private JSONArray tracks() throws JSONException {
        JSONArray out = new JSONArray();
        for (int type : new int[] {C.TRACK_TYPE_AUDIO, C.TRACK_TYPE_TEXT}) {
            List<Tracks.Group> all = groups(type);
            for (int i = 0; i < all.size(); i++) {
                Format f = all.get(i).getTrackFormat(0);
                out.put(new JSONObject().put("index", i).put("type", type == C.TRACK_TYPE_AUDIO ? "AUDIO" : "TEXT")
                    .put("lang", f.language == null ? "" : f.language).put("name", f.label == null ? "" : f.label)
                    .put("codec", f.sampleMimeType == null ? "" : f.sampleMimeType.replaceAll("^.*/", ""))
                    .put("ch", Math.max(0, f.channelCount)).put("bad", !all.get(i).isTrackSupported(0, true)));
            }
        }
        return out;
    }

    private void send(String event, JSONObject data) {
        try { events.send(event, data.put("id", id)); } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    private void tick() {
        if (player == null) return;
        if (ready && player.isPlaying()) send("time", state());
        handler.postDelayed(tick, 250);
    }

    @Override public void onPlaybackStateChanged(int s) {
        try {
            if (s == Player.STATE_BUFFERING) send("busy", new JSONObject().put("on", true));
            if (s == Player.STATE_READY) {
                send("busy", new JSONObject().put("on", false));
                if (!ready) { ready = true; send("ready", state().put("tracks", tracks())); handler.post(tick); }
            }
            if (s == Player.STATE_ENDED) send("end", new JSONObject());
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }

    @Override public void onPlayWhenReadyChanged(boolean play, int reason) { if (ready) send("time", state()); }

    @Override public void onPlayerError(PlaybackException e) {
        try { send("error", new JSONObject().put("message", e.getErrorCodeName().replaceFirst("^ERROR_CODE_", ""))); }
        catch (JSONException x) { throw new IllegalStateException(x); }
    }

    @Override public void onVideoSizeChanged(VideoSize v) {
        if (v.width > 0 && v.height > 0) frame.setAspectRatio(v.width * v.pixelWidthHeightRatio / v.height);
    }

    @Override public void onCues(CueGroup group) {
        List<Cue> pictures = new ArrayList<>();
        StringBuilder text = new StringBuilder();
        for (Cue c : group.cues) {
            if (c.bitmap != null) pictures.add(c);
            else if (c.text != null) text.append(text.length() > 0 ? "\n" : "").append(c.text);
        }
        images.setCues(pictures);
        try { send("text", new JSONObject().put("text", text.toString())); } catch (JSONException e) { throw new IllegalStateException(e); }
    }
}
