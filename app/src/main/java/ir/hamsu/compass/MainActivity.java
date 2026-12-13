package ir.hamsu.compass;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** Hosts the local web UI (assets/www) and exposes a small native bridge to it. */
public class MainActivity extends Activity {

    private static final int BG = 0xFF0C0F26;
    private static final String OK = "{\"ok\":true}";

    private WebView web;
    private Core core;
    private HeadingProvider heading;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final AtomicBoolean pushPending = new AtomicBoolean(false);
    private final AtomicBoolean headPending = new AtomicBoolean(false);
    private volatile float pendHead;
    private volatile int pendAcc;
    private final Runnable headRunnable = new Runnable() {
        public void run() {
            headPending.set(false);
            if (web != null) {
                web.evaluateJavascript("window.__n&&window.__n.h(" + String.format(Locale.US, "%.1f", pendHead) + "," + pendAcc + ")", null);
            }
        }
    };

    private final Runnable pushRunnable = new Runnable() {
        public void run() {
            pushPending.set(false);
            js("window.__n&&window.__n.s(" + core.snapshot() + ")");
        }
    };

    private final Core.Listener listener = new Core.Listener() {
        public void onChanged() { schedulePush(); }
        public void onEvent(String json) { js("window.__n&&window.__n.e(" + json + ")"); }
    };

    // ------------------------------------------------------------------ lifecycle

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        core = Core.get(this);
        getWindow().setBackgroundDrawable(new ColorDrawable(BG));

        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setLongClickable(false);
        web.setHapticFeedbackEnabled(false);
        web.setOnLongClickListener(new View.OnLongClickListener() {
            public boolean onLongClick(View v) { return true; }
        });
        setContentView(web, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.addJavascriptInterface(new Bridge(), "HamsuNative");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("file:///android_asset/")) return false;
                openUrl(u);
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("file:///android_asset/") || u.startsWith("data:") || u.startsWith("blob:")) return null;
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageFinished(WebView v, String url) { schedulePush(); }
        });

        heading = new HeadingProvider(this, core, new HeadingProvider.Callback() {
            public void onHeading(float deg, int acc) {
                pendHead = deg;
                pendAcc = acc;
                if (headPending.compareAndSet(false, true)) handler.post(headRunnable);   // only the newest value is sent
            }
        });

        web.loadUrl("file:///android_asset/www/index.html");
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        core.setListener(listener);
        core.acquire("ui");
        if (!heading.start()) js("window.__n&&window.__n.ns&&window.__n.ns()");
        core.syncService();
        schedulePush();
        js("window.__n&&window.__n.v&&window.__n.v(true)");
    }

    @Override
    protected void onPause() {
        heading.stop();
        js("window.__n&&window.__n.v&&window.__n.v(false)");
        core.release("ui");
        core.setListener(null);
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (web != null) {
            web.removeJavascriptInterface("HamsuNative");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web == null) {
            super.onBackPressed();
            return;
        }
        web.evaluateJavascript("(window.__back&&window.__back())?1:0", new ValueCallback<String>() {
            public void onReceiveValue(String v) {
                if (!"1".equals(v)) moveTaskToBack(true);
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int rc, String[] p, int[] r) {
        super.onRequestPermissionsResult(rc, p, r);
        core.permChanged();
        schedulePush();
    }

    // ------------------------------------------------------------------ helpers

    private void js(final String code) {
        handler.post(new Runnable() {
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    private void schedulePush() {
        if (pushPending.compareAndSet(false, true)) handler.postDelayed(pushRunnable, 120);
    }

    private void openUrl(final String u) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void openMap(double lat, double lon, String label) {
        final String geo = "geo:" + lat + "," + lon + "?q=" + lat + "," + lon + "(" + Uri.encode(label) + ")";
        final String web1 = "https://www.google.com/maps/search/?api=1&query=" + lat + "," + lon;
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(geo)));
                } catch (Throwable t) {
                    openUrl(web1);
                }
            }
        });
    }

    @SuppressWarnings("deprecation")
    private void vibrate(long ms) {
        try {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v == null || !v.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            else v.vibrate(ms);
        } catch (Throwable ignored) {
        }
    }

    @SuppressWarnings("deprecation")
    private void setBars(final int color, final boolean light) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    getWindow().setStatusBarColor(color);
                    getWindow().setNavigationBarColor(color);
                    getWindow().setBackgroundDrawable(new ColorDrawable(color));
                    if (web != null) web.setBackgroundColor(color);
                    View d = getWindow().getDecorView();
                    int f = d.getSystemUiVisibility();
                    if (light) f |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR; else f &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                    if (Build.VERSION.SDK_INT >= 26) {
                        if (light) f |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR; else f &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    }
                    d.setSystemUiVisibility(f);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void keepOn(final boolean on) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    private void shareText(final String text) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType("text/plain");
                    i.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(i, null));
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void copyText(final String text) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    cm.setPrimaryClip(ClipData.newPlainText("Hamsu", text));
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private String pasteText() {
        final String[] out = new String[]{""};
        final CountDownLatch latch = new CountDownLatch(1);
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                    ClipData d = cm.getPrimaryClip();
                    if (d != null && d.getItemCount() > 0) {
                        CharSequence t = d.getItemAt(0).coerceToText(MainActivity.this);
                        if (t != null) out[0] = t.toString();
                    }
                } catch (Throwable ignored) {
                }
                latch.countDown();
            }
        });
        try { latch.await(1500, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) { }
        JSONObject o = new JSONObject();
        try { o.put("v", out[0]); } catch (Exception ignored) { }
        return o.toString();
    }

    private void openSettings(final String action, final boolean withPackage) {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    Intent i = new Intent(action);
                    if (withPackage) i.setData(Uri.fromParts("package", getPackageName(), null));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void requestLocation() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION}, 11);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void requestBgLocation() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (Build.VERSION.SDK_INT >= 29) requestPermissions(new String[]{"android.permission.ACCESS_BACKGROUND_LOCATION"}, 13);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void requestSms() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    requestPermissions(new String[]{Manifest.permission.SEND_SMS, Manifest.permission.RECEIVE_SMS}, 14);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void requestNotifications() {
        runOnUiThread(new Runnable() {
            public void run() {
                try {
                    if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 12);
                    else schedulePush();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private String versionJson() {
        String v = "1.0.0";
        try {
            PackageInfo pi = getPackageManager().getPackageInfo(getPackageName(), 0);
            if (pi.versionName != null) v = pi.versionName;
        } catch (Throwable ignored) {
        }
        JSONObject o = new JSONObject();
        try {
            o.put("v", v);
            o.put("sdk", Build.VERSION.SDK_INT);
            o.put("pkg", getPackageName());
        } catch (Exception ignored) {
        }
        return o.toString();
    }

    // ------------------------------------------------------------------ JS bridge

    final class Bridge {

        @JavascriptInterface
        public String invoke(String cmd, String args) {
            try {
                return handle(cmd, args == null ? "" : args);
            } catch (Throwable t) {
                return "{\"ok\":false,\"err\":\"" + t.getClass().getSimpleName() + "\"}";
            }
        }

        private String handle(String cmd, String args) throws Exception {
            if ("ui.set".equals(cmd)) { core.setUi(args); return OK; }
            if ("strings".equals(cmd)) { core.setStrings(args); return OK; }
            if ("zones".equals(cmd)) { core.setZones(args); return OK; }
            if ("state".equals(cmd)) return core.snapshot();
            if ("ui.get".equals(cmd)) return core.getUi();

            JSONObject a = (args.length() > 0 && args.charAt(0) == '{') ? new JSONObject(args) : new JSONObject();
            switch (cmd) {
                case "me": core.setMe(a.optString("name", ""), a.optString("emoji", "")); return OK;
                case "link.create": core.createLink(a.optString("name", "")); return OK;
                case "link.join": core.joinLink(a.optString("code", ""), a.optString("name", "")); return OK;
                case "link.del": core.deleteLink(a.optString("id", "")); return OK;
                case "link.name": core.renameLink(a.optString("id", ""), a.optString("name", "")); return OK;
                case "link.share": core.setShare(a.optString("id", ""), a.optBoolean("on", false), a.optInt("min", 0)); return OK;
                case "share.stop": core.stopAllSharing(); return OK;
                case "mem.alias": core.setAlias(a.optString("link", ""), a.optString("id", ""), a.optString("v", "")); return OK;
                case "mem.hide": core.setHidden(a.optString("link", ""), a.optString("id", ""), a.optBoolean("on", false)); return OK;
                case "mem.prox": core.setProx(a.optString("link", ""), a.optString("id", ""), a.optInt("m", 0)); return OK;
                case "event": return core.sendEvent(a.optString("link", ""), a.optInt("ty", 0), a.optString("to", ""));
                case "meet": return core.sendMeet(a.optString("link", ""), a.optDouble("lat", 0), a.optDouble("lon", 0), a.optString("label", ""));
                case "mem.far": core.setFar(a.optString("link", ""), a.optString("id", ""), a.optInt("m", 0)); return OK;
                case "mem.watch": core.setWatch(a.optString("link", ""), a.optString("id", ""), a.optInt("m", 0)); return OK;
                case "ringok": core.setRingOk(a.optBoolean("on", true)); return OK;
                case "ring.stop": core.stopRing(); return OK;
                case "safety.start": core.safetyStart(a.optInt("min", 30)); return OK;
                case "safety.ok": core.safetyOk(); return OK;
                case "pin.set": core.setPin(a.optString("pin", "")); return OK;
                case "pin.check": return core.checkPin(a.optString("pin", ""));
                case "pin.clear": return core.clearPin(a.optString("pin", ""));
                case "trail": return core.trail(a.optString("link", ""), a.optString("id", ""));
                case "perm.bgloc": requestBgLocation(); return OK;
                case "perm.sms": requestSms(); return OK;
                case "sms.set": core.setSms(a.optString("link", ""), a.optBoolean("on", false), a.optJSONArray("nums")); return OK;
                case "diag": return heading.diag();
                case "mode": core.setMode(a.optString("v", "balanced")); return OK;
                case "bg": core.setBg(a.optBoolean("on", true)); return OK;
                case "broker": core.setCustomBroker(a.optString("v", "")); return OK;
                case "reconnect": core.reconnect(); return OK;
                case "perm.loc": requestLocation(); return OK;
                case "perm.notif": requestNotifications(); return OK;
                case "perm.app": openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, true); return OK;
                case "perm.battery": openSettings(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS, false); return OK;
                case "vib": vibrate(a.optLong("ms", 30)); return OK;
                case "keepon": keepOn(a.optBoolean("on", false)); return OK;
                case "bars": setBars(Color.parseColor(a.optString("color", "#0C0F26")), a.optBoolean("light", false)); return OK;
                case "share": shareText(a.optString("text", "")); return OK;
                case "copy": copyText(a.optString("text", "")); return OK;
                case "paste": return pasteText();
                case "map": openMap(a.optDouble("lat", 0), a.optDouble("lon", 0), a.optString("label", "")); return OK;
                case "url": openUrl(a.optString("u", "")); return OK;
                case "quit": moveTaskToBack(true); return OK;
                case "reset": core.wipe(); return OK;
                case "ver": return versionJson();
                default: return "{\"ok\":false,\"err\":\"unknown\"}";
            }
        }
    }
}
