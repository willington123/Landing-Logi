package lat.konnexa.llamadas;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Talks to Konnexa (app/api/public/llamador) and keeps this phone's key. */
final class Api {
    /** The server answered with an error; 401 means this phone was disconnected in Konnexa. */
    static final class Refused extends IOException {
        final int code;

        Refused(int code, String message) {
            super(message);
            this.code = code;
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("konnexa", Context.MODE_PRIVATE);
    }

    static String key(Context c) {
        return prefs(c).getString("key", "");
    }

    static JSONObject post(Context c, JSONObject body) throws IOException {
        HttpURLConnection h = (HttpURLConnection) new URL(c.getString(R.string.server) + "/api/public/llamador").openConnection();
        try {
            h.setInstanceFollowRedirects(false);
            h.setConnectTimeout(10000);
            h.setReadTimeout(15000);
            h.setRequestMethod("POST");
            h.setDoOutput(true);
            h.setRequestProperty("Content-Type", "application/json");
            if (!key(c).isEmpty()) h.setRequestProperty("Authorization", "Bearer " + key(c));
            h.getOutputStream().write(body.toString().getBytes("UTF-8"));
            int code = h.getResponseCode();
            JSONObject d;
            try {
                d = new JSONObject(read(code < 400 ? h.getInputStream() : h.getErrorStream()));
            } catch (org.json.JSONException e) {
                throw new IOException("Konnexa no respondió bien (" + code + ").");
            }
            if (code != 200 || !d.optBoolean("success")) throw new Refused(code, d.optString("error", "Error " + code));
            return d;
        } finally {
            h.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        for (int n; (n = in.read(b)) > 0 && out.size() < 65536; ) out.write(b, 0, n);
        return out.toString("UTF-8");
    }
}
