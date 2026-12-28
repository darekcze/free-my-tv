package io.freemytv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.hardware.display.DisplayManager;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Base64;
import android.util.Log;
import android.view.Display;
import org.json.JSONObject;
import java.io.File;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;

/** Opt-in, outbound-only AIOS presence. No app usage or guest information is transmitted. */
public final class AiosPresenceService extends Service {
    private static final String TAG = "AiosPresence";
    private static final String ENDPOINT = "https://aios.darc.dev/aios/api/devices/tv-presence/";
    private static final String PREFS = "aios_presence";
    private static final int INTERVAL_SECONDS = 60;
    private ScheduledExecutorService executor;

    static void startIfConfigured(Context context) {
        // The Home activity runs in a separate process. Check the filesystem rather than cached preferences.
        if (Secrets.get(context, Secrets.AIOS_ENROLLMENT).isEmpty()
                && !new File(context.getApplicationInfo().dataDir, "shared_prefs/" + PREFS + ".xml").isFile()) return;
        try { context.startForegroundService(new Intent(context, AiosPresenceService.class)); }
        catch (RuntimeException e) { Log.w(TAG, "Presence service start deferred"); }
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("aios_presence", "AIOS device status",
                NotificationManager.IMPORTANCE_LOW));
        Notification n = new Notification.Builder(this, "aios_presence")
                .setSmallIcon(android.R.drawable.stat_notify_sync)
                .setContentTitle("AIOS device status")
                .setContentText("Reporting device connectivity")
                .setOngoing(true).setShowWhen(false).build();
        startForeground(24101, n);
        executor = Executors.newSingleThreadScheduledExecutor();
        executor.scheduleAtFixedRate(this::tickSafely, 0, INTERVAL_SECONDS, TimeUnit.SECONDS);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) { return START_STICKY; }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() {
        if (executor != null) executor.shutdownNow();
        super.onDestroy();
    }

    private void tickSafely() {
        try { tick(); } catch (Exception e) {
            Log.w(TAG, "Presence request deferred (" + e.getClass().getSimpleName() + ")");
        }
    }

    private void tick() throws Exception {
        SharedPreferences prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        String enrollment = Secrets.get(this, Secrets.AIOS_ENROLLMENT);
        String deviceId = prefs.getString("id", "");
        String token = prefs.getString("token", "");
        boolean enrolled = prefs.getBoolean("enrolled", false);
        if (!enrollment.isEmpty() && !enrolled) {
            String[] parts = enrollment.split("\\.", -1);
            if (parts.length != 2 || !parts[0].matches("[0-9a-f-]{36}") || !parts[1].matches("[A-Za-z0-9_-]{43}")) {
                Log.w(TAG, "Invalid enrollment"); return;
            }
            if (!parts[0].equals(deviceId) || token.isEmpty()) {
                deviceId = parts[0];
                byte[] bytes = new byte[32];
                new SecureRandom().nextBytes(bytes);
                token = Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
                if (!prefs.edit().putString("id", deviceId).putString("token", token)
                        .putLong("seq", 0).putBoolean("enrolled", false).commit()) return;
            }
            JSONObject body = new JSONObject().put("deviceToken", token);
            int status = post("enroll", enrollment, body);
            if (status != 200) { Log.w(TAG, "Enrollment HTTP " + status); return; }
            if (!prefs.edit().putBoolean("enrolled", true).commit()) return;
            Secrets.consumeAiosEnrollment(this);
            enrolled = true;
        }
        if (!enrolled || deviceId.isEmpty() || token.isEmpty()) return;
        long sequence = prefs.getLong("seq", 0) + 1;
        if (!prefs.edit().putLong("seq", sequence).commit()) return;
        String version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        JSONObject body = new JSONObject().put("seq", sequence).put("screen", screenState())
                .put("version", version);
        int status = post("heartbeat", deviceId + "." + token, body);
        if (status == 200) Log.i(TAG, "Heartbeat accepted");
        else Log.w(TAG, "Heartbeat HTTP " + status);
    }

    private String screenState() {
        DisplayManager manager = getSystemService(DisplayManager.class);
        Display display = manager == null ? null : manager.getDisplay(Display.DEFAULT_DISPLAY);
        if (display == null) return "unknown";
        switch (display.getState()) {
            case Display.STATE_ON: return "on";
            case Display.STATE_OFF: case Display.STATE_DOZE: case Display.STATE_DOZE_SUSPEND:
                return "standby";
            default: return "unknown";
        }
    }

    private int post(String path, String credential, JSONObject json) throws Exception {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT + path).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(8000);
            connection.setReadTimeout(8000);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Authorization", "Bearer " + credential);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            byte[] payload = json.toString().getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(payload.length);
            try (java.io.OutputStream out = connection.getOutputStream()) { out.write(payload); }
            int code = connection.getResponseCode();
            // Never parse or execute any server response as an instruction.
            InputStream stream = code >= 400 ? connection.getErrorStream() : connection.getInputStream();
            if (stream != null) stream.close();
            return code;
        } finally { connection.disconnect(); }
    }
}
