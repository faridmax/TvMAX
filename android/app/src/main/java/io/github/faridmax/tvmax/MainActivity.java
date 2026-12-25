package io.github.faridmax.tvmax;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.RouteInfo;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.net.Inet4Address;

import org.json.JSONObject;

/** Affiche l'interface de TvMAX (dossier tv/) par-dessus la vidéo et lui transmet la télécommande. */
public class MainActivity extends Activity {
    private WebView web;
    private VideoPlayer video;
    private volatile boolean typing;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        video = new VideoPlayer(this, root, this::emit);

        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setTextZoom(100);
        // La page vient de l'app elle-même ; elle doit pouvoir interroger la Freebox, qui n'autorise pas les autres origines.
        s.setAllowFileAccess(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
        });
        web.addJavascriptInterface(new Bridge(), "TvMaxNative");
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        web.requestFocus();
        web.loadUrl("file:///android_asset/index.html");
    }

    private void emit(String event, JSONObject data) {
        if (web != null) web.evaluateJavascript("window.S&&S.emit&&S.emit('" + event + "'," + data + ")", null);
    }

    private static String keyName(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_LEFT: return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "right";
            case KeyEvent.KEYCODE_DPAD_UP: return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "down";
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_BUTTON_A: return "ok";
            case KeyEvent.KEYCODE_BACK: case KeyEvent.KEYCODE_ESCAPE: case KeyEvent.KEYCODE_BUTTON_B: return "back";
            case KeyEvent.KEYCODE_MEDIA_PLAY: return "play";
            case KeyEvent.KEYCODE_MEDIA_PAUSE: return "pause";
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_SPACE: return "playpause";
            case KeyEvent.KEYCODE_MEDIA_STOP: return "stop";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "rw";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "ff";
            default: return code >= KeyEvent.KEYCODE_0 && code <= KeyEvent.KEYCODE_9 ? String.valueOf(code - KeyEvent.KEYCODE_0) : null;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        String k = keyName(e.getKeyCode());
        if (k == null || (typing && !k.equals("back"))) return super.dispatchKeyEvent(e);
        if (e.getAction() == KeyEvent.ACTION_DOWN)
            web.evaluateJavascript("window.S&&S.remote&&S.remote('" + k + "')", null);
        return true;
    }

    @Override protected void onStart() { super.onStart(); video.wake(); }
    @Override protected void onStop() { video.sleep(); super.onStop(); }

    @Override
    protected void onDestroy() {
        video.close();
        WebView w = web;
        web = null;
        ((ViewGroup) w.getParent()).removeView(w);
        w.destroy();
        super.onDestroy();
    }

    private LinkProperties link() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        return cm.getActiveNetwork() == null ? null : cm.getLinkProperties(cm.getActiveNetwork());
    }

    /** Appelé par engine.js et app.js, sur un autre fil que celui de l'interface. */
    private class Bridge {
        @JavascriptInterface public void open(int id, String url, double start) { runOnUiThread(() -> video.open(id, url, (long) (start * 1000))); }
        @JavascriptInterface public void close() { runOnUiThread(() -> video.close()); }
        @JavascriptInterface public void play() { runOnUiThread(() -> video.play()); }
        @JavascriptInterface public void pause() { runOnUiThread(() -> video.pause()); }
        @JavascriptInterface public void seek(double s) { runOnUiThread(() -> video.seek((long) (s * 1000))); }
        @JavascriptInterface public void ratio(String mode) { runOnUiThread(() -> video.ratio(mode)); }
        @JavascriptInterface public void audio(int i) { runOnUiThread(() -> video.audio(i)); }
        @JavascriptInterface public void text(int i) { runOnUiThread(() -> video.text(i)); }
        @JavascriptInterface public void exit() { runOnUiThread(() -> finishAndRemoveTask()); }

        @JavascriptInterface public void awake(boolean on) {
            runOnUiThread(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface public void typing(boolean on) {
            if (typing == on) return;
            typing = on;
            runOnUiThread(() -> {
                if (web == null) return;
                InputMethodManager im = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                // Ne pas redonner le focus à la vue ici : la page le verrait partir et revenir en boucle.
                if (on) web.postDelayed(() -> { if (web != null) im.showSoftInput(web, 0); }, 150);
                else im.hideSoftInputFromWindow(web.getWindowToken(), 0);
            });
        }

        @JavascriptInterface public String ip() {
            LinkProperties l = link();
            if (l != null) for (LinkAddress a : l.getLinkAddresses())
                if (a.getAddress() instanceof Inet4Address) return a.getAddress().getHostAddress();
            return "";
        }

        @JavascriptInterface public String gateway() {
            LinkProperties l = link();
            if (l != null) for (RouteInfo r : l.getRoutes())
                if (r.isDefaultRoute() && r.getGateway() instanceof Inet4Address) return r.getGateway().getHostAddress();
            return "";
        }
    }
}
