package ir.hamsu.compass;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Restarts location sharing / alerts after the phone was switched on again (or the app was updated). */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) {
            Core.get(c).bootStart();
        }
    }
}
