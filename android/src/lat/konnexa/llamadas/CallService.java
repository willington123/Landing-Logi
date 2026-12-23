package lat.konnexa.llamadas;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.util.Log;
import org.json.JSONObject;

/** While it is on, asks Konnexa for the number the person sent from their computer and dials it with their SIM. */
public class CallService extends Service {
    static volatile String status = "";
    private volatile Thread loop;

    static boolean can(Context c, String permission) {
        return c.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean on(Context c) {
        return !Api.key(c).isEmpty() && Api.prefs(c).getBoolean("on", true);
    }

    /** Starts or stops the service, as the person left it. */
    static void sync(Context c) {
        Intent i = new Intent(c, CallService.class);
        try {
            if (on(c)) c.startForegroundService(i);
            else c.stopService(i);
        } catch (RuntimeException e) { // Android didn't allow it right now: it starts when the app is opened
            Log.w("konnexa", e);
        }
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("wait", "Esperando llamadas", NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, "wait")
                .setSmallIcon(R.drawable.ic_call)
                .setContentTitle("Listo para llamar")
                .setContentText("Las llamadas que envíes desde Konnexa se marcan solas.")
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE))
                .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
        if (!on(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (loop == null) {
            loop = new Thread(this::run, "konnexa");
            loop.start();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        Thread t = loop;
        loop = null;
        if (t != null) t.interrupt();
        status = "";
        super.onDestroy();
    }

    private void run() {
        PowerManager.WakeLock lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "konnexa:llamadas");
        lock.acquire();
        int failed = 0;
        try {
            while (loop == Thread.currentThread()) {
                int wait;
                try {
                    boolean ready = can(this, Manifest.permission.CALL_PHONE);
                    JSONObject d = Api.post(this, new JSONObject().put("do", "next").put("ready", ready));
                    failed = 0;
                    status = ready ? "ok" : "";
                    wait = Math.max(2, Math.min(60, d.optInt("wait", 12)));
                    JSONObject call = d.optJSONObject("call");
                    if (call != null) {
                        String error = dial(call.optString("tel"));
                        report(call.optString("id"), error);
                    }
                } catch (Api.Refused e) {
                    if (e.code == 401) { // disconnected in Konnexa
                        Api.prefs(this).edit().remove("key").remove("user").apply();
                        stopSelf();
                        return;
                    }
                    status = e.getMessage();
                    wait = 30;
                } catch (Exception e) {
                    status = "Sin conexión con Konnexa. Revisa el internet del celular.";
                    wait = Math.min(30, 3 * ++failed);
                }
                Thread.sleep(wait * 1000L);
            }
        } catch (InterruptedException e) {
            // stopped
        } finally {
            lock.release();
        }
    }

    private void report(String id, String error) throws InterruptedException {
        for (int i = 0; i < 3; i++) {
            try {
                Api.post(this, new JSONObject().put("do", "result").put("id", id).put("ok", error == null).put("error", error == null ? "" : error));
                return;
            } catch (Exception e) {
                Thread.sleep(1500);
            }
        }
    }

    /** Dials. Returns why it couldn't, or null. Only plain phone numbers: never codes with * or #. */
    private String dial(String tel) {
        if (!tel.matches("\\d{8,15}")) return "Número no válido.";
        if (!can(this, Manifest.permission.CALL_PHONE)) return "Falta el permiso para llamar en el celular.";
        TelecomManager tm = getSystemService(TelecomManager.class);
        try {
            Bundle extras = new Bundle();
            if (speaker(this) && !headset()) extras.putBoolean(TelecomManager.EXTRA_START_CALL_WITH_SPEAKERPHONE, true);
            if (can(this, Manifest.permission.READ_PHONE_STATE)) {
                if (tm.isInCall()) return "Tu celular está en otra llamada: cuelga y toca «Llamar» otra vez.";
                PhoneAccountHandle sim = sim(this, tm);
                if (sim != null) extras.putParcelable(TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, sim);
            }
            tm.placeCall(Uri.fromParts("tel", "+" + tel, null), extras);
            return null;
        } catch (RuntimeException e) {
            return "Tu celular no dejó marcar.";
        }
    }

    /** Optional, hands free: the phone stays on the desk and the person talks without touching it. */
    static boolean speaker(Context c) {
        return Api.prefs(c).getBoolean("speaker", false);
    }

    /** With headphones for calls connected, the sound goes there. */
    private boolean headset() {
        for (AudioDeviceInfo a : getSystemService(AudioManager.class).getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int t = a.getType();
            if (t == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || t == AudioDeviceInfo.TYPE_WIRED_HEADSET || t == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || t == AudioDeviceInfo.TYPE_USB_HEADSET || t == 26 /* TYPE_BLE_HEADSET */) return true;
        }
        return false;
    }

    /** The SIM chosen in the app; null: the one Android uses by default. */
    static PhoneAccountHandle sim(Context c, TelecomManager tm) {
        SharedPreferences p = Api.prefs(c);
        String chosen = p.getString("sim", "");
        if (chosen.isEmpty()) return null;
        for (PhoneAccountHandle h : tm.getCallCapablePhoneAccounts()) if (h.getId().equals(chosen)) return h;
        return null;
    }
}
