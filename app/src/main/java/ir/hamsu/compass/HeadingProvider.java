package ir.hamsu.compass;

import android.content.Context;
import android.hardware.GeomagneticField;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.util.Arrays;

/**
 * Produces the TRUE-north heading (degrees, clockwise) of the direction the user is facing.
 * Flat phone -> direction of the top edge; upright phone -> direction the back camera looks at.
 */
final class HeadingProvider implements SensorEventListener {

    interface Callback {
        void onHeading(float deg, int accuracy);
    }

    private final SensorManager sm;
    private final Core core;
    private final Callback cb;
    private final float[] rm = new float[9];

    private float[] grav, geo;
    private int accuracy = 3;
    private long lastOut;

    private float decl;
    private long declAt;
    private double declLat = 999, declLon = 999;

    private boolean init;
    private double sinS, cosS;

    private final Handler wd = new Handler(Looper.getMainLooper());
    private long lastRv, rateAt;
    private int emitCount, rate;
    private boolean haveRv, fallback, running;
    private String src = "none";
    private final Runnable watch = new Runnable() {
        public void run() {
            if (!running) return;
            // some phones register the rotation-vector sensor but never deliver events: switch to accelerometer + magnetometer
            if (haveRv && !fallback && SystemClock.elapsedRealtime() - lastRv > 1500) enableFallback();
            wd.postDelayed(this, 2000);
        }
    };

    HeadingProvider(Context c, Core core, Callback cb) {
        this.sm = (SensorManager) c.getSystemService(Context.SENSOR_SERVICE);
        this.core = core;
        this.cb = cb;
    }

    /** @return false when the device has no usable compass sensors. */
    boolean start() {
        stop();
        if (sm == null) return false;
        running = true;
        fallback = false;
        haveRv = false;
        lastRv = SystemClock.elapsedRealtime();
        Sensor rot = sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        if (rot != null) haveRv = sm.registerListener(this, rot, SensorManager.SENSOR_DELAY_GAME);
        if (haveRv) {
            src = "rotation";
            wd.postDelayed(watch, 2000);
            return true;
        }
        return enableFallback();
    }

    private boolean enableFallback() {
        Sensor acc = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER);
        Sensor mag = sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        if (acc == null || mag == null) return haveRv;
        sm.registerListener(this, acc, SensorManager.SENSOR_DELAY_GAME);
        sm.registerListener(this, mag, SensorManager.SENSOR_DELAY_GAME);
        fallback = true;
        src = "accmag";
        if (!haveRv) wd.postDelayed(watch, 2000);
        return true;
    }

    void stop() {
        running = false;
        wd.removeCallbacksAndMessages(null);
        if (sm != null) sm.unregisterListener(this);
        init = false;
        grav = null;
        geo = null;
    }

    /** Small JSON for the diagnostics screen. */
    String diag() {
        StringBuilder sb = new StringBuilder("{");
        sb.append("\"src\":\"").append(src).append("\",\"hz\":").append(rate).append(",\"acc\":").append(accuracy);
        if (sm != null) {
            sb.append(",\"rv\":").append(sm.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) != null);
            sb.append(",\"mag\":").append(sm.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD) != null);
            sb.append(",\"accel\":").append(sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER) != null);
            sb.append(",\"gyro\":").append(sm.getDefaultSensor(Sensor.TYPE_GYROSCOPE) != null);
        }
        return sb.append("}").toString();
    }

    @Override
    public void onSensorChanged(SensorEvent e) {
        switch (e.sensor.getType()) {
            case Sensor.TYPE_ROTATION_VECTOR: {
                lastRv = SystemClock.elapsedRealtime();
                if (fallback) { fallback = false; src = "rotation"; }
                float[] v = e.values.length > 4 ? Arrays.copyOf(e.values, 4) : e.values;
                SensorManager.getRotationMatrixFromVector(rm, v);
                emit();
                break;
            }
            case Sensor.TYPE_ACCELEROMETER: {
                grav = lowpass(grav, e.values);
                boolean rvAlive = haveRv && SystemClock.elapsedRealtime() - lastRv < 1500;
                if (!rvAlive && geo != null && SensorManager.getRotationMatrix(rm, null, grav, geo)) emit();
                break;
            }
            case Sensor.TYPE_MAGNETIC_FIELD: {
                geo = lowpass(geo, e.values);
                break;
            }
            default:
                break;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor s, int a) {
        int t = s.getType();
        if (t == Sensor.TYPE_MAGNETIC_FIELD || t == Sensor.TYPE_ROTATION_VECTOR) accuracy = a;
    }

    private static float[] lowpass(float[] prev, float[] in) {
        if (prev == null) return in.clone();
        for (int i = 0; i < prev.length && i < in.length; i++) prev[i] += 0.12f * (in[i] - prev[i]);
        return prev;
    }

    private void updateDeclination(long now) {
        if (now - declAt < 3000) return;
        declAt = now;
        double[] f = core.fixCoords();
        if (f == null) return;
        if (Math.abs(f[0] - declLat) > 0.2 || Math.abs(f[1] - declLon) > 0.2) {
            try {
                GeomagneticField g = new GeomagneticField((float) f[0], (float) f[1], (float) f[2], System.currentTimeMillis());
                decl = g.getDeclination();
                declLat = f[0];
                declLon = f[1];
            } catch (Exception ignored) {
            }
        }
    }

    private void emit() {
        long now = SystemClock.elapsedRealtime();
        if (now - lastOut < 33) return;
        lastOut = now;
        emitCount++;
        if (now - rateAt >= 1000) {
            rate = emitCount;
            emitCount = 0;
            rateAt = now;
        }
        updateDeclination(now);
        double az;
        if (Math.abs(rm[8]) >= 0.55) {
            az = Math.atan2(rm[1], rm[4]);        // phone roughly flat: top edge
        } else {
            az = Math.atan2(-rm[2], -rm[5]);      // phone upright: back camera direction
        }
        double rad = Math.toRadians(Math.toDegrees(az) + decl);
        if (!init) {
            sinS = Math.sin(rad);
            cosS = Math.cos(rad);
            init = true;
        } else {
            sinS += 0.5 * (Math.sin(rad) - sinS);
            cosS += 0.5 * (Math.cos(rad) - cosS);
        }
        double out = Math.toDegrees(Math.atan2(sinS, cosS));
        if (out < 0) out += 360;
        cb.onHeading((float) out, accuracy);
    }
}
