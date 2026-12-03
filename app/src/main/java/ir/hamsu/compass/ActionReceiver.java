package ir.hamsu.compass;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Handles the "stop" button of the ringing notification. */
public class ActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (i != null && Core.ACTION_STOP_RING.equals(i.getAction())) {
            Core.get(c).stopRing();
        }
    }
}
