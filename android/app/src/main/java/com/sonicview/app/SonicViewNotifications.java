package com.sonicview.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class SonicViewNotifications {
    private static final String PREFS_NAME = "sonicview_prefs";
    private static final String KEY_ENABLED = "notifications_enabled";
    private static final String KEY_UPDATES = "notif_updates";
    private static final String KEY_DOWNLOADS = "notif_downloads";
    private static final String KEY_DAILY = "notif_daily_reminder";
    private static final String KEY_LAST_NOTIFIED_VERSION = "last_notified_version";
    private static final String KEY_LAST_DAILY_TS = "last_daily_reminder_ts";

    public static final String CHANNEL_ID = "sonicview_alerts";
    public static final int JOB_ID_UPDATE_CHECK = 4101;
    public static final int JOB_ID_DAILY_REMINDER = 4102;

    private static final int NOTIF_ID_UPDATE = 2001;
    private static final int NOTIF_ID_DAILY = 2002;
    private static final int NOTIF_ID_TEST = 2003;
    private static final int NOTIF_ID_DOWNLOAD_BASE = 2100;

    private static final long TWELVE_HOURS_MS = 12L * 60L * 60L * 1000L;
    private static final long TWO_HOURS_MS = 2L * 60L * 60L * 1000L;
    private static final long TWENTY_FOUR_HOURS_MS = 24L * 60L * 60L * 1000L;
    private static final long FOUR_HOURS_MS = 4L * 60L * 60L * 1000L;
    private static final long TWENTY_HOURS_MS = 20L * 60L * 60L * 1000L;
    private static final String UPDATE_MANIFEST_URL =
        "https://raw.githubusercontent.com/agnish-dev/SonicView/main/public/update.json";

    private SonicViewNotifications() {}

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void createChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "SonicView Alerts",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("App updates, offline downloads, and optional listening reminders");
                channel.setShowBadge(true);
                nm.createNotificationChannel(channel);
            } catch (Throwable ignored) {}
        }
    }

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, false);
    }

    public static boolean isUpdatesEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_UPDATES, true);
    }

    public static boolean isDownloadsEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_DOWNLOADS, true);
    }

    public static boolean isDailyReminderEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_DAILY, false);
    }

    public static void applyPreferencesJson(Context ctx, String json) {
        if (ctx == null || json == null || json.isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(json);
            SharedPreferences.Editor ed = prefs(ctx).edit();
            if (obj.has("notificationsEnabled")) {
                ed.putBoolean(KEY_ENABLED, obj.optBoolean("notificationsEnabled", false));
            }
            if (obj.has("notifUpdates")) {
                ed.putBoolean(KEY_UPDATES, obj.optBoolean("notifUpdates", true));
            }
            if (obj.has("notifDownloads")) {
                ed.putBoolean(KEY_DOWNLOADS, obj.optBoolean("notifDownloads", true));
            }
            if (obj.has("notifDailyReminder")) {
                ed.putBoolean(KEY_DAILY, obj.optBoolean("notifDailyReminder", false));
            }
            ed.apply();
            createChannel(ctx);
            syncJobs(ctx);
        } catch (Throwable ignored) {}
    }

    public static boolean hasRuntimePermission(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true;
        return ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
            == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean areSystemNotificationsEnabled(Context ctx) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.N || nm.areNotificationsEnabled();
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static boolean canPost(Context ctx) {
        return hasRuntimePermission(ctx) && areSystemNotificationsEnabled(ctx);
    }

    public static String getStatusJson(Context ctx) {
        JSONObject obj = new JSONObject();
        try {
            obj.put("enabled", isEnabled(ctx));
            obj.put("updates", isUpdatesEnabled(ctx));
            obj.put("downloads", isDownloadsEnabled(ctx));
            obj.put("dailyReminder", isDailyReminderEnabled(ctx));
            obj.put("permissionGranted", hasRuntimePermission(ctx));
            obj.put("systemEnabled", areSystemNotificationsEnabled(ctx));
        } catch (Throwable ignored) {}
        return obj.toString();
    }

    public static void openSystemNotificationSettings(Context ctx) {
        try {
            Intent intent;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            } else {
                intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.parse("package:" + ctx.getPackageName()));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Throwable ignored) {}
    }

    public static void syncJobs(Context ctx) {
        try {
            JobScheduler scheduler = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;
            ComponentName serviceComponent = new ComponentName(ctx, UpdateCheckJobService.class);

            if (isEnabled(ctx) && isUpdatesEnabled(ctx)) {
                JobInfo.Builder b = new JobInfo.Builder(JOB_ID_UPDATE_CHECK, serviceComponent)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    b.setPeriodic(TWELVE_HOURS_MS, TWO_HOURS_MS);
                } else {
                    b.setPeriodic(TWELVE_HOURS_MS);
                }
                scheduler.schedule(b.build());
            } else {
                scheduler.cancel(JOB_ID_UPDATE_CHECK);
            }

            if (isEnabled(ctx) && isDailyReminderEnabled(ctx)) {
                JobInfo.Builder b = new JobInfo.Builder(JOB_ID_DAILY_REMINDER, serviceComponent)
                    .setPersisted(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    b.setPeriodic(TWENTY_FOUR_HOURS_MS, FOUR_HOURS_MS);
                } else {
                    b.setPeriodic(TWENTY_FOUR_HOURS_MS);
                }
                scheduler.schedule(b.build());
            } else {
                scheduler.cancel(JOB_ID_DAILY_REMINDER);
            }
        } catch (Throwable ignored) {}
    }

    private static PendingIntent buildOpenAppPendingIntent(Context ctx, int reqCode) {
        Intent launch = new Intent(ctx, MainActivity.class);
        launch.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(ctx, reqCode, launch, flags);
    }

    private static boolean postNotification(
        Context ctx,
        int id,
        String title,
        String body,
        int iconRes
    ) {
        if (!canPost(ctx)) return false;
        try {
            createChannel(ctx);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return false;
            Notification n = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setAutoCancel(true)
                .setContentIntent(buildOpenAppPendingIntent(ctx, id))
                .build();
            nm.notify(id, n);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public static void notifyDownloadComplete(Context ctx, String title, String artist) {
        if (ctx == null || !isEnabled(ctx) || !isDownloadsEnabled(ctx)) return;
        String safeTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "Track";
        String body = (artist != null && !artist.trim().isEmpty())
            ? safeTitle + " • " + artist.trim() + " is ready for offline listening."
            : safeTitle + " is ready for offline listening.";
        int id = NOTIF_ID_DOWNLOAD_BASE + (Math.abs(safeTitle.hashCode()) % 500);
        postNotification(
            ctx,
            id,
            "Download complete",
            body,
            android.R.drawable.stat_sys_download_done
        );
    }

    public static void notifyDailyReminder(Context ctx) {
        if (ctx == null || !isEnabled(ctx) || !isDailyReminderEnabled(ctx)) return;
        long now = System.currentTimeMillis();
        long last = prefs(ctx).getLong(KEY_LAST_DAILY_TS, 0L);
        if (last > 0L && (now - last) < TWENTY_HOURS_MS) return;
        boolean posted = postNotification(
            ctx,
            NOTIF_ID_DAILY,
            "Ready for your next track?",
            "Open SonicView to pick up your listening session.",
            android.R.drawable.ic_media_play
        );
        if (posted) {
            prefs(ctx).edit().putLong(KEY_LAST_DAILY_TS, now).apply();
        }
    }

    public static String sendTestNotification(Context ctx) {
        JSONObject out = new JSONObject();
        try {
            if (!hasRuntimePermission(ctx)) {
                out.put("ok", false);
                out.put("reason", "permission_denied");
                return out.toString();
            }
            if (!areSystemNotificationsEnabled(ctx)) {
                out.put("ok", false);
                out.put("reason", "system_disabled");
                return out.toString();
            }
            boolean posted = postNotification(
                ctx,
                NOTIF_ID_TEST,
                "SonicView notifications enabled",
                "Local alerts for updates, downloads, and reminders are working.",
                android.R.drawable.ic_media_play
            );
            out.put("ok", posted);
            out.put("reason", posted ? "sent" : "post_failed");
        } catch (Throwable t) {
            try {
                out.put("ok", false);
                out.put("reason", "error");
            } catch (Throwable ignored) {}
        }
        return out.toString();
    }

    public static void checkForUpdateAndNotify(Context ctx) {
        if (ctx == null || !isEnabled(ctx) || !isUpdatesEnabled(ctx) || !canPost(ctx)) return;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(UPDATE_MANIFEST_URL).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "SonicView-UpdateCheck");
            if (conn.getResponseCode() != 200) return;

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            try (InputStream in = conn.getInputStream()) {
                byte[] buf = new byte[4096];
                int total = 0;
                int n;
                while ((n = in.read(buf)) != -1) {
                    total += n;
                    if (total > 65536) return;
                    baos.write(buf, 0, n);
                }
            }
            JSONObject manifest = new JSONObject(baos.toString(StandardCharsets.UTF_8.name()));
            String latest = manifest.optString("versionName", "").trim();
            if (latest.isEmpty()) {
                latest = manifest.optString("version", "").trim();
            }
            if (latest.isEmpty()) return;

            // Respect optional staged rollout percentage (defaults to 100% if omitted)
            if (manifest.has("rolloutPercent") && !manifest.isNull("rolloutPercent")) {
                double pct = manifest.optDouble("rolloutPercent", 100.0);
                if (!Double.isNaN(pct) && pct < 100.0) {
                    if (pct <= 0.0) return;
                    SharedPreferences sp = prefs(ctx);
                    int bucket = sp.getInt("rollout_bucket", -1);
                    if (bucket < 0 || bucket > 99) {
                        bucket = new java.security.SecureRandom().nextInt(100);
                        sp.edit().putInt("rollout_bucket", bucket).apply();
                    }
                    if (bucket >= pct) return;
                }
            }

            PackageInfo pkg = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            String installed = pkg.versionName != null ? pkg.versionName : "1.2.1";
            if (compareSemver(latest, installed) <= 0) return;

            String lastNotified = prefs(ctx).getString(KEY_LAST_NOTIFIED_VERSION, "");
            if (latest.equalsIgnoreCase(lastNotified)) return;

            String notes = manifest.optString("notes", "Open Settings to view and install the latest release.").trim();
            boolean posted = postNotification(
                ctx,
                NOTIF_ID_UPDATE,
                "SonicView v" + latest + " available",
                notes.isEmpty() ? "Open Settings to install the latest release." : notes,
                android.R.drawable.ic_media_play
            );
            if (posted) {
                prefs(ctx).edit().putString(KEY_LAST_NOTIFIED_VERSION, latest).apply();
            }
        } catch (Throwable ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static int compareSemver(String a, String b) {
        int[] pa = parseSemverParts(a);
        int[] pb = parseSemverParts(b);
        for (int i = 0; i < 3; i++) {
            if (pa[i] != pb[i]) return Integer.compare(pa[i], pb[i]);
        }
        return 0;
    }

    private static int[] parseSemverParts(String raw) {
        int[] out = {0, 0, 0};
        if (raw == null) return out;
        String clean = raw.trim().replaceFirst("^[vV]", "");
        String[] parts = clean.split("\\.");
        for (int i = 0; i < Math.min(3, parts.length); i++) {
            String digits = parts[i].replaceAll("[^0-9].*$", "");
            try {
                out[i] = digits.isEmpty() ? 0 : Integer.parseInt(digits);
            } catch (NumberFormatException ignored) {
                out[i] = 0;
            }
        }
        return out;
    }
}
