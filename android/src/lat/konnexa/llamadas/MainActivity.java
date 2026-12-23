package lat.konnexa.llamadas;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.telecom.PhoneAccountHandle;
import android.telecom.TelecomManager;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.telephony.TelephonyManager;
import android.text.InputType;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/** One screen: type the code, give the permissions, and see that it is ready. */
public class MainActivity extends Activity {
    private LinearLayout box;
    private String shown = "", error = "", code = "";
    private boolean busy;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            draw();
            ui.postDelayed(this, 1000);
        }
    };

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(24), dp(32), dp(24), dp(24));
        ScrollView s = new ScrollView(this);
        s.setBackgroundColor(Color.WHITE);
        s.setFitsSystemWindows(true);
        s.addView(box);
        setContentView(s);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (CallService.on(this)) CallService.sync(this);
        ui.post(tick);
    }

    @Override
    protected void onPause() {
        ui.removeCallbacks(tick);
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int r, String[] p, int[] g) {
        draw();
    }

    private boolean battery() {
        return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName());
    }

    /** Redraws only when something changed, so typing the code isn't interrupted. */
    private void draw() {
        boolean linked = !Api.key(this).isEmpty(), on = CallService.on(this), call = CallService.can(this, Manifest.permission.CALL_PHONE);
        boolean notes = Build.VERSION.SDK_INT < 33 || CallService.can(this, Manifest.permission.POST_NOTIFICATIONS);
        String state = linked + "|" + on + "|" + call + "|" + notes + "|" + battery() + "|" + CallService.status + "|" + error + "|" + busy + "|" + CallService.can(this, Manifest.permission.READ_PHONE_STATE);
        if (state.equals(shown)) return;
        shown = state;
        box.removeAllViews();
        text("Konnexa Llamadas", 24, "#0F172A", true);

        if (!linked) {
            text("Tu celular marca solo los números que envías desde el computador.", 16, "#475569", false);
            text("En el computador abre Konnexa → Llamadas → Conectar mi Android, y escribe aquí el código.", 16, "#475569", false);
            EditText e = new EditText(this);
            e.setInputType(InputType.TYPE_CLASS_PHONE);
            e.setHint("Código de 8 números");
            e.setTextSize(24);
            e.setText(code);
            box.addView(e, space());
            button(busy ? "Conectando…" : "Conectar", "#0B4FD8", v -> pair(e.getText().toString()));
            if (!error.isEmpty()) text(error, 15, "#DC2626", false);
            return;
        }

        text("Conectado con la cuenta de " + Api.prefs(this).getString("user", ""), 16, "#475569", false);
        if (!call) {
            text("Falta el permiso para hacer llamadas.", 18, "#B45309", true);
            button("Permitir llamadas", "#0B4FD8", v -> permissions());
        } else if (!on) {
            text("En pausa", 22, "#B45309", true);
            text("No se marcarán las llamadas que envíes.", 16, "#475569", false);
            button("Volver a activar", "#0B4FD8", v -> turn(true));
        } else {
            boolean ok = CallService.status.equals("ok");
            text(ok ? "✓ Listo para llamar" : CallService.status.isEmpty() ? "Conectando…" : CallService.status, 22, ok ? "#047857" : "#B45309", true);
            text("Toca «Llamar» en el computador y este celular marca solo. Puedes dejar la pantalla apagada.", 16, "#475569", false);
            if (!battery()) {
                text("Para que funcione con la pantalla apagada, deja que la app siga activa.", 16, "#B45309", false);
                button("Permitir pantalla apagada", "#0B4FD8", v -> startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()))));
            }
            CheckBox c = new CheckBox(this);
            c.setText("Poner el altavoz al llamar");
            c.setTextSize(17);
            c.setMinHeight(dp(48));
            c.setChecked(CallService.speaker(this));
            c.setOnCheckedChangeListener((v, yes) -> Api.prefs(this).edit().putBoolean("speaker", yes).apply());
            box.addView(c, space());
            try {
                sims();
            } catch (RuntimeException e) { // choosing the SIM is optional: without it, Android's default one is used
                Log.w("konnexa", e);
            }
            button("Pausar", "#475569", v -> turn(false));
        }
        String crash = Api.prefs(this).getString("crash", "");
        if (!crash.isEmpty()) {
            text("La app se cerró sola la última vez. Envía una captura de esto a soporte:", 14, "#B45309", false);
            text(crash, 11, "#475569", false);
            button("Ocultar", "#475569", v -> {
                Api.prefs(this).edit().remove("crash").apply();
                shown = "";
                draw();
            });
        }
    }

    /** With two SIMs, which one to call with (otherwise Android could ask on every call). */
    private void sims() {
        if (!CallService.can(this, Manifest.permission.READ_PHONE_STATE)) return;
        TelecomManager tm = getSystemService(TelecomManager.class);
        List<PhoneAccountHandle> all = tm.getCallCapablePhoneAccounts();
        if (all.size() < 2) return;
        text("Llamar con:", 16, "#0F172A", true);
        RadioGroup g = new RadioGroup(this);
        PhoneAccountHandle now = CallService.sim(this, tm);
        int n = 0;
        for (PhoneAccountHandle h : all) {
            RadioButton r = new RadioButton(this);
            r.setId(View.generateViewId());
            r.setText(simName(h, ++n));
            r.setTextSize(17);
            r.setMinHeight(dp(48));
            g.addView(r);
            if (h.equals(now)) g.check(r.getId());
            r.setOnClickListener(v -> Api.prefs(this).edit().putString("sim", h.getId()).apply());
        }
        box.addView(g, space());
    }

    /** "SIM 1 · Claro". TelecomManager.getPhoneAccount would need one more permission since Android 12. */
    private String simName(PhoneAccountHandle h, int n) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                SubscriptionInfo s = getSystemService(SubscriptionManager.class).getActiveSubscriptionInfo(getSystemService(TelephonyManager.class).getSubscriptionId(h));
                if (s != null) return "SIM " + (s.getSimSlotIndex() + 1) + " · " + s.getDisplayName();
            }
        } catch (RuntimeException e) {
            Log.w("konnexa", e);
        }
        return "SIM " + n;
    }

    private void turn(boolean on) {
        Api.prefs(this).edit().putBoolean("on", on).apply();
        CallService.sync(this);
        draw();
    }

    private void permissions() {
        // Refused for good: Android no longer asks, so it opens the app's settings.
        if (Api.prefs(this).getBoolean("asked", false) && !shouldShowRequestPermissionRationale(Manifest.permission.CALL_PHONE)) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
            return;
        }
        Api.prefs(this).edit().putBoolean("asked", true).apply();
        List<String> p = new ArrayList<>();
        p.add(Manifest.permission.CALL_PHONE);
        p.add(Manifest.permission.READ_PHONE_STATE);
        if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
        requestPermissions(p.toArray(new String[0]), 1);
    }

    private void pair(String typed) {
        code = typed.replaceAll("\\D", "");
        if (busy) return;
        if (code.length() != 8) {
            error = "El código tiene 8 números.";
            draw();
            return;
        }
        busy = true;
        error = "";
        draw();
        new Thread(() -> {
            String problem = "";
            try {
                JSONObject d = Api.post(this, new JSONObject().put("do", "pair").put("code", code).put("name", Build.MANUFACTURER + " " + Build.MODEL));
                Api.prefs(this).edit().putString("key", d.getString("key")).putString("user", d.optString("user")).putBoolean("on", true).commit();
            } catch (Api.Refused e) {
                problem = e.getMessage();
            } catch (Exception e) {
                problem = "No se pudo conectar. Revisa el internet del celular.";
            }
            String result = problem;
            ui.post(() -> {
                busy = false;
                error = result;
                if (result.isEmpty() && !isDestroyed()) {
                    code = "";
                    CallService.sync(this);
                    permissions();
                }
                draw();
            });
        }).start();
    }

    // ---------- pieces ----------

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private LinearLayout.LayoutParams space() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(16);
        return p;
    }

    private void text(String s, int size, String color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(size);
        t.setTextColor(Color.parseColor(color));
        if (bold) t.setTypeface(null, android.graphics.Typeface.BOLD);
        box.addView(t, space());
    }

    private void button(String s, String color, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setTextSize(18);
        b.setTextColor(Color.WHITE);
        b.setMinHeight(dp(56));
        GradientDrawable g = new GradientDrawable();
        g.setColor(Color.parseColor(color));
        g.setCornerRadius(dp(14));
        b.setBackground(g);
        b.setOnClickListener(l);
        box.addView(b, space());
    }
}
