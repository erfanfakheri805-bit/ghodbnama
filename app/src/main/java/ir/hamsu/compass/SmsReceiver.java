package ir.hamsu.compass;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

/** Receives the encrypted "HM1:" location texts that a protected phone sends when it has no internet. */
public class SmsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        if (i == null || !Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(i.getAction())) return;
        try {
            SmsMessage[] ms = Telephony.Sms.Intents.getMessagesFromIntent(i);
            if (ms == null) return;
            StringBuilder b = new StringBuilder();
            String from = null;
            for (SmsMessage m : ms) {
                b.append(m.getMessageBody());
                from = m.getOriginatingAddress();
            }
            String body = b.toString();
            if (body.indexOf("HM1:") >= 0) Core.get(c).onSms(body, from);
        } catch (Throwable ignored) {
        }
    }
}
