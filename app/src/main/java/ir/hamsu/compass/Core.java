package ir.hamsu.compass;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.telephony.SmsManager;
import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;

/**
 * The engine of the app. It lives as long as the process lives and keeps working while the UI is closed
 * (when the foreground service is running). All state is guarded by "this"; network work happens on
 * background threads and never while the lock is held.
 */
final class Core {

    interface Listener {
        void onChanged();
        void onEvent(String json);
    }

    /** Public MQTT brokers tried in order. Payloads are end-to-end encrypted, so the broker only sees noise. */
    static final String[] BROKERS = {
            "wss://broker.emqx.io:8084/mqtt",
            "ssl://broker.emqx.io:8883",
            "wss://broker.hivemq.com:8884/mqtt",
            "ssl://broker.hivemq.com:8883",
            "tcp://broker.emqx.io:1883",
            "tcp://broker.hivemq.com:1883",
            "wss://test.mosquitto.org:8081",
            "ssl://test.mosquitto.org:8886",
            "tcp://test.mosquitto.org:1883",
            "wss://mqtt.eclipseprojects.io:443/mqtt",
            "tcp://mqtt.eclipseprojects.io:1883"
    };

    static final String CH_SHARE = "share";
    static final String CH_ALERT = "alerts";
    static final String ACTION_STOP_RING = "ir.hamsu.compass.STOP_RING";
    static final int NID_RING = 7101;
    private static final String TOPIC = "hm1/";
    private static final long EVENT_TTL = 15L * 60L * 1000L;
    private static final long CMD_TTL = 60L * 1000L;
    private static final long MEET_TTL = 6L * 60L * 60L * 1000L;
    private static final int TRAIL_MAX = 60;
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private static Core inst;

    static synchronized Core get(Context c) {
        if (inst == null) inst = new Core(c.getApplicationContext());
        return inst;
    }

    static final class Member {
        String id = "";
        String name = "";
        String emoji = "";
        double lat, lon, acc;
        long fixTs, sentTs, evTs;
        int battery = -1;
        int reason;                       // 0 normal, 1 phone shut down, 2 battery died, 3 airplane mode / no network
        double speed = -1;
        boolean has, stopped, near, far, lost;
        final Map<String, Boolean> zin = new HashMap<String, Boolean>();
        final ArrayList<double[]> trail = new ArrayList<double[]>();   // {timestamp, lat, lon}
    }

    static final class Link {
        String id, name, code;
        byte[] key;
        boolean share = true;
        long until, created, lastPub;
        final Map<String, Member> mem = new LinkedHashMap<String, Member>();
        final Map<String, String> alias = new HashMap<String, String>();
        final Set<String> hidden = new HashSet<String>();
        final Map<String, Integer> prox = new HashMap<String, Integer>();
        final Map<String, Integer> far = new HashMap<String, Integer>();
        final Map<String, Integer> watch = new HashMap<String, Integer>();
        boolean smsOn;
        final List<String> sms = new ArrayList<String>();
        long lastSms, smsDayStart;
        int smsDay;
    }

    static final class Zone {
        String id = "", name = "";
        double lat, lon, r = 100;
    }

    private final Context ctx;
    private final SharedPreferences sp;
    private final ScheduledExecutorService ex;

    private String myId, myName, myEmoji, mode, custom, ui;
    private boolean bg, ringOk = true;
    private volatile JSONObject strings = new JSONObject();
    private final List<Link> links = new ArrayList<Link>();
    private final List<Zone> zones = new ArrayList<Zone>();
    private final Set<String> holders = new HashSet<String>();
    private JSONArray evq = new JSONArray();
    private volatile Listener listener;

    private String pinHash = "", pinSalt = "";
    private int pinFails;
    private long pinLockUntil;

    private long safetyAt, liveUntil;
    private boolean safetyWarned, sosPending, lowSent, sysReg;

    private MediaPlayer ringer;
    private int savedVol = -1;
    private long ringUntil;

    private LocationManager lm;
    private Location fix;
    private boolean locOn;
    private long lastLocTry;
    private String locSig = "";

    static final class Conn {
        String uri = "", label = "";
        Mqtt m;
        String state = "off";               // off | connecting | on
        int fails;
        long nextTry, ms;
    }

    private static final int WANT_CONN = 3;
    private final List<Conn> conns = new ArrayList<Conn>();
    private boolean hasNet = true;
    private long noNetSince, noRelaySince;
    private ConnectivityManager cm;
    private ConnectivityManager.NetworkCallback netCb;

    private boolean running, dirty;
    private long lastSave;
    private ScheduledFuture<?> ticker;
    private volatile boolean svcRunning;

    private final LocationListener locL = new LocationListener() {
        public void onLocationChanged(Location l) { onFix(l); }
        public void onStatusChanged(String p, int s, Bundle b) { }
        public void onProviderEnabled(String p) { }
        public void onProviderDisabled(String p) { }
    };

    /** Phone shutting down / airplane mode / battery level: send a last message with the last known position. */
    private final BroadcastReceiver sysRx = new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
            String a = i == null ? null : i.getAction();
            if (a == null) return;
            if (Intent.ACTION_SHUTDOWN.equals(a) || "android.intent.action.QUICKBOOT_POWEROFF".equals(a)
                    || "com.htc.intent.action.QUICKBOOT_POWEROFF".equals(a)) {
                gasp(1);
            } else if (Intent.ACTION_AIRPLANE_MODE_CHANGED.equals(a)) {
                if (i.getBooleanExtra("state", false)) gasp(3);
            } else if (Intent.ACTION_BATTERY_CHANGED.equals(a)) {
                int lv = i.getIntExtra("level", 100);
                int plugged = i.getIntExtra("plugged", 0);
                if (lv <= 5 && plugged == 0) {
                    if (!lowSent) { lowSent = true; gasp(2); }
                } else if (lv >= 10 || plugged != 0) {
                    lowSent = false;
                }
            }
        }
    };

    // ------------------------------------------------------------------ setup

    private Core(Context c) {
        ctx = c;
        sp = c.getSharedPreferences("hamsu", Context.MODE_PRIVATE);
        ex = Executors.newSingleThreadScheduledExecutor(new ThreadFactory() {
            public Thread newThread(Runnable r) {
                Thread t = new Thread(r, "hamsu-core");
                t.setDaemon(true);
                return t;
            }
        });
        load();
        ensureChannels();
    }

    private void load() {
        myId = sp.getString("myId", null);
        if (myId == null) {
            myId = Crypto.randomHex(8);
            sp.edit().putString("myId", myId).apply();
        }
        myName = sp.getString("myName", "Hamsu-" + myId.substring(0, 4));
        myEmoji = sp.getString("myEmoji", "");
        mode = sp.getString("mode", "balanced");
        bg = sp.getBoolean("bg", true);
        ringOk = sp.getBoolean("ringOk", true);
        custom = sp.getString("custom", "");
        ui = sp.getString("ui", "{}");
        pinHash = sp.getString("pinH", "");
        pinSalt = sp.getString("pinS", "");
        safetyAt = sp.getLong("safetyAt", 0);
        try { strings = new JSONObject(sp.getString("strings", "{}")); } catch (Exception e) { strings = new JSONObject(); }
        try {
            JSONArray a = new JSONArray(sp.getString("links", "[]"));
            for (int i = 0; i < a.length(); i++) {
                try { links.add(linkFrom(a.getJSONObject(i))); } catch (Exception ignored) { }
            }
        } catch (Exception ignored) { }
        zones.clear();
        try {
            JSONArray z = new JSONArray(sp.getString("zones", "[]"));
            for (int i = 0; i < z.length(); i++) {
                JSONObject o = z.getJSONObject(i);
                Zone zn = new Zone();
                zn.id = o.getString("id");
                zn.name = o.optString("name", "");
                zn.lat = o.optDouble("lat", 0);
                zn.lon = o.optDouble("lon", 0);
                zn.r = o.optDouble("r", 100);
                zones.add(zn);
            }
        } catch (Exception ignored) { }
    }

    private static void put(JSONObject o, String k, Object v) {
        try { o.put(k, v); } catch (Exception ignored) { }
    }

    private Link linkFrom(JSONObject o) throws Exception {
        Link L = new Link();
        L.id = o.getString("id");
        L.name = o.optString("name", "");
        L.code = o.getString("code");
        L.key = Crypto.fromHex(o.getString("kh"));
        L.share = o.optBoolean("share", true);
        L.until = o.optLong("until", 0);
        L.created = o.optLong("created", 0);
        L.smsOn = o.optBoolean("smsOn", false);
        JSONArray sa = o.optJSONArray("sms");
        if (sa != null) {
            for (int i = 0; i < sa.length(); i++) {
                String nn = sa.optString(i, "");
                if (nn.length() > 0) L.sms.add(nn);
            }
        }
        long now = System.currentTimeMillis();
        JSONArray ms = o.optJSONArray("mem");
        if (ms != null) {
            for (int i = 0; i < ms.length(); i++) {
                JSONObject j = ms.getJSONObject(i);
                Member m = new Member();
                m.id = j.getString("id");
                m.name = j.optString("n", "");
                m.emoji = j.optString("m", "");
                m.has = j.optInt("h", 0) == 1;
                m.lat = j.optDouble("a", 0);
                m.lon = j.optDouble("o", 0);
                m.acc = j.optDouble("c", 0);
                m.fixTs = j.optLong("t", 0);
                m.sentTs = j.optLong("s", 0);
                m.battery = j.optInt("b", -1);
                m.speed = j.optDouble("v", -1);
                m.stopped = j.optInt("x", 0) == 1;
                m.evTs = j.optLong("et", 0);
                m.reason = j.optInt("r", 0);
                JSONArray tr = j.optJSONArray("tr");
                if (tr != null) {
                    for (int k = 0; k < tr.length() && k < TRAIL_MAX; k++) {
                        JSONArray p = tr.optJSONArray(k);
                        if (p != null && p.length() >= 3) {
                            m.trail.add(new double[]{p.optDouble(0, 0), p.optDouble(1, 0), p.optDouble(2, 0)});
                        }
                    }
                }
                L.mem.put(m.id, m);
                if (j.has("al")) L.alias.put(m.id, j.optString("al", ""));
                if (j.optInt("hid", 0) == 1) L.hidden.add(m.id);
                if (j.has("px")) L.prox.put(m.id, j.optInt("px", 0));
                if (j.has("fr")) L.far.put(m.id, j.optInt("fr", 0));
                if (j.has("wo")) L.watch.put(m.id, j.optInt("wo", 0));
                Integer wo = L.watch.get(m.id);
                // members that are already silent when the app starts must not trigger a "went offline" alert
                if (wo != null && wo > 0 && m.has && !m.stopped && now - m.sentTs > wo * 60000L) m.lost = true;
                if (m.reason > 0) m.lost = true;
            }
        }
        return L;
    }

    private JSONObject memberJson(Link L, Member m, boolean persist) {
        JSONObject o = new JSONObject();
        put(o, "id", m.id);
        put(o, "n", m.name);
        put(o, "m", m.emoji);
        put(o, "h", m.has ? 1 : 0);
        if (m.has) {
            put(o, "a", m.lat);
            put(o, "o", m.lon);
            put(o, "c", m.acc);
            put(o, "t", m.fixTs);
        }
        put(o, "s", m.sentTs);
        put(o, "b", m.battery);
        put(o, "v", m.speed);
        put(o, "x", m.stopped ? 1 : 0);
        put(o, "r", m.reason);
        String al = L.alias.get(m.id);
        if (al != null) put(o, "al", al);
        if (L.hidden.contains(m.id)) put(o, "hid", 1);
        Integer px = L.prox.get(m.id);
        if (px != null) put(o, "px", px);
        Integer fr = L.far.get(m.id);
        if (fr != null) put(o, "fr", fr);
        Integer wo = L.watch.get(m.id);
        if (wo != null) put(o, "wo", wo);
        if (persist) {
            put(o, "et", m.evTs);
            JSONArray tr = new JSONArray();
            for (double[] p : m.trail) {
                JSONArray a = new JSONArray();
                a.put(Double.valueOf(p[0]));
                a.put(Double.valueOf(p[1]));
                a.put(Double.valueOf(p[2]));
                tr.put(a);
            }
            put(o, "tr", tr);
        }
        return o;
    }

    private JSONObject linkJson(Link L, boolean persist) {
        JSONObject o = new JSONObject();
        put(o, "id", L.id);
        put(o, "name", L.name);
        put(o, "code", L.code);
        put(o, "share", L.share);
        put(o, "until", L.until);
        put(o, "created", L.created);
        put(o, "smsOn", L.smsOn);
        JSONArray sa = new JSONArray();
        for (String nn : L.sms) sa.put(nn);
        put(o, "sms", sa);
        if (persist) put(o, "kh", Crypto.hex(L.key));
        JSONArray ms = new JSONArray();
        for (Member m : L.mem.values()) ms.put(memberJson(L, m, persist));
        put(o, "mem", ms);
        return o;
    }

    private void saveL() {
        try {
            JSONArray arr = new JSONArray();
            for (Link L : links) arr.put(linkJson(L, true));
            sp.edit().putString("links", arr.toString()).putLong("safetyAt", safetyAt).apply();
        } catch (Exception ignored) { }
        dirty = false;
        lastSave = System.currentTimeMillis();
    }

    // ------------------------------------------------------------------ public API

    synchronized void setListener(Listener l) { listener = l; }

    synchronized void acquire(String who) {
        holders.add(who);
        refreshL();
    }

    synchronized void release(String who) {
        holders.remove(who);
        refreshL();
    }

    void setSvc(boolean on) { svcRunning = on; }

    boolean isSvc() { return svcRunning; }

    synchronized String getUi() { return ui; }

    synchronized void setUi(String s) {
        ui = (s == null || s.length() == 0) ? "{}" : s;
        sp.edit().putString("ui", ui).apply();
    }

    synchronized void setStrings(String json) {
        try { strings = new JSONObject(json); } catch (Exception e) { return; }
        sp.edit().putString("strings", json).apply();
        updateFgNotification();
    }

    synchronized void setMe(String name, String emoji) {
        String n = clean(name, 24);
        if (n.length() > 0) myName = n;
        myEmoji = clean(emoji, 8);
        sp.edit().putString("myName", myName).putString("myEmoji", myEmoji).apply();
        for (Link L : links) L.lastPub = 0;
        ex.execute(new Runnable() { public void run() { publishDue(true); } });
        changed();
    }

    synchronized void setMode(String m) {
        if (!"eco".equals(m) && !"precise".equals(m)) m = "balanced";
        mode = m;
        sp.edit().putString("mode", mode).apply();
        if (running) startLocationL();
        changed();
    }

    synchronized void setBg(boolean on) {
        bg = on;
        sp.edit().putBoolean("bg", on).apply();
        syncService();
        changed();
    }

    synchronized void setRingOk(boolean on) {
        ringOk = on;
        sp.edit().putBoolean("ringOk", on).apply();
        changed();
    }

    synchronized void setCustomBroker(String v) {
        custom = clean(v, 120);
        sp.edit().putString("custom", custom).apply();
        reconnect();
    }

    synchronized void reconnect() {
        closeAllL();
        resetBackoffL();
        changed();
        ex.execute(new Runnable() { public void run() { maintainConns(); } });
    }

    /** Offline backup: encrypted location texts for a circle (to the numbers given). */
    synchronized void setSms(String link, boolean on, JSONArray nums) {
        Link L = find(link);
        if (L == null) return;
        L.smsOn = on;
        L.sms.clear();
        if (nums != null) {
            for (int i = 0; i < nums.length() && L.sms.size() < 5; i++) {
                StringBuilder sb = new StringBuilder();
                String raw = nums.optString(i, "");
                for (int k = 0; k < raw.length(); k++) {
                    char ch = raw.charAt(k);
                    if ((ch >= '0' && ch <= '9') || (ch == '+' && sb.length() == 0)) sb.append(ch);
                    else if (ch >= '\u06f0' && ch <= '\u06f9') sb.append((char) ('0' + (ch - '\u06f0')));
                }
                if (sb.length() >= 5) L.sms.add(sb.toString());
            }
        }
        saveL();
        syncService();
        changed();
    }

    synchronized void permChanged() {
        if (running) startLocationL();
        syncService();
        changed();
    }

    synchronized double[] fixCoords() {
        if (fix == null) return null;
        return new double[]{fix.getLatitude(), fix.getLongitude(), fix.hasAltitude() ? fix.getAltitude() : 0};
    }

    // ---- circles

    void createLink(final String name) {
        final String code = Crypto.newCode();
        ex.execute(new Runnable() { public void run() { finishAdd(code, name, true); } });
    }

    void joinLink(String codeIn, final String name) {
        final String code = Crypto.normalize(codeIn);
        if (code == null) {
            JSONObject ev = evt("link");
            put(ev, "ok", false);
            put(ev, "err", "bad");
            emit(ev, false);
            return;
        }
        ex.execute(new Runnable() { public void run() { finishAdd(code, name, false); } });
    }

    private void finishAdd(String code, String name, boolean created) {
        try {
            byte[] master = Crypto.deriveMaster(code);
            String rid = Crypto.roomId(master);
            byte[] key = Crypto.encKey(master);
            synchronized (this) {
                Link dup = find(rid);
                if (dup != null) {
                    JSONObject ev = evt("link");
                    put(ev, "ok", true);
                    put(ev, "id", rid);
                    put(ev, "dup", true);
                    emit(ev, false);
                    return;
                }
                Link L = new Link();
                L.id = rid;
                String nm = clean(name, 24);
                L.name = nm.length() == 0 ? "Circle" : nm;
                L.code = code;
                L.key = key;
                L.created = System.currentTimeMillis();
                links.add(L);
                saveL();
            }
            syncService();
            for (Mqtt m : live()) {
                try {
                    m.subscribe(TOPIC + rid + "/s/+");
                    m.subscribe(TOPIC + rid + "/e/+");
                } catch (Exception e) {
                    dropConn(m, "subscribe");
                }
            }
            publishDue(true);
            JSONObject ev = evt("link");
            put(ev, "ok", true);
            put(ev, "id", rid);
            put(ev, "created", created);
            emit(ev, false);
            changed();
            maybeConnect();
        } catch (Exception e) {
            JSONObject ev = evt("link");
            put(ev, "ok", false);
            put(ev, "err", "fail");
            emit(ev, false);
        }
    }

    synchronized void deleteLink(String id) {
        final Link L = find(id);
        if (L == null) return;
        links.remove(L);
        saveL();
        ex.execute(new Runnable() { public void run() { publishStop(L, true); } });
        syncService();
        changed();
    }

    synchronized void renameLink(String id, String name) {
        Link L = find(id);
        String n = clean(name, 24);
        if (L == null || n.length() == 0) return;
        L.name = n;
        saveL();
        changed();
    }

    synchronized void setShare(String id, boolean on, int minutes) {
        final Link L = find(id);
        if (L == null) return;
        L.share = on;
        L.until = (on && minutes > 0) ? System.currentTimeMillis() + minutes * 60000L : 0;
        L.lastPub = 0;
        saveL();
        if (on) {
            ex.execute(new Runnable() { public void run() { publishDue(true); } });
        } else {
            ex.execute(new Runnable() { public void run() { publishStop(L, false); } });
        }
        syncService();
        changed();
    }

    synchronized void stopAllSharing() {
        final List<Link> list = new ArrayList<Link>();
        for (Link L : links) {
            if (L.share) list.add(L);
            L.share = false;
            L.until = 0;
        }
        saveL();
        ex.execute(new Runnable() {
            public void run() { for (Link L : list) publishStop(L, false); }
        });
        syncService();
        changed();
    }

    synchronized void setAlias(String link, String id, String alias) {
        Link L = find(link);
        if (L == null) return;
        String a = clean(alias, 24);
        if (a.length() == 0) L.alias.remove(id); else L.alias.put(id, a);
        saveL();
        changed();
    }

    synchronized void setHidden(String link, String id, boolean hide) {
        Link L = find(link);
        if (L == null) return;
        if (hide) L.hidden.add(id); else L.hidden.remove(id);
        saveL();
        changed();
    }

    synchronized void setProx(String link, String id, int meters) {
        Link L = find(link);
        if (L == null) return;
        if (meters <= 0) L.prox.remove(id); else L.prox.put(id, meters);
        Member m = L.mem.get(id);
        if (m != null) {
            m.near = false;
            checkProximityL(L, m);
        }
        saveL();
        syncService();
        changed();
    }

    synchronized void setFar(String link, String id, int meters) {
        Link L = find(link);
        if (L == null) return;
        if (meters <= 0) L.far.remove(id); else L.far.put(id, meters);
        Member m = L.mem.get(id);
        if (m != null) {
            m.far = false;
            checkProximityL(L, m);
        }
        saveL();
        syncService();
        changed();
    }

    /** Alert when this member's phone stops reporting for N minutes (and when it comes back). 0 = off. */
    synchronized void setWatch(String link, String id, int minutes) {
        Link L = find(link);
        if (L == null) return;
        if (minutes <= 0) L.watch.remove(id); else L.watch.put(id, minutes);
        Member m = L.mem.get(id);
        if (m != null) m.lost = (minutes > 0 && m.has && !m.stopped && (m.reason > 0 || System.currentTimeMillis() - m.sentTs > minutes * 60000L));
        saveL();
        syncService();
        changed();
    }

    synchronized void setZones(String json) {
        try {
            JSONArray a = new JSONArray(json);
            List<Zone> nz = new ArrayList<Zone>();
            for (int i = 0; i < a.length() && i < 30; i++) {
                JSONObject o = a.getJSONObject(i);
                Zone z = new Zone();
                z.id = o.getString("id");
                z.name = clean(o.optString("name", ""), 24);
                z.lat = o.optDouble("lat", 0);
                z.lon = o.optDouble("lon", 0);
                z.r = Math.max(20, o.optDouble("r", 100));
                nz.add(z);
            }
            zones.clear();
            zones.addAll(nz);
            sp.edit().putString("zones", a.toString()).apply();
            for (Link L : links) for (Member m : L.mem.values()) m.zin.clear();
            syncService();
        } catch (Exception ignored) { }
    }

    /** Sends a quick message (0 ping, 1 on my way, 2 arrived, 3 wait, 4 help, 5 SOS) or a command (6 ring, 7 locate now). */
    String sendEvent(String linkId, int ty, String to) {
        final Link L;
        synchronized (this) { L = find(linkId); }
        if (L == null) return "{\"ok\":false,\"err\":\"nolink\"}";
        if (!anyLive()) return "{\"ok\":false,\"err\":\"offline\"}";
        publishEventAsync(L, ty, to, null);
        return "{\"ok\":true}";
    }

    /** Shares a meeting point with everybody in a circle. */
    String sendMeet(String linkId, double lat, double lon, String label) {
        final Link L;
        synchronized (this) { L = find(linkId); }
        if (L == null) return "{\"ok\":false,\"err\":\"nolink\"}";
        if (!anyLive()) return "{\"ok\":false,\"err\":\"offline\"}";
        JSONObject extra = new JSONObject();
        put(extra, "pa", lat);
        put(extra, "po", lon);
        put(extra, "lb", clean(label, 30));
        publishEventAsync(L, 8, "", extra);
        return "{\"ok\":true}";
    }

    private void publishEventAsync(final Link L, final int ty, final String to, final JSONObject extra) {
        ex.execute(new Runnable() {
            public void run() {
                try {
                    String id, nm, em;
                    Location f;
                    synchronized (Core.this) { id = myId; nm = myName; em = myEmoji; f = fix; }
                    JSONObject j = new JSONObject();
                    put(j, "i", id);
                    put(j, "n", nm);
                    put(j, "m", em);
                    put(j, "ty", ty);
                    put(j, "s", System.currentTimeMillis());
                    if (to != null && to.length() > 0) put(j, "to", to);
                    if (f != null) {
                        put(j, "a", Math.round(f.getLatitude() * 1e6) / 1e6);
                        put(j, "o", Math.round(f.getLongitude() * 1e6) / 1e6);
                        put(j, "c", f.hasAccuracy() ? Math.round(f.getAccuracy()) : 0);
                        put(j, "t", f.getTime());
                    }
                    if (extra != null) {
                        put(j, "pa", extra.opt("pa"));
                        put(j, "po", extra.opt("po"));
                        put(j, "lb", extra.opt("lb"));
                    }
                    pubAll(TOPIC + L.id + "/e/" + id, Crypto.encrypt(L.key, j.toString().getBytes(UTF8)), true);
                } catch (Exception ignored) { }
            }
        });
    }

    // ---- safety timer: if the user does not check in, an SOS is sent automatically

    synchronized void safetyStart(int minutes) {
        safetyAt = System.currentTimeMillis() + Math.max(1, minutes) * 60000L;
        safetyWarned = false;
        sosPending = false;
        saveL();
        syncService();
        changed();
    }

    synchronized void safetyOk() {
        safetyAt = 0;
        safetyWarned = false;
        sosPending = false;
        saveL();
        cancelNotification(NID_RING + 1);
        syncService();
        changed();
    }

    // ---- recent trail of a member (for the radar view)

    synchronized String trail(String link, String id) {
        JSONArray out = new JSONArray();
        Link L = find(link);
        if (L != null) {
            Member m = L.mem.get(id);
            if (m != null) {
                for (double[] p : m.trail) {
                    JSONArray a = new JSONArray();
                    a.put(Double.valueOf(p[0]));
                    a.put(Double.valueOf(p[1]));
                    a.put(Double.valueOf(p[2]));
                    out.put(a);
                }
            }
        }
        return out.toString();
    }

    // ---- app lock (PIN)

    synchronized boolean pinOn() { return pinHash.length() > 0; }

    void setPin(String pin) {
        try {
            String salt = Crypto.randomHex(8);
            String h = Crypto.hex(Crypto.pbkdf2(pin.getBytes(UTF8), Crypto.fromHex(salt), 20000));
            synchronized (this) {
                pinSalt = salt;
                pinHash = h;
                pinFails = 0;
                pinLockUntil = 0;
                sp.edit().putString("pinH", pinHash).putString("pinS", pinSalt).apply();
            }
            changed();
        } catch (Exception ignored) { }
    }

    String checkPin(String pin) {
        String h0, s0;
        long now = System.currentTimeMillis();
        synchronized (this) {
            if (pinHash.length() == 0) return "{\"ok\":true}";
            if (now < pinLockUntil) return "{\"ok\":false,\"wait\":" + ((pinLockUntil - now + 999) / 1000) + "}";
            h0 = pinHash;
            s0 = pinSalt;
        }
        boolean ok = false;
        try {
            String h = Crypto.hex(Crypto.pbkdf2(pin.getBytes(UTF8), Crypto.fromHex(s0), 20000));
            ok = h.equals(h0);
        } catch (Exception ignored) { }
        synchronized (this) {
            if (ok) {
                pinFails = 0;
                return "{\"ok\":true}";
            }
            pinFails++;
            long wait = 0;
            if (pinFails >= 5) {
                wait = Math.min(900000L, 30000L << Math.min(4, pinFails - 5));
                pinLockUntil = System.currentTimeMillis() + wait;
            }
            return "{\"ok\":false,\"wait\":" + (wait / 1000) + "}";
        }
    }

    String clearPin(String pin) {
        String r = checkPin(pin);
        if (r.contains("\"ok\":true")) {
            synchronized (this) {
                pinHash = "";
                pinSalt = "";
                sp.edit().remove("pinH").remove("pinS").apply();
            }
            changed();
        }
        return r;
    }

    // ---- ringing (remote "find my phone" alarm)

    synchronized boolean isRinging() { return ringer != null; }

    void startRing() {
        stopRing();
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                savedVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
                am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0);
            }
            Uri u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            if (u == null) u = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build());
            mp.setDataSource(ctx, u);
            mp.setLooping(true);
            mp.prepare();
            mp.start();
            synchronized (this) {
                ringer = mp;
                ringUntil = System.currentTimeMillis() + 90000L;
            }
        } catch (Throwable t) {
            synchronized (this) { ringer = null; }
        }
        changed();
    }

    void stopRing() {
        MediaPlayer mp;
        int vol;
        synchronized (this) {
            mp = ringer;
            ringer = null;
            vol = savedVol;
            savedVol = -1;
        }
        if (mp != null) {
            try { mp.stop(); } catch (Throwable ignored) { }
            try { mp.release(); } catch (Throwable ignored) { }
            try {
                AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null && vol >= 0) am.setStreamVolume(AudioManager.STREAM_ALARM, vol, 0);
            } catch (Throwable ignored) { }
            cancelNotification(NID_RING);
            changed();
        }
    }

    /** Wipes everything (identity, circles, settings). */
    synchronized void wipe() {
        final List<Link> old = new ArrayList<Link>(links);
        final String oldId = myId, oldName = myName, oldEmoji = myEmoji;
        links.clear();
        zones.clear();
        ex.execute(new Runnable() {
            public void run() { for (Link L : old) publishStopAs(L, true, oldId, oldName, oldEmoji); }
        });
        sp.edit().clear().apply();
        ui = "{}";
        strings = new JSONObject();
        safetyAt = 0;
        pinHash = "";
        pinSalt = "";
        load();
        syncService();
        changed();
    }

    // ------------------------------------------------------------------ snapshot for the UI

    synchronized String snapshot() {
        JSONObject o = new JSONObject();
        JSONObject me = new JSONObject();
        put(me, "id", myId);
        put(me, "name", myName);
        put(me, "emoji", myEmoji);
        put(o, "me", me);
        JSONObject st = new JSONObject();
        put(st, "mode", mode);
        put(st, "bg", bg);
        put(st, "broker", custom);
        put(st, "ringOk", ringOk);
        put(st, "pin", pinHash.length() > 0);
        put(o, "settings", st);
        JSONArray la = new JSONArray();
        for (Link L : links) la.put(linkJson(L, false));
        put(o, "links", la);
        if (fix != null) {
            JSONObject lo = new JSONObject();
            put(lo, "lat", fix.getLatitude());
            put(lo, "lon", fix.getLongitude());
            put(lo, "acc", fix.hasAccuracy() ? fix.getAccuracy() : 0);
            put(lo, "ts", fix.getTime());
            put(o, "loc", lo);
        }
        JSONObject cn = new JSONObject();
        String cs = "off", bl = "";
        int liveN = 0;
        JSONArray ca = new JSONArray();
        for (Conn c : conns) {
            if ("on".equals(c.state)) {
                liveN++;
                if (bl.length() == 0) bl = c.label;
            } else if ("connecting".equals(c.state)) {
                cs = "connecting";
            }
            JSONObject co = new JSONObject();
            put(co, "u", c.label);
            put(co, "s", c.state);
            put(co, "f", c.fails);
            put(co, "ms", c.ms);
            ca.put(co);
        }
        if (liveN > 0) cs = "on";
        put(cn, "s", cs);
        put(cn, "broker", bl);
        put(cn, "n", liveN);
        put(cn, "list", ca);
        put(o, "conn", cn);
        put(o, "net", hasNet);
        JSONObject pm = new JSONObject();
        put(pm, "loc", hasLocPerm());
        put(pm, "bg", hasBgLocPerm());
        put(pm, "notif", hasNotifPerm());
        put(pm, "sms", ctx.checkSelfPermission(Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED);
        put(pm, "rsms", ctx.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED);
        put(pm, "gps", gpsEnabled());
        put(o, "perm", pm);
        put(o, "svc", svcRunning);
        put(o, "ringing", ringer != null);
        put(o, "safety", safetyAt);
        put(o, "live", liveUntil);
        put(o, "now", System.currentTimeMillis());
        if (holders.contains("ui") && evq.length() > 0) {
            put(o, "evq", evq);
            evq = new JSONArray();
        }
        return o.toString();
    }

    // ------------------------------------------------------------------ lifecycle of the engine

    private void refreshL() {
        boolean want = !holders.isEmpty();
        if (want && !running) {
            running = true;
            startLocationL();
            registerSys();
            registerNet();
            ticker = ex.scheduleWithFixedDelay(new Runnable() {
                public void run() { tick(); }
            }, 1, 3, TimeUnit.SECONDS);
            ex.execute(new Runnable() { public void run() { maybeConnect(); } });
        } else if (!want && running) {
            running = false;
            stopLocationL();
            unregisterSys();
            if (ticker != null) ticker.cancel(false);
            saveL();
            closeAllL();
            unregisterNet();
        } else if (running) {
            if (!locationSig().equals(locSig)) startLocationL();
        }
    }

    private void registerSys() {
        if (sysReg) return;
        try {
            // protected system broadcasts: no export flag needed on any Android version
            IntentFilter f = new IntentFilter(Intent.ACTION_SHUTDOWN);
            f.addAction(Intent.ACTION_AIRPLANE_MODE_CHANGED);
            f.addAction(Intent.ACTION_BATTERY_CHANGED);
            ctx.registerReceiver(sysRx, f);
            sysReg = true;
        } catch (Throwable ignored) { }
        try {
            // some vendors send their own "quick power off" broadcast (not a protected action -> needs the flag on Android 13+)
            IntentFilter v = new IntentFilter("android.intent.action.QUICKBOOT_POWEROFF");
            v.addAction("com.htc.intent.action.QUICKBOOT_POWEROFF");
            if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(sysRx, v, Context.RECEIVER_EXPORTED);
            else ctx.registerReceiver(sysRx, v);
            sysReg = true;
        } catch (Throwable ignored) { }
    }

    private void unregisterSys() {
        if (!sysReg) return;
        try { ctx.unregisterReceiver(sysRx); } catch (Throwable ignored) { }
        sysReg = false;
    }

    /** Last message of a phone that is about to die: the last known position plus the reason. */
    private void gasp(final int reason) {
        synchronized (this) { saveL(); }
        ex.execute(new Runnable() {
            public void run() {
                List<Link> list = new ArrayList<Link>();
                long now = System.currentTimeMillis();
                synchronized (Core.this) {
                    for (Link L : links) if (active(L, now)) list.add(L);
                }
                if (list.isEmpty()) return;
                publishLinks(list, reason);
                for (Link L : list) {
                    if (L.smsOn && !L.sms.isEmpty()) sendSmsFor(L, reason);
                }
            }
        });
    }

    private void tick() {
        try {
            long now = System.currentTimeMillis();
            List<Link> expired = new ArrayList<Link>();
            List<Link> smsJobs = new ArrayList<Link>();
            boolean sendSos = false, changedFlag = false, stopRingNow = false;
            synchronized (this) {
                if (!running) return;
                if (!hasNet) {
                    if (noNetSince == 0) noNetSince = now;
                } else {
                    noNetSince = 0;
                }
                if (!anyLive() && !links.isEmpty()) {
                    if (noRelaySince == 0) noRelaySince = now;
                } else {
                    noRelaySince = 0;
                }
                for (Link L : links) {
                    if (L.share && L.until != 0 && now >= L.until) {
                        L.share = false;
                        L.until = 0;
                        expired.add(L);
                        dirty = true;
                    }
                    for (Member m : L.mem.values()) {
                        Integer wo = L.watch.get(m.id);
                        if (wo != null && wo > 0 && m.has && !m.stopped && !m.lost && now - m.sentTs > wo * 60000L) {
                            m.lost = true;
                            alertLostL(L, m);
                            changedFlag = true;
                        }
                    }
                    if (L.smsOn && !L.sms.isEmpty() && active(L, now)) {
                        long iv = (noNetSince != 0 && now - noNetSince > 120000L) ? 600000L
                                : ((noRelaySince != 0 && now - noRelaySince > 1800000L) ? 1800000L : 0L);
                        if (iv > 0 && now - L.lastSms >= iv) {
                            L.lastSms = now;
                            smsJobs.add(L);
                        }
                    }
                }
                if (!locOn && now - lastLocTry > 15000) startLocationL();
                else if (!locationSig().equals(locSig)) startLocationL();
                if (dirty && now - lastSave > 20000) saveL();
                if (ringer != null && now > ringUntil) stopRingNow = true;
                if (safetyAt > 0) {
                    if (!safetyWarned && now >= safetyAt - 60000L) {
                        safetyWarned = true;
                        JSONObject ev = evt("safety");
                        put(ev, "stage", "warn");
                        emitL(ev, true);
                        final String t0 = str("safetyWarn"), x0 = str("safetyWarnText");
                        ex.execute(new Runnable() { public void run() { notifyAlert(NID_RING + 1, t0, x0, true); } });
                        changedFlag = true;
                    }
                    if (now >= safetyAt) {
                        safetyAt = 0;
                        sosPending = true;
                        JSONObject ev = evt("safety");
                        put(ev, "stage", "sos");
                        emitL(ev, true);
                        final String t1 = str("safetySos"), x1 = str("safetySosText");
                        ex.execute(new Runnable() { public void run() { notifyAlert(NID_RING + 2, t1, x1, true); } });
                        dirty = true;
                        changedFlag = true;
                    }
                }
                if (sosPending && anyLive() && fix != null) {
                    sendSos = true;
                    sosPending = false;
                }
            }
            if (stopRingNow) stopRing();
            for (Link L : expired) publishStop(L, false);
            for (Link L : smsJobs) sendSmsFor(L, 0);
            if (sendSos) sendSosAll();
            if (!expired.isEmpty() || changedFlag) {
                syncService();
                changed();
            }
            maybeConnect();
            publishDue(false);
        } catch (Throwable ignored) { }
    }

    private void sendSosAll() {
        List<Link> list = new ArrayList<Link>();
        synchronized (this) { list.addAll(links); }
        for (Link L : list) publishEventAsync(L, 5, "", null);
    }

    // ------------------------------------------------------------------ location

    private boolean hasLocPerm() {
        return ctx.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ctx.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasBgLocPerm() {
        if (Build.VERSION.SDK_INT < 29) return hasLocPerm();
        return ctx.checkSelfPermission("android.permission.ACCESS_BACKGROUND_LOCATION") == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasNotifPerm() {
        if (Build.VERSION.SDK_INT < 33) return true;
        return ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED;
    }

    private boolean gpsEnabled() {
        try {
            LocationManager l = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
            return l != null && (l.isProviderEnabled(LocationManager.GPS_PROVIDER) || l.isProviderEnabled(LocationManager.NETWORK_PROVIDER));
        } catch (Exception e) {
            return false;
        }
    }

    private String locationSig() {
        boolean fast = holders.contains("ui") || System.currentTimeMillis() < liveUntil;
        return mode + (fast ? "u" : "b");
    }

    private void stopLocationL() {
        try { if (lm != null) lm.removeUpdates(locL); } catch (Exception ignored) { }
        locOn = false;
    }

    private void startLocationL() {
        lastLocTry = System.currentTimeMillis();
        if (lm == null) lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        stopLocationL();
        if (lm == null || !hasLocPerm()) return;
        boolean fast = holders.contains("ui") || System.currentTimeMillis() < liveUntil;
        long minT;
        float minD;
        if (fast) { minT = 1000; minD = 0; }
        else if ("eco".equals(mode)) { minT = 20000; minD = 20; }
        else if ("precise".equals(mode)) { minT = 2000; minD = 0; }
        else { minT = 6000; minD = 5; }
        locSig = locationSig();
        boolean any = false;
        try {
            if (lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, minT, minD, locL, Looper.getMainLooper());
                any = true;
            }
        } catch (Exception ignored) { }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, minT, minD, locL, Looper.getMainLooper());
                any = true;
            }
        } catch (Exception ignored) { }
        try {
            long now = System.currentTimeMillis();
            Location a = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location b = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            Location pick = (a != null && (b == null || a.getTime() >= b.getTime())) ? a : b;
            if (pick != null && now - pick.getTime() < 30L * 60L * 1000L && fix == null) fix = pick;
        } catch (Exception ignored) { }
        locOn = any;
    }

    private static boolean better(Location n, Location cur) {
        if (cur == null) return true;
        long dt = n.getTime() - cur.getTime();
        if (dt > 120000) return true;
        if (dt < -120000) return false;
        boolean newer = dt > 0;
        int accDelta = (int) (n.getAccuracy() - cur.getAccuracy());
        boolean lessAcc = accDelta > 0, moreAcc = accDelta < 0, muchLess = accDelta > 200;
        boolean sameProv = n.getProvider() != null && n.getProvider().equals(cur.getProvider());
        if (moreAcc) return true;
        if (newer && !lessAcc) return true;
        return newer && !muchLess && sameProv;
    }

    private void onFix(Location l) {
        boolean first;
        synchronized (this) {
            if (!better(l, fix)) return;
            first = (fix == null);
            fix = l;
            for (Link L : links) {
                for (Member m : L.mem.values()) checkProximityL(L, m);
            }
        }
        changed();
        if (first) {
            ex.execute(new Runnable() { public void run() { publishDue(true); } });
        }
    }

    // ------------------------------------------------------------------ relay connection

    // ------------------------------------------------------------------ relay connections (several relays at the same time)
    //
    // Two phones only see each other when they share at least ONE relay. So every phone keeps up to WANT_CONN relays
    // connected at once and publishes every message to all of them.

    private List<String> brokerList() {
        List<String> l = new ArrayList<String>();
        if (custom.length() > 0) l.add(custom);
        String good = sp.getString("good", "");
        if (good.length() > 0) {
            for (String g : good.split("\n")) if (g.length() > 0 && !l.contains(g)) l.add(g);
        }
        for (String b : BROKERS) if (!l.contains(b)) l.add(b);
        return l;
    }

    private static String labelOf(String uri) {
        String r = uri.contains("://") ? uri.substring(uri.indexOf("://") + 3) : uri;
        int s = r.indexOf('/');
        if (s >= 0) r = r.substring(0, s);
        String sch = uri.contains("://") ? uri.substring(0, uri.indexOf("://")) : "tcp";
        return r + " · " + sch;
    }

    private long backoff(int f) {
        return Math.min(30000L, 1500L << Math.min(f, 4));
    }

    private void ensureConnsL() {
        final List<String> want = brokerList();
        for (int i = conns.size() - 1; i >= 0; i--) {
            Conn c = conns.get(i);
            if (!want.contains(c.uri)) {
                closeConnL(c);
                conns.remove(i);
            }
        }
        for (String u : want) {
            boolean has = false;
            for (Conn c : conns) if (c.uri.equals(u)) { has = true; break; }
            if (!has) {
                Conn c = new Conn();
                c.uri = u;
                c.label = labelOf(u);
                conns.add(c);
            }
        }
        java.util.Collections.sort(conns, new java.util.Comparator<Conn>() {
            public int compare(Conn a, Conn b) { return want.indexOf(a.uri) - want.indexOf(b.uri); }
        });
    }

    private void closeConnL(Conn c) {
        final Mqtt m = c.m;
        c.m = null;
        c.state = "off";
        if (m != null) ex.execute(new Runnable() { public void run() { m.close(); } });
    }

    private void closeAllL() {
        for (Conn c : conns) closeConnL(c);
    }

    private void maybeConnect() { maintainConns(); }

    private void maintainConns() {
        List<Conn> start = new ArrayList<Conn>();
        synchronized (this) {
            if (!running || links.isEmpty()) return;
            ensureConnsL();
            long now = System.currentTimeMillis();
            int active = 0;
            for (Conn c : conns) if ("on".equals(c.state) || "connecting".equals(c.state)) active++;
            for (Conn c : conns) {
                if (active >= WANT_CONN) break;
                if ("off".equals(c.state) && now >= c.nextTry) {
                    c.state = "connecting";
                    start.add(c);
                    active++;
                }
            }
        }
        for (Conn c : start) {
            final Conn cc = c;
            Thread t = new Thread(new Runnable() { public void run() { attempt(cc); } }, "hamsu-connect");
            t.setDaemon(true);
            t.start();
        }
        if (!start.isEmpty()) changed();
    }

    private void attempt(final Conn c) {
        Mqtt m = null;
        long t0 = System.currentTimeMillis();
        try {
            String uri = c.uri;
            boolean tls, ws = false;
            String rest = uri, path = null;
            if (uri.contains("://")) {
                String sch = uri.substring(0, uri.indexOf("://")).toLowerCase(Locale.US);
                tls = sch.equals("ssl") || sch.equals("tls") || sch.equals("mqtts") || sch.equals("wss");
                ws = sch.equals("ws") || sch.equals("wss");
                rest = uri.substring(uri.indexOf("://") + 3);
            } else {
                tls = uri.endsWith(":8883");
            }
            int slash = rest.indexOf('/');
            if (slash >= 0) {
                path = rest.substring(slash);
                rest = rest.substring(0, slash);
            }
            if (ws && (path == null || path.length() == 0)) path = "/";
            String host = rest;
            int port = tls ? (ws ? 443 : 8883) : (ws ? 80 : 1883);
            int colon = rest.lastIndexOf(':');
            if (colon > 0) {
                host = rest.substring(0, colon);
                port = Integer.parseInt(rest.substring(colon + 1));
            }
            final Mqtt[] ref = new Mqtt[1];
            m = new Mqtt(host, port, tls, ws ? path : null, new Mqtt.Listener() {
                public void onMessage(final String topic, final byte[] payload) {
                    ex.execute(new Runnable() { public void run() { handleMsg(topic, payload); } });
                }
                public void onClosed(final String why) {
                    ex.execute(new Runnable() { public void run() { onMqttClosed(ref[0], why); } });
                }
            });
            ref[0] = m;
            m.connect("hm-" + Crypto.randomHex(6), 60, 6000);
            m.start();
        } catch (Throwable th) {
            if (m != null) m.close();
            synchronized (this) {
                c.m = null;
                c.state = "off";
                c.fails++;
                c.nextTry = System.currentTimeMillis() + backoff(c.fails);
            }
            changed();
            ex.execute(new Runnable() { public void run() { maintainConns(); } });
            return;
        }
        boolean keep;
        synchronized (this) {
            keep = running && !links.isEmpty() && conns.contains(c);
            if (keep) {
                c.m = m;
                c.state = "on";
                c.fails = 0;
                c.ms = System.currentTimeMillis() - t0;
                rememberGoodL(c.uri);
            } else {
                c.state = "off";
            }
        }
        if (!keep) {
            m.close();
            changed();
            return;
        }
        changed();
        subscribeAll(m);
        publishDue(true);
    }

    private void rememberGoodL(String uri) {
        List<String> g = new ArrayList<String>();
        g.add(uri);
        String old = sp.getString("good", "");
        if (old.length() > 0) {
            for (String x : old.split("\n")) if (x.length() > 0 && !g.contains(x) && g.size() < 3) g.add(x);
        }
        StringBuilder sb = new StringBuilder();
        for (String x : g) sb.append(x).append('\n');
        sp.edit().putString("good", sb.toString().trim()).apply();
    }

    private List<Mqtt> live() {
        List<Mqtt> r = new ArrayList<Mqtt>();
        synchronized (this) {
            for (Conn c : conns) if (c.m != null && "on".equals(c.state)) r.add(c.m);
        }
        return r;
    }

    private boolean anyLive() {
        synchronized (this) {
            for (Conn c : conns) if (c.m != null && "on".equals(c.state)) return true;
        }
        return false;
    }

    /** Publishes to every connected relay; a relay that fails is dropped and retried later. */
    private boolean pubAll(String topic, byte[] payload, boolean retain) {
        boolean any = false;
        for (Mqtt m : live()) {
            try {
                m.publish(topic, payload, retain);
                any = true;
            } catch (Exception e) {
                dropConn(m, "publish");
            }
        }
        return any;
    }

    private void subscribeAll(Mqtt m) {
        List<String> ids = new ArrayList<String>();
        synchronized (this) {
            for (Link L : links) ids.add(L.id);
        }
        try {
            for (String id : ids) {
                m.subscribe(TOPIC + id + "/s/+");
                m.subscribe(TOPIC + id + "/e/+");
            }
        } catch (Exception e) {
            dropConn(m, "subscribe");
        }
    }

    private void dropConn(Mqtt m, String why) {
        m.close();
        onMqttClosed(m, why);
    }

    private void onMqttClosed(Mqtt m, String why) {
        boolean found = false;
        synchronized (this) {
            for (Conn c : conns) {
                if (m != null && c.m == m) {
                    c.m = null;
                    c.state = "off";
                    c.fails++;
                    c.nextTry = System.currentTimeMillis() + 1500;
                    found = true;
                }
            }
        }
        if (found) {
            changed();
            ex.execute(new Runnable() { public void run() { maintainConns(); } });
        }
    }

    private void resetBackoffL() {
        for (Conn c : conns) {
            c.fails = 0;
            c.nextTry = 0;
        }
    }

    // ---- connectivity: reconnect immediately when the network comes back

    private boolean checkNet() {
        try {
            if (cm == null) cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            Network n = cm.getActiveNetwork();
            if (n == null) return false;
            NetworkCapabilities nc = cm.getNetworkCapabilities(n);
            return nc != null && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Throwable t) {
            return true;
        }
    }

    private void registerNet() {
        if (netCb != null) return;
        try {
            cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);
            netCb = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network n) {
                    synchronized (Core.this) {
                        hasNet = true;
                        resetBackoffL();
                    }
                    ex.execute(new Runnable() { public void run() { maintainConns(); } });
                    changed();
                }

                @Override
                public void onLost(Network n) {
                    synchronized (Core.this) { hasNet = checkNet(); }
                    changed();
                }
            };
            cm.registerDefaultNetworkCallback(netCb);
            hasNet = checkNet();
        } catch (Throwable t) {
            netCb = null;
        }
    }

    private void unregisterNet() {
        if (netCb == null) return;
        try { cm.unregisterNetworkCallback(netCb); } catch (Throwable ignored) { }
        netCb = null;
    }

    // ---- offline backup: encrypted location texts (SMS) for phones without internet

    private boolean hasPerm(String p) {
        return ctx.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressWarnings("deprecation")
    private void sendSmsFor(Link L, int reason) {
        Location f;
        String id;
        List<String> nums;
        synchronized (this) {
            f = fix;
            id = myId;
            nums = new ArrayList<String>(L.sms);
            long day = System.currentTimeMillis() / 86400000L;
            if (L.smsDayStart != day) {
                L.smsDayStart = day;
                L.smsDay = 0;
            }
            if (L.smsDay >= 30) return;
            L.smsDay++;
        }
        if (f == null || nums.isEmpty() || !hasPerm(Manifest.permission.SEND_SMS)) return;
        try {
            byte[] pk = Crypto.packLoc(id, f.getLatitude(), f.getLongitude(), f.hasAccuracy() ? Math.round(f.getAccuracy()) : 0, f.getTime(), battery(), reason);
            String text = "HM1:" + L.id.substring(0, 8) + ":" + Crypto.b64url(Crypto.encrypt(L.key, pk));
            SmsManager sm = SmsManager.getDefault();
            for (String n : nums) {
                try { sm.sendTextMessage(n, null, text, null, null); } catch (Throwable ignored) { }
            }
        } catch (Throwable ignored) { }
    }

    /** Called by the SMS receiver: a text produced by sendSmsFor() on another phone of one of our circles. */
    void onSms(String body, String from) {
        try {
            int i = body.indexOf("HM1:");
            if (i < 0) return;
            String[] p = body.substring(i).split(":", 3);
            if (p.length < 3) return;
            String rid8 = p[1].trim();
            StringBuilder b64 = new StringBuilder();
            for (int k = 0; k < p[2].length(); k++) {
                char ch = p[2].charAt(k);
                if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '-' || ch == '_') b64.append(ch);
                else break;
            }
            Link L = null;
            synchronized (this) {
                for (Link x : links) if (x.id.startsWith(rid8)) { L = x; break; }
            }
            if (L == null) return;
            byte[] plain = Crypto.decrypt(L.key, Crypto.unb64url(b64.toString()));
            String[] idOut = new String[1];
            double[] r = Crypto.unpackLoc(plain, idOut);
            String me;
            synchronized (this) { me = myId; }
            if (r == null || idOut[0].equals(me)) return;
            Member old;
            synchronized (this) { old = L.mem.get(idOut[0]); }
            JSONObject j = new JSONObject();
            put(j, "n", old != null ? old.name : "?");
            put(j, "a", r[0]);
            put(j, "o", r[1]);
            put(j, "c", r[2]);
            put(j, "t", (long) r[3]);
            put(j, "s", (long) r[3]);
            put(j, "b", (int) r[4]);
            put(j, "r", (int) r[5]);
            applyState(L, idOut[0], j);
            String nm;
            synchronized (this) {
                Member m = L.mem.get(idOut[0]);
                nm = m == null ? "?" : displayName(L, m);
                saveL();
            }
            notifyAlert((L.id + idOut[0] + "sms").hashCode(), str("sms").replace("{name}", nm), str("smsText"), true);
        } catch (Throwable ignored) { }
    }

    // ------------------------------------------------------------------ messages

    private Link find(String id) {
        for (Link L : links) if (L.id.equals(id)) return L;
        return null;
    }

    private void handleMsg(String topic, byte[] payload) {
        try {
            String[] p = topic.split("/");
            if (p.length != 4 || !"hm1".equals(p[0]) || payload.length == 0) return;
            String sender = p[3];
            Link L;
            String me;
            synchronized (this) { L = find(p[1]); me = myId; }
            if (L == null || sender.equals(me)) return;
            byte[] plain = Crypto.decrypt(L.key, payload);
            if (plain == null) return;
            JSONObject j = new JSONObject(new String(plain, UTF8));
            if ("s".equals(p[2])) applyState(L, sender, j);
            else if ("e".equals(p[2])) applyEvent(L, sender, j);
        } catch (Throwable ignored) { }
    }

    private Member memberL(Link L, String id) {
        Member m = L.mem.get(id);
        if (m == null) {
            m = new Member();
            m.id = id;
            L.mem.put(id, m);
        }
        return m;
    }

    private void applyState(Link L, String sender, JSONObject j) {
        synchronized (this) {
            if (find(L.id) == null) return;
            Member m = memberL(L, sender);
            long s = j.optLong("s", 0);
            if (s != 0 && s <= m.sentTs) return;       // duplicate (the same message arrives through several relays) or older
            m.sentTs = s;
            m.name = clean(j.optString("n", m.name), 24);
            m.emoji = clean(j.optString("m", ""), 8);
            int rs = j.optInt("r", 0);
            if (j.optInt("x", 0) == 1) {
                m.stopped = true;
                m.reason = 0;
            } else {
                m.stopped = false;
                if (j.has("a") && j.has("o")) {
                    m.lat = j.optDouble("a", m.lat);
                    m.lon = j.optDouble("o", m.lon);
                    m.has = true;
                    m.acc = j.optDouble("c", 0);
                    m.fixTs = j.optLong("t", s);
                    m.speed = j.optDouble("v", -1);
                }
                m.battery = j.optInt("b", m.battery);
                m.reason = rs;
                addTrailL(m, s);
            }
            Integer wo = L.watch.get(m.id);
            if (wo != null && wo > 0 && !m.stopped) {
                if (rs > 0 && !m.lost) {
                    m.lost = true;
                    alertLostL(L, m);
                } else if (rs == 0 && m.lost) {
                    m.lost = false;
                    alertBackL(L, m);
                }
            } else if (rs == 0) {
                m.lost = false;
            }
            dirty = true;
            checkProximityL(L, m);
            checkZonesL(L, m);
        }
        changed();
    }

    private void addTrailL(Member m, long s) {
        if (!m.has) return;
        long ts = m.fixTs > 0 ? m.fixTs : s;
        double[] last = m.trail.isEmpty() ? null : m.trail.get(m.trail.size() - 1);
        if (last != null && ts <= (long) last[0]) return;
        if (last == null || Geo.dist(last[1], last[2], m.lat, m.lon) > 6 || ts - (long) last[0] > 60000L) {
            m.trail.add(new double[]{ts, m.lat, m.lon});
            while (m.trail.size() > TRAIL_MAX) m.trail.remove(0);
        }
    }

    private void applyEvent(Link L, String sender, JSONObject j) {
        long now = System.currentTimeMillis();
        long s = j.optLong("s", 0);
        int ty = j.optInt("ty", 0);
        String to = j.optString("to", "");
        long ttl = (ty == 6 || ty == 7) ? CMD_TTL : (ty == 8 ? MEET_TTL : EVENT_TTL);
        String name;
        String label = "";
        double pa = 0, po = 0;
        boolean doRing = false, doLocate = false;
        synchronized (this) {
            if (find(L.id) == null) return;
            Member m = memberL(L, sender);
            if (s <= m.evTs) return;
            m.evTs = s;
            dirty = true;
            m.name = clean(j.optString("n", m.name), 24);
            m.emoji = clean(j.optString("m", ""), 8);
            if (ty < 6 && j.has("a") && j.has("o") && s >= m.sentTs) {
                m.lat = j.optDouble("a", m.lat);
                m.lon = j.optDouble("o", m.lon);
                m.acc = j.optDouble("c", 0);
                m.fixTs = j.optLong("t", s);
                m.has = true;
                m.stopped = false;
            }
            if (now - s > ttl) return;
            if (to.length() > 0 && !to.equals(myId)) return;
            name = displayName(L, m);
            if (ty == 6) {
                if (!ringOk) return;
                doRing = true;
            } else if (ty == 7) {
                doLocate = true;
            } else if (ty == 8) {
                label = clean(j.optString("lb", ""), 30);
                pa = j.optDouble("pa", 0);
                po = j.optDouble("po", 0);
            }
            JSONObject ev = evt(ty == 6 ? "ring" : (ty == 7 ? "locate" : (ty == 8 ? "meet" : "ev")));
            put(ev, "link", L.id);
            put(ev, "id", m.id);
            put(ev, "name", name);
            put(ev, "ty", ty);
            put(ev, "ts", s);
            if (ty == 8) {
                put(ev, "a", pa);
                put(ev, "o", po);
                put(ev, "lb", label);
            }
            emitL(ev, true);
        }
        final String who = name;
        final int nid = (L.id + sender + ty).hashCode();
        if (doRing) {
            ex.execute(new Runnable() {
                public void run() {
                    startRing();
                    notifyRing(who);
                }
            });
        } else if (doLocate) {
            synchronized (this) {
                liveUntil = System.currentTimeMillis() + 10L * 60L * 1000L;
                for (Link x : links) x.lastPub = 0;
                if (running) startLocationL();
            }
            ex.execute(new Runnable() { public void run() { publishDue(true); } });
        } else if (ty == 8) {
            final String t0 = str("meet").replace("{name}", who);
            final String x0 = str("meetText").replace("{p}", label.length() > 0 ? label : "📍");
            ex.execute(new Runnable() { public void run() { notifyAlert(nid, t0, x0, false); } });
        } else {
            final boolean urgent = ty >= 4;
            final String text = str("ev" + Math.max(0, Math.min(5, ty)));
            boolean uiOn;
            synchronized (this) { uiOn = holders.contains("ui"); }
            if (urgent || !uiOn) {
                final String title = who;
                ex.execute(new Runnable() { public void run() { notifyAlert(nid, title, text, urgent); } });
            }
        }
        changed();
    }

    private String displayName(Link L, Member m) {
        String a = L.alias.get(m.id);
        if (a != null && a.length() > 0) return a;
        return m.name.length() > 0 ? m.name : "?";
    }

    // ------------------------------------------------------------------ alerts (always called with the lock held)

    private void raiseL(String uiType, Link L, Member m, int nid, String title, String text, boolean urgent, String extraKey, Object extraVal) {
        JSONObject ev = evt(uiType);
        put(ev, "link", L.id);
        put(ev, "id", m.id);
        put(ev, "name", displayName(L, m));
        put(ev, "ts", System.currentTimeMillis());
        if (extraKey != null) put(ev, extraKey, extraVal);
        emitL(ev, true);
        final int n = nid;
        final String t0 = title, x0 = text;
        final boolean u = urgent;
        ex.execute(new Runnable() { public void run() { notifyAlert(n, t0, x0, u); } });
    }

    private void checkProximityL(Link L, Member m) {
        Integer px = L.prox.get(m.id);
        Integer fr = L.far.get(m.id);
        if ((px == null || px <= 0) && (fr == null || fr <= 0)) {
            m.near = false;
            m.far = false;
            return;
        }
        if (fix == null || !m.has || m.stopped) return;
        double d = Geo.dist(fix.getLatitude(), fix.getLongitude(), m.lat, m.lon);
        String nm = displayName(L, m);
        if (px != null && px > 0) {
            if (d <= px) {
                if (!m.near) {
                    m.near = true;
                    raiseL("near", L, m, (L.id + m.id).hashCode(), str("near").replace("{name}", nm), str("nearText").replace("{d}", fmtDist(d)), true, "d", Math.round(d));
                }
            } else if (d > px * 1.25) {
                m.near = false;
            }
        }
        if (fr != null && fr > 0) {
            if (d > fr) {
                if (!m.far) {
                    m.far = true;
                    raiseL("far", L, m, (L.id + m.id + "f").hashCode(), str("far").replace("{name}", nm), str("farText").replace("{d}", fmtDist(d)), true, "d", Math.round(d));
                }
            } else if (d < fr * 0.85) {
                m.far = false;
            }
        }
    }

    private void checkZonesL(Link L, Member m) {
        if (zones.isEmpty() || !m.has || m.stopped) return;
        String nm = displayName(L, m);
        for (Zone z : zones) {
            boolean in = Geo.dist(z.lat, z.lon, m.lat, m.lon) <= z.r;
            Boolean prev = m.zin.get(z.id);
            m.zin.put(z.id, in);
            if (prev != null && prev.booleanValue() != in) {
                String tpl = str(in ? "zin" : "zout").replace("{name}", nm).replace("{zone}", z.name);
                raiseL("zone", L, m, (L.id + m.id + z.id).hashCode(), str("app"), tpl, false, "zone", z.name + (in ? "|1" : "|0"));
            }
        }
    }

    private String lastSeen(Member m) {
        java.util.Calendar c = java.util.Calendar.getInstance();
        c.setTimeInMillis(m.sentTs > 0 ? m.sentTs : System.currentTimeMillis());
        return digits(String.format(Locale.US, "%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE)));
    }

    private void alertLostL(Link L, Member m) {
        String nm = displayName(L, m);
        int r = Math.max(0, Math.min(3, m.reason));
        String title = str("lost").replace("{name}", nm);
        String text = str("lost" + r).replace("{name}", nm).replace("{t}", lastSeen(m));
        raiseL("lost", L, m, (L.id + m.id + "l").hashCode(), title, text, true, "r", r);
    }

    private void alertBackL(Link L, Member m) {
        String nm = displayName(L, m);
        raiseL("back", L, m, (L.id + m.id + "b").hashCode(), str("back").replace("{name}", nm), str("backText"), true, null, null);
    }

    // ------------------------------------------------------------------ publishing

    private boolean active(Link L, long now) {
        return L.share && (L.until == 0 || now < L.until);
    }

    private boolean anyActiveShareL() {
        long now = System.currentTimeMillis();
        for (Link L : links) if (active(L, now)) return true;
        return false;
    }

    private boolean anyWatchL() {
        if (safetyAt > 0 || sosPending) return true;
        if (links.isEmpty()) return false;
        if (!zones.isEmpty()) return true;
        for (Link L : links) {
            if (!L.prox.isEmpty() || !L.far.isEmpty() || !L.watch.isEmpty()) return true;
        }
        return false;
    }

    private long pubInterval() {
        long v;
        if ("eco".equals(mode)) v = 45000;
        else if ("precise".equals(mode)) v = 4000;
        else v = 12000;
        if (holders.contains("ui")) v = Math.min(v, 5000);
        if (System.currentTimeMillis() < liveUntil) v = Math.min(v, 3000);
        return v;
    }

    private void publishDue(boolean force) {
        List<Link> due = new ArrayList<Link>();
        long now = System.currentTimeMillis();
        synchronized (this) {
            long iv = pubInterval();
            for (Link L : links) {
                if (active(L, now) && (force || now - L.lastPub >= iv)) due.add(L);
            }
        }
        if (!due.isEmpty() && anyLive()) publishLinks(due, 0);
    }

    private int battery() {
        try {
            Intent i = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            if (i == null) return -1;
            int lv = i.getIntExtra("level", -1);
            int sc = i.getIntExtra("scale", 100);
            return lv < 0 ? -1 : (int) (lv * 100f / sc);
        } catch (Exception e) {
            return -1;
        }
    }

    /** Presence is announced even without a GPS fix (then without coordinates), so that phones always "see" each other. */
    private void publishLinks(List<Link> list, int reason) {
        Location f;
        String id, nm, em;
        synchronized (this) {
            f = fix;
            id = myId;
            nm = myName;
            em = myEmoji;
        }
        int bat = battery();
        long now = System.currentTimeMillis();
        for (Link L : list) {
            try {
                JSONObject j = new JSONObject();
                put(j, "i", id);
                put(j, "n", nm);
                put(j, "m", em);
                if (f != null) {
                    put(j, "a", Math.round(f.getLatitude() * 1e6) / 1e6);
                    put(j, "o", Math.round(f.getLongitude() * 1e6) / 1e6);
                    put(j, "c", f.hasAccuracy() ? Math.round(f.getAccuracy()) : 0);
                    put(j, "t", f.getTime());
                    put(j, "v", f.hasSpeed() ? Math.round(f.getSpeed() * 10) / 10.0 : -1);
                }
                put(j, "s", now);
                put(j, "b", bat);
                if (reason > 0) put(j, "r", reason);
                pubAll(TOPIC + L.id + "/s/" + id, Crypto.encrypt(L.key, j.toString().getBytes(UTF8)), true);
                synchronized (this) { L.lastPub = now; }
            } catch (Exception e) {
                return;
            }
        }
    }

    /** Tells the circle that this phone stopped sharing (replaces the retained location); optionally leaves the circle. */
    private void publishStop(Link L, boolean clear) {
        String id, nm, em;
        synchronized (this) {
            id = myId;
            nm = myName;
            em = myEmoji;
        }
        publishStopAs(L, clear, id, nm, em);
    }

    private void publishStopAs(Link L, boolean clear, String id, String nm, String em) {
        try {
            JSONObject j = new JSONObject();
            put(j, "i", id);
            put(j, "n", nm);
            put(j, "m", em);
            put(j, "x", 1);
            put(j, "s", System.currentTimeMillis());
            pubAll(TOPIC + L.id + "/s/" + id, Crypto.encrypt(L.key, j.toString().getBytes(UTF8)), true);
            if (clear) {
                pubAll(TOPIC + L.id + "/s/" + id, new byte[0], true);
                pubAll(TOPIC + L.id + "/e/" + id, new byte[0], true);
                for (Mqtt m : live()) {
                    try {
                        m.unsubscribe(TOPIC + L.id + "/s/+");
                        m.unsubscribe(TOPIC + L.id + "/e/+");
                    } catch (Exception ignored) { }
                }
            }
        } catch (Exception ignored) { }
    }

    // ------------------------------------------------------------------ events to the UI

    private static JSONObject evt(String t) {
        JSONObject o = new JSONObject();
        put(o, "t", t);
        return o;
    }

    private void emit(JSONObject ev, boolean queueIfHidden) {
        synchronized (this) { emitL(ev, queueIfHidden); }
    }

    private void emitL(JSONObject ev, boolean queueIfHidden) {
        Listener l = listener;
        if (holders.contains("ui") && l != null) {
            l.onEvent(ev.toString());
        } else if (queueIfHidden && evq.length() < 20) {
            evq.put(ev);
        }
    }

    private void changed() {
        Listener l = listener;
        if (l != null) l.onChanged();
    }

    // ------------------------------------------------------------------ notifications & service

    private String str(String k) {
        String v = strings.optString(k, "");
        if (v.length() > 0) return v;
        switch (k) {
            case "app": return "همسو";
            case "fgTitle": return "همسو";
            case "fgText": return "اشتراک موقعیت با {n} حلقه فعال است";
            case "fgWatch": return "همسو مراقب هشدارهای شما است";
            case "fgStop": return "توقف";
            case "near": return "{name} نزدیک شد";
            case "nearText": return "{d} تا شما فاصله دارد";
            case "far": return "{name} دور شد";
            case "farText": return "اکنون {d} با شما فاصله دارد";
            case "lost": return "ارتباط با {name} قطع شد";
            case "lost0": return "آخرین بار ساعت {t} دیده شد. آخرین موقعیتش ذخیره است.";
            case "lost1": return "گوشی ساعت {t} خاموش شد. آخرین موقعیتش ذخیره است.";
            case "lost2": return "باتری گوشی ساعت {t} تمام شد. آخرین موقعیتش ذخیره است.";
            case "lost3": return "گوشی ساعت {t} آفلاین شد. آخرین موقعیتش ذخیره است.";
            case "back": return "{name} دوباره آنلاین شد";
            case "backText": return "موقعیت جدیدش را ببین";
            case "zin": return "{name} به {zone} رسید";
            case "zout": return "{name} از {zone} خارج شد";
            case "ring": return "این گوشی در حال زنگ‌خوردن است";
            case "ringText": return "{name} گوشی را به صدا درآورد";
            case "ringStop": return "توقف";
            case "meet": return "{name} یک نقطه‌ی قرار گذاشت";
            case "meetText": return "{p}";
            case "sms": return "موقعیت {name} با پیامک رسید";
            case "smsText": return "همسو را باز کنید و دنبالش کنید";
            case "safetyWarn": return "تایمر ایمنی رو به پایان است";
            case "safetyWarnText": return "برای اعلام سلامتی، برنامه را باز کنید";
            case "safetySos": return "هشدار اضطراری ارسال شد";
            case "safetySosText": return "چون تایید نکردید، SOS برای حلقه‌هایتان رفت";
            case "ev0": return "کجایی؟";
            case "ev1": return "دارم میام";
            case "ev2": return "رسیدم";
            case "ev3": return "منتظرم بمون";
            case "ev4": return "کمک لازم دارم!";
            case "ev5": return "SOS! وضعیت اضطراری";
            default: return k;
        }
    }

    private String digits(String s) {
        if (!strings.optBoolean("pd", false)) return s;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') sb.append((char) ('\u06f0' + (c - '0')));
            else if (c == '.') sb.append('\u066b');
            else sb.append(c);
        }
        return sb.toString();
    }

    private String fmtDist(double m) {
        String s;
        if (strings.optBoolean("imp", false)) {
            double ft = m * 3.28084;
            if (ft < 1000) s = Math.round(ft) + " " + strings.optString("uft", "ft");
            else s = String.format(Locale.US, "%.1f", m / 1609.344) + " " + strings.optString("umi", "mi");
        } else if (m < 1000) {
            s = Math.round(m) + " " + strings.optString("um", "m");
        } else {
            s = String.format(Locale.US, m < 100000 ? "%.1f" : "%.0f", m / 1000) + " " + strings.optString("ukm", "km");
        }
        return digits(s);
    }

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < 26) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            NotificationChannel a = new NotificationChannel(CH_SHARE, "Location sharing", NotificationManager.IMPORTANCE_LOW);
            NotificationChannel b = new NotificationChannel(CH_ALERT, "Alerts", NotificationManager.IMPORTANCE_HIGH);
            nm.createNotificationChannel(a);
            nm.createNotificationChannel(b);
        } catch (Throwable ignored) { }
    }

    @SuppressWarnings("deprecation")
    private Notification.Builder builder(String channel) {
        if (Build.VERSION.SDK_INT >= 26) return new Notification.Builder(ctx, channel);
        return new Notification.Builder(ctx);
    }

    private PendingIntent openIntent() {
        Intent i = new Intent(ctx, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void cancelNotification(int id) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.cancel(id);
        } catch (Throwable ignored) { }
    }

    @SuppressWarnings("deprecation")
    void notifyAlert(int id, String title, String text, boolean urgent) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder b = builder(CH_ALERT);
            b.setSmallIcon(R.drawable.ic_stat);
            b.setContentTitle(title);
            b.setContentText(text);
            b.setAutoCancel(true);
            b.setContentIntent(openIntent());
            if (Build.VERSION.SDK_INT < 26) {
                b.setPriority(urgent ? Notification.PRIORITY_MAX : Notification.PRIORITY_HIGH);
                b.setDefaults(Notification.DEFAULT_ALL);
            }
            nm.notify(id, b.build());
        } catch (Throwable ignored) { }
    }

    @SuppressWarnings("deprecation")
    private void notifyRing(String who) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            Notification.Builder b = builder(CH_ALERT);
            b.setSmallIcon(R.drawable.ic_stat);
            b.setContentTitle(str("ring"));
            b.setContentText(str("ringText").replace("{name}", who));
            b.setOngoing(true);
            b.setContentIntent(openIntent());
            Intent stop = new Intent(ctx, ActionReceiver.class);
            stop.setAction(ACTION_STOP_RING);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 2, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.addAction(R.drawable.ic_stat, str("ringStop"), pi);
            if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_MAX);
            nm.notify(NID_RING, b.build());
        } catch (Throwable ignored) { }
    }

    @SuppressWarnings("deprecation")
    Notification buildFg() {
        int n = 0;
        boolean sharing;
        long now = System.currentTimeMillis();
        boolean lock;
        synchronized (this) {
            for (Link L : links) if (active(L, now)) n++;
            sharing = n > 0;
            lock = pinHash.length() > 0;
        }
        Notification.Builder b = builder(CH_SHARE);
        b.setSmallIcon(R.drawable.ic_stat);
        b.setContentTitle(str("fgTitle"));
        b.setContentText(sharing ? str("fgText").replace("{n}", digits(String.valueOf(n))) : str("fgWatch"));
        b.setOngoing(true);
        b.setOnlyAlertOnce(true);
        b.setContentIntent(openIntent());
        if (!lock) {   // with an app lock nobody can stop the protection from the notification shade
            Intent stop = new Intent(ctx, ShareService.class);
            stop.setAction(ShareService.ACTION_STOP);
            PendingIntent pi = PendingIntent.getService(ctx, 1, stop, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            b.addAction(R.drawable.ic_stat, str("fgStop"), pi);
        }
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_LOW);
        return b.build();
    }

    private void updateFgNotification() {
        if (!svcRunning) return;
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            nm.notify(ShareService.NID, buildFg());
        } catch (Throwable ignored) { }
    }

    /** Starts/stops the foreground service so that sharing and alerts keep working while the app is closed. */
    void syncService() {
        boolean want, uiOn;
        synchronized (this) {
            want = bg && (anyActiveShareL() || anyWatchL()) && hasLocPerm();
            uiOn = holders.contains("ui");
        }
        try {
            if (want && !svcRunning) {
                if (!uiOn) return;
                Intent i = new Intent(ctx, ShareService.class);
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
                else ctx.startService(i);
            } else if (!want && svcRunning) {
                ctx.stopService(new Intent(ctx, ShareService.class));
            } else if (want) {
                updateFgNotification();
            }
        } catch (Throwable ignored) { }
    }

    /** Called after the phone restarted (or the app was updated): resume protection without opening the app. */
    void bootStart() {
        boolean want;
        synchronized (this) {
            want = bg && (anyActiveShareL() || anyWatchL()) && hasLocPerm();
        }
        if (!want) return;
        try {
            Intent i = new Intent(ctx, ShareService.class);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Throwable ignored) { }
    }

    // ------------------------------------------------------------------ helpers

    private static String clean(String s, int maxCodePoints) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            sb.append(c < 32 || c == 127 || c == '<' || c == '>' ? ' ' : c);
        }
        String t = sb.toString().trim();
        int cps = t.codePointCount(0, t.length());
        if (cps > maxCodePoints) t = t.substring(0, t.offsetByCodePoints(0, maxCodePoints));
        return t;
    }
}
