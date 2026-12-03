package ir.hamsu.compass;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Keeps the engine (location + encrypted relay) alive while the app is closed and sharing is on. */
public class ShareService extends Service {

    static final int NID = 7001;
    static final String ACTION_STOP = "ir.hamsu.compass.STOP";

    private PowerManager.WakeLock wl;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Core core = Core.get(this);
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            if (core.pinOn()) {                       // protected by the app lock: ignore
                if (!core.isSvc()) stopSelf();
                return START_NOT_STICKY;
            }
            core.stopAllSharing();
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            Notification n = core.buildFg();
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NID, n);
            }
        } catch (Throwable t) {
            stopSelf();
            return START_NOT_STICKY;
        }
        core.setSvc(true);
        core.acquire("svc");
        acquireWake();
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        Core core = Core.get(this);
        core.setSvc(false);
        core.release("svc");
        releaseWake();
        super.onDestroy();
    }

    private void acquireWake() {
        try {
            if (wl == null) {
                PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
                wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hamsu:share");
                wl.setReferenceCounted(false);
            }
            if (!wl.isHeld()) wl.acquire();
        } catch (Throwable ignored) {
        }
    }

    private void releaseWake() {
        try {
            if (wl != null && wl.isHeld()) wl.release();
        } catch (Throwable ignored) {
        }
    }
}
