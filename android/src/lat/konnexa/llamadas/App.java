package lat.konnexa.llamadas;

import android.app.Application;
import android.util.Log;

/** If the app ever closes by itself, it keeps why, to show it on the next opening. */
public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Thread.UncaughtExceptionHandler system = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            try {
                String s = Log.getStackTraceString(e);
                Api.prefs(this).edit().putString("crash", s.substring(0, Math.min(700, s.length()))).commit();
            } finally {
                system.uncaughtException(t, e);
            }
        });
    }
}
