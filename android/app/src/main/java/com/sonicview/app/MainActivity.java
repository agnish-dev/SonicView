package com.sonicview.app;

import android.Manifest;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import okhttp3.ConnectionPool;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final String OFFICIAL_CERT_SHA256 = "5af61e2b5ed99686678cdd1dda15b32034451827b1b4aa8b9d8344d6ece214cb";
    private static final MediaType JSON_MEDIA_TYPE = MediaType.parse("application/json; charset=utf-8");
    private static MainActivity instance;
    private boolean isServiceBound = false;
    private volatile boolean isDownloadingUpdate = false;
    private volatile String pendingVerifiedApkPath = null;
    private final AtomicLong pendingQueueSeq = new AtomicLong(0L);
    private final ExecutorService asyncBridgeExecutor = new ThreadPoolExecutor(
        4,
        10,
        30L,
        TimeUnit.SECONDS,
        new LinkedBlockingQueue<>(128),
        new ThreadPoolExecutor.AbortPolicy()
    );
    private OkHttpClient bridgeHttpClient;
    private ActivityResultLauncher<Intent> ytLoginLauncher;
    private ActivityResultLauncher<Intent> saveBackupLauncher;
    private ActivityResultLauncher<Intent> openBackupLauncher;
    private volatile String pendingSaveBackupRequestId = null;
    private volatile String pendingSaveBackupFileName = null;
    private volatile String pendingSaveBackupContent = null;
    private volatile String pendingOpenBackupRequestId = null;
    private static final int MAX_BACKUP_READ_BYTES = 50 * 1024 * 1024;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private Runnable pendingOfflineDispatchRunnable;

    private final ServiceConnection serviceConnection = new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder service) {
            isServiceBound = true;
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            isServiceBound = false;
        }
    };

    public static MainActivity getInstance() {
        return instance;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;

        // Disable WebView Chrome DevTools remote debugging in release builds
        boolean isDebuggable = (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(isDebuggable);

        bridgeHttpClient = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(12, 5, TimeUnit.MINUTES))
            .pingInterval(15, TimeUnit.SECONDS)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(9, TimeUnit.SECONDS)
            .writeTimeout(9, TimeUnit.SECONDS)
            .callTimeout(11, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();

        ytLoginLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    String json = result.getData().getStringExtra(YtMusicLoginActivity.EXTRA_ACCOUNT_JSON);
                    sendAuthEvent(json != null ? json : "");
                } else {
                    sendAuthEvent("");
                }
            }
        );

        saveBackupLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                final String reqId = pendingSaveBackupRequestId;
                final String fallbackName = pendingSaveBackupFileName;
                final String content = pendingSaveBackupContent;
                pendingSaveBackupRequestId = null;
                pendingSaveBackupFileName = null;
                pendingSaveBackupContent = null;
                if (reqId == null) return;

                if (result.getResultCode() != RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    sendBackupResult(reqId, false, true, "Save cancelled.", null, null, null, null);
                    return;
                }
                final Uri uri = result.getData().getData();
                submitAsyncBridgeTask(reqId, () -> {
                    try {
                        byte[] bytes = (content != null ? content : "{}").getBytes(StandardCharsets.UTF_8);
                        try (OutputStream os = getContentResolver().openOutputStream(uri, "wt")) {
                            if (os == null) throw new IOException("Could not open destination file for writing.");
                            os.write(bytes);
                            os.flush();
                        }
                        String resolvedName = queryDisplayName(uri, fallbackName != null ? fallbackName : "SonicView_Backup.json");
                        JSONObject out = new JSONObject();
                        out.put("ok", true);
                        out.put("fileName", resolvedName);
                        out.put("location", resolvedName);
                        out.put("uri", uri.toString());
                        out.put("savedVia", "saf");
                        out.put("bytes", bytes.length);
                        sendAsyncBridgeResult(reqId, out.toString());
                    } catch (Exception e) {
                        sendBackupResult(reqId, false, false, e.getMessage() != null ? e.getMessage() : "Failed to save backup file.", null, null, null, null);
                    }
                });
            }
        );

        openBackupLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                final String reqId = pendingOpenBackupRequestId;
                pendingOpenBackupRequestId = null;
                if (reqId == null) return;

                if (result.getResultCode() != RESULT_OK || result.getData() == null || result.getData().getData() == null) {
                    sendBackupResult(reqId, false, true, "File selection cancelled.", null, null, null, null);
                    return;
                }
                final Uri uri = result.getData().getData();
                submitAsyncBridgeTask(reqId, () -> {
                    try {
                        String fileName = queryDisplayName(uri, "SonicView_Backup.json");
                        String text = readUriUtf8Bounded(uri, MAX_BACKUP_READ_BYTES);
                        JSONObject out = new JSONObject();
                        out.put("ok", true);
                        out.put("fileName", fileName);
                        out.put("content", text);
                        sendAsyncBridgeResult(reqId, out.toString());
                    } catch (Exception e) {
                        sendBackupResult(reqId, false, false, e.getMessage() != null ? e.getMessage() : "Failed to read backup file.", null, null, null, null);
                    }
                });
            }
        );

        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setAllowFileAccessFromFileURLs(false);
            settings.setAllowUniversalAccessFromFileURLs(false);
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

            // Expose SonicView Native Media3 Engine to JavaScript
            webView.addJavascriptInterface(new AudioBridge(), "AndroidAudio");
        }

        // Request notification permission on Android 13+ so media controls display properly
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            try {
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
                }
            } catch (Exception ignored) {}
        }

        // Bind cleanly without triggering Android's 5-second startForegroundService timeout while idle
        SonicViewNotifications.createChannel(this);
        SonicViewNotifications.syncJobs(this);
        bindPlaybackService();
        registerConnectivityMonitor();

        // Intercept Android hardware / gesture Back button so tabs, modals, and player step back cleanly
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "(function(){ return typeof window.handleSonicViewBack === 'function' ? window.handleSonicViewBack(false) : false; })()",
                        result -> {
                            if ("true".equals(result)) {
                                return;
                            }
                            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                            if (service != null && service.isActiveEngine()) {
                                moveTaskToBack(true);
                                return;
                            }
                            setEnabled(false);
                            getOnBackPressedDispatcher().onBackPressed();
                            setEnabled(true);
                        }
                    );
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    public void bindPlaybackService() {
        try {
            Intent serviceIntent = new Intent(this, SonicViewPlaybackService.class);
            bindService(serviceIntent, serviceConnection, Context.BIND_AUTO_CREATE);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public void startPlaybackService() {
        try {
            Intent serviceIntent = new Intent(this, SonicViewPlaybackService.class);
            startService(serviceIntent);
            if (!isServiceBound) {
                bindService(serviceIntent, serviceConnection, Context.BIND_AUTO_CREATE);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public void sendWebviewEvent(String eventName) {
        runOnUiThread(() -> {
            try {
                if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                    String safeEvent = JSONObject.quote(eventName != null ? eventName : "");
                    bridge.getWebView().evaluateJavascript(
                        "if (window.onNativeAudioEvent) { window.onNativeAudioEvent(" + safeEvent + "); }",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    public void sendUpdateEvent(JSONObject payload) {
        runOnUiThread(() -> {
            try {
                if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                    String safeJson = payload != null ? payload.toString() : "{}";
                    bridge.getWebView().evaluateJavascript(
                        "if (window.onNativeUpdateEvent) { window.onNativeUpdateEvent(" + safeJson + "); }",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    public void sendAuthEvent(String accountJson) {
        runOnUiThread(() -> {
            try {
                if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                    String safeStr = JSONObject.quote(accountJson != null ? accountJson : "");
                    bridge.getWebView().evaluateJavascript(
                        "if (window.onNativeAuthEvent) { window.onNativeAuthEvent(" + safeStr + "); }",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    public boolean isNetworkConnected() {
        try {
            ConnectivityManager cm = connectivityManager != null
                ? connectivityManager
                : (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            if (caps == null) return false;
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
                    || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN));
        } catch (Throwable ignored) {
            return true;
        }
    }

    public boolean isUnmeteredWifiConnected() {
        try {
            ConnectivityManager cm = connectivityManager != null
                ? connectivityManager
                : (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            if (caps == null) return false;
            return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                && !cm.isActiveNetworkMetered();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void dispatchConnectivityToWebView(boolean online) {
        runOnUiThread(() -> {
            try {
                if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('sonicview_connectivity_change',{detail:{online:" + online + "}}));",
                        null
                    );
                }
            } catch (Throwable ignored) {}
        });
    }

    private void scheduleConnectivitySync() {
        mainHandler.post(() -> {
            if (pendingOfflineDispatchRunnable != null) {
                mainHandler.removeCallbacks(pendingOfflineDispatchRunnable);
                pendingOfflineDispatchRunnable = null;
            }
            if (isNetworkConnected()) {
                dispatchConnectivityToWebView(true);
            } else {
                // Brief debounce avoids false offline flicker during Wi-Fi <-> Cellular handoffs
                pendingOfflineDispatchRunnable = () -> {
                    pendingOfflineDispatchRunnable = null;
                    dispatchConnectivityToWebView(isNetworkConnected());
                };
                mainHandler.postDelayed(pendingOfflineDispatchRunnable, 350);
            }
        });
    }

    private void registerConnectivityMonitor() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            networkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    scheduleConnectivitySync();
                }

                @Override
                public void onLost(Network network) {
                    scheduleConnectivitySync();
                }

                @Override
                public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
                    scheduleConnectivitySync();
                }
            };
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {}
    }

    private static String sanitizeBackupFileName(String rawName) {
        String name = rawName != null ? rawName.trim() : "";
        name = name.replace('\\', '_').replace('/', '_').replaceAll("[^a-zA-Z0-9._-]", "_");
        while (name.contains("..")) {
            name = name.replace("..", "_");
        }
        if (name.isEmpty() || name.equals(".") || name.equals(".json")) {
            name = "SonicView_Backup.json";
        }
        if (!name.toLowerCase(Locale.US).endsWith(".json")) {
            name = name + ".json";
        }
        if (name.length() > 100) {
            name = name.substring(0, 95) + ".json";
        }
        return name;
    }

    private String queryDisplayName(Uri uri, String fallback) {
        if (uri == null) return fallback;
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String n = cursor.getString(idx);
                    if (n != null && !n.trim().isEmpty()) return n.trim();
                }
            }
        } catch (Exception ignored) {}
        return fallback;
    }

    private String readUriUtf8Bounded(Uri uri, int maxBytes) throws IOException {
        try (InputStream is = getContentResolver().openInputStream(uri);
             ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            if (is == null) throw new IOException("Could not open selected file.");
            byte[] buf = new byte[16384];
            int read;
            int total = 0;
            while ((read = is.read(buf)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IOException("Backup file is too large (max 50 MB).");
                }
                baos.write(buf, 0, read);
            }
            return new String(baos.toByteArray(), StandardCharsets.UTF_8);
        }
    }

    private void sendBackupResult(String requestId, boolean ok, boolean cancelled, String error,
                                  String fileName, String location, String uri, String savedVia) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("ok", ok);
            if (cancelled) obj.put("cancelled", true);
            if (error != null) obj.put("error", error);
            if (fileName != null) obj.put("fileName", fileName);
            if (location != null) obj.put("location", location);
            if (uri != null) obj.put("uri", uri);
            if (savedVia != null) obj.put("savedVia", savedVia);
            sendAsyncBridgeResult(requestId, obj.toString());
        } catch (Exception ignored) {}
    }

    private void launchSaveBackupDocumentPicker(String requestId, String safeName, String jsonContent) {
        runOnUiThread(() -> {
            try {
                if (saveBackupLauncher == null) {
                    sendBackupResult(requestId, false, false, "File saver is unavailable.", null, null, null, null);
                    return;
                }
                if (pendingSaveBackupRequestId != null && !pendingSaveBackupRequestId.equals(requestId)) {
                    sendBackupResult(pendingSaveBackupRequestId, false, true, "Superseded by a new save request.", null, null, null, null);
                }
                pendingSaveBackupRequestId = requestId;
                pendingSaveBackupFileName = safeName;
                pendingSaveBackupContent = jsonContent != null ? jsonContent : "{}";

                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/json");
                intent.putExtra(Intent.EXTRA_TITLE, safeName);
                saveBackupLauncher.launch(intent);
            } catch (Exception e) {
                pendingSaveBackupRequestId = null;
                pendingSaveBackupFileName = null;
                pendingSaveBackupContent = null;
                sendBackupResult(requestId, false, false, e.getMessage() != null ? e.getMessage() : "Could not open Save dialog.", null, null, null, null);
            }
        });
    }

    public void sendAsyncBridgeResult(String requestId, String payloadJson) {
        runOnUiThread(() -> {
            try {
                if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                    String safeId = JSONObject.quote(requestId != null ? requestId : "");
                    String safePayload = JSONObject.quote(payloadJson != null ? payloadJson : "{}");
                    bridge.getWebView().evaluateJavascript(
                        "if (window.onNativeAsyncResult) { window.onNativeAsyncResult(" + safeId + ", " + safePayload + "); }",
                        null
                    );
                }
            } catch (Exception ignored) {}
        });
    }

    private void submitAsyncBridgeTask(String requestId, Runnable task) {
        try {
            asyncBridgeExecutor.execute(task);
        } catch (RejectedExecutionException rex) {
            try {
                JSONObject wrapper = new JSONObject();
                wrapper.put("ok", false);
                wrapper.put("status", 503);
                wrapper.put("error", "Native bridge overloaded, please retry.");
                sendAsyncBridgeResult(requestId, wrapper.toString());
            } catch (Exception ignored) {}
        }
    }

    private void emitUpdateState(String state, int progress, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("state", state);
            if (progress >= 0) obj.put("progress", progress);
            if (message != null) obj.put("message", message);
            sendUpdateEvent(obj);
        } catch (Exception ignored) {}
    }

    private static boolean isAllowedBridgeHttpUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL u = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() != null ? u.getHost().toLowerCase(Locale.US) : "";
            return "music.youtube.com".equals(host)
                || "www.youtube.com".equals(host)
                || "youtubei.googleapis.com".equals(host)
                || host.endsWith(".googlevideo.com")
                || "suggestqueries.google.com".equals(host)
                || "lrclib.net".equals(host)
                || "lyricsplus.binimum.org".equals(host)
                || "lyrics-api.boidu.dev".equals(host)
                || "lyrics.kugou.com".equals(host)
                || "music.163.com".equals(host)
                || "api.github.com".equals(host)
                || "raw.githubusercontent.com".equals(host);
        } catch (Exception e) {
            return false;
        }
    }

    private static String fileSha256Hex(File file) {
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                md.update(buf, 0, n);
            }
            byte[] digest = md.digest();
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static String readBoundedResponse(ResponseBody body, int maxBytes) throws IOException {
        if (body == null) return "";
        long cl = body.contentLength();
        if (cl > maxBytes) {
            throw new IOException("Bridge HTTP response exceeds size cap");
        }
        try (InputStream in = body.byteStream()) {
            ByteArrayOutputStream baos = new ByteArrayOutputStream(cl > 0 && cl <= 65536 ? (int) cl : 8192);
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > maxBytes) {
                    throw new IOException("Bridge HTTP response exceeded cap");
                }
                baos.write(buf, 0, n);
            }
            return baos.toString(StandardCharsets.UTF_8.name());
        }
    }

    private static boolean isAllowedGithubUpdateUrl(String rawUrl, boolean requireRepoPrefix) {
        if (rawUrl == null || rawUrl.isEmpty()) return false;
        try {
            URL u = new URL(rawUrl);
            if (!"https".equalsIgnoreCase(u.getProtocol())) return false;
            String host = u.getHost() != null ? u.getHost().toLowerCase(Locale.US) : "";
            if (requireRepoPrefix) {
                String path = u.getPath() != null ? u.getPath() : "";
                return "github.com".equals(host)
                    && path.startsWith("/agnish-dev/SonicView/releases/")
                    && !path.contains("..");
            }
            return "github.com".equals(host)
                || "objects.githubusercontent.com".equals(host)
                || "release-assets.githubusercontent.com".equals(host)
                || host.endsWith(".githubusercontent.com");
        } catch (Exception e) {
            return false;
        }
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private boolean verifyDownloadedApkSignature(String apkPath) {
        try {
            PackageManager pm = getPackageManager();
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES
                : PackageManager.GET_SIGNATURES;

            PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkPath, flags);
            if (archiveInfo == null || !"com.sonicview.app".equals(archiveInfo.packageName)) {
                return false;
            }

            Signature[] apkSigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && archiveInfo.signingInfo != null) {
                apkSigs = archiveInfo.signingInfo.getApkContentsSigners();
            } else {
                apkSigs = archiveInfo.signatures;
            }
            if (apkSigs == null || apkSigs.length == 0) return false;

            String downloadedCertHex = sha256Hex(apkSigs[0].toByteArray());
            if (downloadedCertHex == null
                || !MessageDigest.isEqual(
                    OFFICIAL_CERT_SHA256.toLowerCase(Locale.US).getBytes(java.nio.charset.StandardCharsets.UTF_8),
                    downloadedCertHex.toLowerCase(Locale.US).getBytes(java.nio.charset.StandardCharsets.UTF_8)
                )) {
                return false;
            }

            // Also verify downloaded signer matches currently running app certificate
            PackageInfo currentInfo = pm.getPackageInfo(getPackageName(), flags);
            Signature[] curSigs = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && currentInfo.signingInfo != null)
                ? currentInfo.signingInfo.getApkContentsSigners()
                : currentInfo.signatures;
            if (curSigs == null || curSigs.length == 0) return false;

            String currentCertHex = sha256Hex(curSigs[0].toByteArray());
            return currentCertHex != null && MessageDigest.isEqual(
                downloadedCertHex.toLowerCase(Locale.US).getBytes(java.nio.charset.StandardCharsets.UTF_8),
                currentCertHex.toLowerCase(Locale.US).getBytes(java.nio.charset.StandardCharsets.UTF_8)
            );
        } catch (Exception e) {
            return false;
        }
    }

    private void launchApkInstaller(File apkFile) {
        if (apkFile == null || !apkFile.exists()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            pendingVerifiedApkPath = apkFile.getAbsolutePath();
            emitUpdateState("permission_needed", 100, "Allow SonicView to install verified updates, then press Back.");
            runOnUiThread(() -> {
                try {
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                    );
                    startActivity(permIntent);
                } catch (Exception e) {
                    emitUpdateState("error", -1, "Please enable 'Install unknown apps' for SonicView in Android Settings.");
                }
            });
            return;
        }

        pendingVerifiedApkPath = null;
        emitUpdateState("installing", 100, "Launching Android update installer...");
        runOnUiThread(() -> {
            try {
                Uri contentUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(installIntent);
            } catch (Exception e) {
                emitUpdateState("error", -1, "Could not launch package installer.");
            }
        });
    }

    public class AudioBridge {
        @JavascriptInterface
        public boolean isNative() {
            return true;
        }

        @JavascriptInterface
        public void playVideo(String videoId, String quality, String title, String artist, String art) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.resolveAndPlayVideo(videoId, quality, title, artist, art);
                    } else {
                        startPlaybackService();
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().postDelayed(() -> {
                                SonicViewPlaybackService s = SonicViewPlaybackService.getInstance();
                                if (s != null) s.resolveAndPlayVideo(videoId, quality, title, artist, art);
                            }, 250);
                        }
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }

        @JavascriptInterface
        public void setNextTrack(String videoId, String quality, String title, String artist, String art) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.setNextTrackInfo(videoId, quality, title, artist, art);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setQueue(String queueJson, int startIndex) {
            final long myQueueSeq = pendingQueueSeq.incrementAndGet();
            runOnUiThread(() -> {
                try {
                    if (pendingQueueSeq.get() != myQueueSeq) return;
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.setQueue(queueJson, startIndex);
                    } else {
                        startPlaybackService();
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().postDelayed(() -> {
                                if (pendingQueueSeq.get() != myQueueSeq) return;
                                SonicViewPlaybackService s = SonicViewPlaybackService.getInstance();
                                if (s != null) s.setQueue(queueJson, startIndex);
                            }, 250);
                        }
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setRepeatMode(String mode) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.setRepeatMode(mode);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void setPlaybackFlags(boolean shuffleEnabled, boolean endOfTrackStop) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.setPlaybackFlags(shuffleEnabled, endOfTrackStop);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void play(String url, String title, String artist, String art) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.playTrack(url, title, artist, art);
                    } else {
                        startPlaybackService();
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().postDelayed(() -> {
                                SonicViewPlaybackService s = SonicViewPlaybackService.getInstance();
                                if (s != null) s.playTrack(url, title, artist, art);
                            }, 250);
                        }
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }

        @JavascriptInterface
        public void setEqualizerConfig(String configJson) {
            try {
                if (configJson != null && !configJson.isEmpty()) {
                    getSharedPreferences("sonicview_native_client_cfg", MODE_PRIVATE)
                        .edit()
                        .putString("last_eq_config_json", configJson)
                        .apply();
                }
            } catch (Exception ignored) {}
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.applyEqualizerConfig(configJson);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void httpRequestAsync(String requestId, String method, String url, String headersJson, String bodyStr) {
            submitAsyncBridgeTask(requestId, () -> {
                JSONObject wrapper = new JSONObject();
                try {
                    if (!isAllowedBridgeHttpUrl(url)) {
                        wrapper.put("ok", false);
                        wrapper.put("status", 403);
                        wrapper.put("error", "Blocked host");
                        sendAsyncBridgeResult(requestId, wrapper.toString());
                        return;
                    }
                    String upperMethod = (method != null && !method.trim().isEmpty())
                        ? method.trim().toUpperCase(Locale.US)
                        : "GET";
                    Request.Builder rb = new Request.Builder().url(url);

                    String contentType = "application/json; charset=utf-8";
                    if (headersJson != null && !headersJson.trim().isEmpty()) {
                        JSONObject hObj = new JSONObject(headersJson);
                        Iterator<String> keys = hObj.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            String v = hObj.optString(k, "");
                            if (!k.isEmpty() && !v.isEmpty()) {
                                if ("Content-Type".equalsIgnoreCase(k)) contentType = v;
                                rb.header(k, v);
                            }
                        }
                    }

                    URL parsed = new URL(url);
                    String host = parsed.getHost() != null ? parsed.getHost().toLowerCase(Locale.US) : "";
                    String path = parsed.getPath() != null ? parsed.getPath() : "";
                    if ("music.youtube.com".equals(host)) {
                        rb.header("Origin", "https://music.youtube.com");
                        rb.header("Referer", "https://music.youtube.com/");
                        // Keep public catalog search anonymous so signed-in history or Restricted Mode never hides explicit/official studio tracks
                        if (!path.startsWith("/youtubei/v1/search")) {
                            String cookie = YtAccountManager.getInstance(getApplicationContext()).getStoredCookie();
                            if (cookie != null) {
                                String auth = YtAccountManager.computeSapisidHash(cookie, "https://music.youtube.com");
                                if (auth != null) {
                                    rb.header("Cookie", cookie);
                                    rb.header("Authorization", auth);
                                    rb.header("X-Origin", "https://music.youtube.com");
                                }
                            }
                        }
                    }

                    if ("POST".equals(upperMethod) || "PUT".equals(upperMethod) || "PATCH".equals(upperMethod)) {
                        MediaType mt = MediaType.parse(contentType);
                        rb.method(upperMethod, RequestBody.create(bodyStr != null ? bodyStr : "", mt != null ? mt : JSON_MEDIA_TYPE));
                    } else {
                        rb.method(upperMethod, null);
                    }

                    try (Response resp = bridgeHttpClient.newCall(rb.build()).execute()) {
                        int code = resp.code();
                        String respBody = readBoundedResponse(resp.body(), 6 * 1024 * 1024);
                        wrapper.put("ok", resp.isSuccessful());
                        wrapper.put("status", code);
                        wrapper.put("body", respBody);
                    }
                } catch (Throwable t) {
                    try {
                        wrapper.put("ok", false);
                        wrapper.put("status", 0);
                        wrapper.put("error", t.getMessage() != null ? t.getMessage() : "HTTP error");
                    } catch (Exception ignored) {}
                }
                sendAsyncBridgeResult(requestId, wrapper.toString());
            });
        }

        @JavascriptInterface
        public void updateClientConfig(String configJson) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.applyRemoteClientConfig(configJson);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void startNativeGoogleLogin() {
            runOnUiThread(() -> {
                try {
                    if (ytLoginLauncher != null) {
                        Intent intent = new Intent(MainActivity.this, YtMusicLoginActivity.class);
                        ytLoginLauncher.launch(intent);
                    }
                } catch (Exception ignored) {
                    sendAuthEvent("");
                }
            });
        }

        @JavascriptInterface
        public String getNativeGoogleAccount() {
            try {
                return YtAccountManager.getInstance(getApplicationContext()).getStoredProfileJson();
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void signOutNativeGoogle() {
            try {
                YtAccountManager.getInstance(getApplicationContext()).signOut();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void fetchNativeUserPlaylistsAsync(String requestId) {
            submitAsyncBridgeTask(requestId, () -> {
                JSONObject wrapper = new JSONObject();
                try {
                    JSONArray playlists = YtAccountManager.getInstance(getApplicationContext()).fetchUserPlaylists();
                    wrapper.put("ok", true);
                    wrapper.put("data", playlists);
                } catch (Throwable t) {
                    try {
                        wrapper.put("ok", false);
                        wrapper.put("error", t.getMessage() != null ? t.getMessage() : "Failed to load playlists");
                    } catch (Exception ignored) {}
                }
                sendAsyncBridgeResult(requestId, wrapper.toString());
            });
        }

        @JavascriptInterface
        public void fetchNativePlaylistTracksAsync(String requestId, String playlistId) {
            submitAsyncBridgeTask(requestId, () -> {
                JSONObject wrapper = new JSONObject();
                try {
                    JSONArray tracks = YtAccountManager.getInstance(getApplicationContext()).fetchPlaylistTracks(playlistId);
                    wrapper.put("ok", true);
                    wrapper.put("data", tracks);
                } catch (Throwable t) {
                    try {
                        wrapper.put("ok", false);
                        wrapper.put("error", t.getMessage() != null ? t.getMessage() : "Failed to load playlist tracks");
                    } catch (Exception ignored) {}
                }
                sendAsyncBridgeResult(requestId, wrapper.toString());
            });
        }

        @JavascriptInterface
        public void downloadOfflineTrackAsync(String requestId, String videoId, String quality, String title, String artist, String art) {
            submitAsyncBridgeTask(requestId, () -> {
                JSONObject result = new JSONObject();
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service == null) {
                        runOnUiThread(MainActivity.this::startPlaybackService);
                        for (int i = 0; i < 10 && service == null; i++) {
                            Thread.sleep(100);
                            service = SonicViewPlaybackService.getInstance();
                        }
                    }
                    if (service == null) {
                        result.put("ok", false);
                        result.put("error", "Audio service unavailable");
                    } else {
                        result = service.downloadTrackOfflineNative(videoId, quality, title, artist, art);
                    }
                } catch (Throwable t) {
                    try {
                        result.put("ok", false);
                        result.put("error", t.getMessage() != null ? t.getMessage() : "Offline download failed");
                    } catch (Exception ignored) {}
                }
                sendAsyncBridgeResult(requestId, result.toString());
            });
        }

        @JavascriptInterface
        public void resolveVideoStreamAsync(String requestId, String videoId) {
            resolveVideoStreamWithQualityAsync(requestId, videoId, 720);
        }

        @JavascriptInterface
        public void resolveVideoStreamWithQualityAsync(String requestId, String videoId, int preferredHeight) {
            submitAsyncBridgeTask(requestId, () -> {
                JSONObject result = new JSONObject();
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service == null) {
                        runOnUiThread(MainActivity.this::startPlaybackService);
                        for (int i = 0; i < 10 && service == null; i++) {
                            Thread.sleep(100);
                            service = SonicViewPlaybackService.getInstance();
                        }
                    }
                    if (service == null) {
                        result.put("ok", false);
                        result.put("error", "Playback service unavailable");
                    } else {
                        result = service.resolveVideoStreamsNative(videoId, preferredHeight);
                    }
                } catch (Throwable t) {
                    try {
                        result.put("ok", false);
                        result.put("error", t.getMessage() != null ? t.getMessage() : "Video resolution failed");
                    } catch (Exception ignored) {}
                }
                sendAsyncBridgeResult(requestId, result.toString());
            });
        }

        @JavascriptInterface
        public int getOfflineDownloadProgress(String videoId) {
            try {
                SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                return service != null ? service.getOfflineDownloadProgress(videoId) : -1;
            } catch (Throwable ignored) {
                return -1;
            }
        }

        @JavascriptInterface
        public boolean hasOfflineTrack(String videoId) {
            try {
                SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                if (service != null) return service.hasOfflineTrackNative(videoId);
                String safeId = videoId != null ? videoId.replaceAll("[^a-zA-Z0-9._-]", "_") : "track";
                File f = new File(new File(getFilesDir(), "offline_audio"), safeId + ".m4a");
                return f.exists() && f.isFile() && f.length() >= 16384L;
            } catch (Throwable ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean isNetworkAvailable() {
            return isNetworkConnected();
        }

        @JavascriptInterface
        public boolean isWifiConnected() {
            return isUnmeteredWifiConnected();
        }

        @JavascriptInterface
        public void setDownloadWifiOnly(boolean wifiOnly) {
            try {
                getSharedPreferences("sonicview_native_client_cfg", MODE_PRIVATE)
                    .edit()
                    .putBoolean("download_wifi_only", wifiOnly)
                    .apply();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setNotificationPreferences(String prefsJson) {
            SonicViewNotifications.applyPreferencesJson(getApplicationContext(), prefsJson);
        }

        @JavascriptInterface
        public String getNotificationStatus() {
            return SonicViewNotifications.getStatusJson(getApplicationContext());
        }

        @JavascriptInterface
        public void requestNotificationPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    try {
                        if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.POST_NOTIFICATIONS)
                                != PackageManager.PERMISSION_GRANTED) {
                            ActivityCompat.requestPermissions(
                                MainActivity.this,
                                new String[]{Manifest.permission.POST_NOTIFICATIONS},
                                101
                            );
                        }
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> SonicViewNotifications.openSystemNotificationSettings(MainActivity.this));
        }

        @JavascriptInterface
        public String sendTestNotification() {
            return SonicViewNotifications.sendTestNotification(getApplicationContext());
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null) return;
            String trimmed = url.trim();
            if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) return;
            try {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(trimmed));
                browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(browserIntent);
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public boolean deleteOfflineTrack(String videoId) {
            try {
                SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                if (service != null) {
                    return service.deleteOfflineTrackNative(videoId);
                }
                String safeId = videoId != null ? videoId.replaceAll("[^a-zA-Z0-9._-]", "_") : "track";
                File f1 = new File(new File(getFilesDir(), "offline_audio"), safeId + ".m4a");
                File f2 = new File(new File(getFilesDir(), "offline_art"), safeId + ".jpg");
                boolean d1 = f1.exists() && f1.delete();
                if (f2.exists()) f2.delete();
                return d1;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void queueNext(String url, String title, String artist, String art) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.queueNextTrack(url, title, artist, art);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void pause() {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.pauseAudio();
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void resume() {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.resumeAudio();
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void seekTo(int positionMs) {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.seekToAudio(positionMs);
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void stop() {
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.stopAudio();
                    }
                } catch (Exception ignored) {}
            });
        }

        // Thread-safe getters read volatile main-thread-synced cache (prevents Media3 wrong-thread crash)
        @JavascriptInterface
        public long getCurrentPosition() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null ? service.getCachedPositionMs() : 0;
        }

        @JavascriptInterface
        public long getDuration() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null ? service.getCachedDurationMs() : 0;
        }

        @JavascriptInterface
        public boolean isPlaying() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null && service.isCachedPlaying();
        }

        @JavascriptInterface
        public boolean isBuffering() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null && service.isCachedBuffering();
        }

        @JavascriptInterface
        public String getDebugStatus() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null ? service.getDebugStatus() : "ServiceNotBound";
        }

        @JavascriptInterface
        public String getActiveStateJson() {
            SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
            return service != null ? service.getActiveStateJson() : "{}";
        }

        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(() -> {
                try {
                    if (bridge != null && bridge.getWebView() != null) {
                        WebView webView = bridge.getWebView();
                        webView.requestFocus();
                        InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                        if (imm != null) {
                            imm.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT);
                        }
                    }
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public float getSystemVolume() {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return 1.0f;
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                if (max <= 0) return 1.0f;
                int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                return Math.max(0.0f, Math.min(1.0f, cur / (float) max));
            } catch (Exception e) {
                return 1.0f;
            }
        }

        @JavascriptInterface
        public void setSystemVolume(float volume01) {
            try {
                AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;
                int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                if (max <= 0) return;
                float clamped = Math.max(0.0f, Math.min(1.0f, volume01));
                int target = Math.round(clamped * max);
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public long getStreamCacheLimitMb() {
            return SonicViewPlaybackService.getStreamCacheLimitMb(MainActivity.this);
        }

        @JavascriptInterface
        public void setStreamCacheLimitMb(long limitMb) {
            SonicViewPlaybackService.setStreamCacheLimitMb(MainActivity.this, limitMb);
        }

        @JavascriptInterface
        public long getStreamCacheUsageBytes() {
            return SonicViewPlaybackService.getStreamCacheUsageBytes(MainActivity.this);
        }

        @JavascriptInterface
        public void clearStreamCache() {
            SonicViewPlaybackService.clearStreamCache(MainActivity.this);
        }

        @JavascriptInterface
        public void saveBackupJsonAsync(String requestId, String fileName, String jsonContent) {
            final String safeName = sanitizeBackupFileName(fileName);
            final String safeContent = jsonContent != null ? jsonContent : "{}";
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                submitAsyncBridgeTask(requestId, () -> {
                    ContentResolver resolver = getContentResolver();
                    Uri insertedUri = null;
                    try {
                        byte[] bytes = safeContent.getBytes(StandardCharsets.UTF_8);
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                        values.put(MediaStore.Downloads.IS_PENDING, 1);

                        insertedUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (insertedUri == null) {
                            throw new IOException("MediaStore returned null URI.");
                        }
                        try (OutputStream os = resolver.openOutputStream(insertedUri, "wt")) {
                            if (os == null) throw new IOException("Could not open Downloads stream.");
                            os.write(bytes);
                            os.flush();
                        }
                        ContentValues doneValues = new ContentValues();
                        doneValues.put(MediaStore.Downloads.IS_PENDING, 0);
                        resolver.update(insertedUri, doneValues, null, null);

                        String finalName = queryDisplayName(insertedUri, safeName);
                        JSONObject out = new JSONObject();
                        out.put("ok", true);
                        out.put("fileName", finalName);
                        out.put("location", "Downloads/" + finalName);
                        out.put("uri", insertedUri.toString());
                        out.put("savedVia", "mediastore");
                        out.put("bytes", bytes.length);
                        sendAsyncBridgeResult(requestId, out.toString());
                    } catch (Exception mediaStoreErr) {
                        if (insertedUri != null) {
                            try { resolver.delete(insertedUri, null, null); } catch (Exception ignored) {}
                        }
                        // Fallback cleanly to Android system Save-As dialog
                        launchSaveBackupDocumentPicker(requestId, safeName, safeContent);
                    }
                });
            } else {
                launchSaveBackupDocumentPicker(requestId, safeName, safeContent);
            }
        }

        @JavascriptInterface
        public void openBackupJsonAsync(String requestId) {
            runOnUiThread(() -> {
                try {
                    if (openBackupLauncher == null) {
                        sendBackupResult(requestId, false, false, "File picker is unavailable.", null, null, null, null);
                        return;
                    }
                    if (pendingOpenBackupRequestId != null && !pendingOpenBackupRequestId.equals(requestId)) {
                        sendBackupResult(pendingOpenBackupRequestId, false, true, "Superseded by a new file picker request.", null, null, null, null);
                    }
                    pendingOpenBackupRequestId = requestId;

                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                        "application/json",
                        "text/json",
                        "text/plain",
                        "application/octet-stream"
                    });
                    openBackupLauncher.launch(intent);
                } catch (Exception e) {
                    pendingOpenBackupRequestId = null;
                    sendBackupResult(requestId, false, false, e.getMessage() != null ? e.getMessage() : "Could not open file picker.", null, null, null, null);
                }
            });
        }

        @JavascriptInterface
        public boolean shareBackupJson(String fileName, String jsonContent) {
            final String safeName = sanitizeBackupFileName(fileName);
            final String safeContent = jsonContent != null ? jsonContent : "{}";
            try {
                File backupsDir = new File(getCacheDir(), "backups");
                if (!backupsDir.exists()) backupsDir.mkdirs();
                // Clean old temp backup copies in cache
                File[] oldFiles = backupsDir.listFiles();
                if (oldFiles != null) {
                    for (File f : oldFiles) {
                        if (f.isFile() && !f.getName().equals(safeName)) {
                            try { f.delete(); } catch (Exception ignored) {}
                        }
                    }
                }
                File outFile = new File(backupsDir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(safeContent.getBytes(StandardCharsets.UTF_8));
                    fos.flush();
                }
                final Uri shareUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    outFile
                );
                runOnUiThread(() -> {
                    try {
                        Intent shareIntent = new Intent(Intent.ACTION_SEND);
                        shareIntent.setType("application/json");
                        shareIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                        shareIntent.putExtra(Intent.EXTRA_SUBJECT, "SonicView Library Backup");
                        shareIntent.putExtra(Intent.EXTRA_TEXT, "SonicView playlists & favorites backup (" + safeName + ")");
                        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(shareIntent, "Share SonicView Backup");
                        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(chooser);
                    } catch (Exception ignored) {}
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String getAppVersionInfo() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
                boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
                    || getPackageManager().canRequestPackageInstalls();
                JSONObject obj = new JSONObject();
                obj.put("versionName", info.versionName != null ? info.versionName : "1.2.1");
                obj.put("versionCode", code);
                obj.put("canRequestInstall", canInstall);
                return obj.toString();
            } catch (Exception e) {
                return "{\"versionName\":\"1.2.1\",\"versionCode\":4,\"canRequestInstall\":false}";
            }
        }

        @JavascriptInterface
        public boolean saveSecureItem(String key, String value) {
            if (!isAllowedSecureKey(key) || value == null) return false;
            try {
                SecretKey secretKey = getOrCreateSecureKey();
                if (secretKey == null) return false;
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.ENCRYPT_MODE, secretKey);
                byte[] iv = cipher.getIV();
                byte[] ct = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
                String payload = Base64.encodeToString(iv, Base64.NO_WRAP)
                    + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
                SharedPreferences sp = getSharedPreferences("sonicview_secure_auth", Context.MODE_PRIVATE);
                sp.edit().putString(key, payload).apply();
                return true;
            } catch (Throwable t) {
                return false;
            }
        }

        @JavascriptInterface
        public String getSecureItem(String key) {
            if (!isAllowedSecureKey(key)) return "";
            try {
                SharedPreferences sp = getSharedPreferences("sonicview_secure_auth", Context.MODE_PRIVATE);
                String payload = sp.getString(key, "");
                if (payload == null || payload.isEmpty()) return "";
                int sep = payload.indexOf(':');
                if (sep <= 0 || sep >= payload.length() - 1) {
                    sp.edit().remove(key).apply();
                    return "";
                }
                byte[] iv = Base64.decode(payload.substring(0, sep), Base64.NO_WRAP);
                byte[] ct = Base64.decode(payload.substring(sep + 1), Base64.NO_WRAP);
                SecretKey secretKey = getOrCreateSecureKey();
                if (secretKey == null) return "";
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
                cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(128, iv));
                byte[] pt = cipher.doFinal(ct);
                return new String(pt, StandardCharsets.UTF_8);
            } catch (Throwable t) {
                try {
                    getSharedPreferences("sonicview_secure_auth", Context.MODE_PRIVATE)
                        .edit().remove(key).apply();
                } catch (Throwable ignored) {}
                return "";
            }
        }

        @JavascriptInterface
        public void removeSecureItem(String key) {
            if (!isAllowedSecureKey(key)) return;
            try {
                getSharedPreferences("sonicview_secure_auth", Context.MODE_PRIVATE)
                    .edit().remove(key).apply();
            } catch (Throwable ignored) {}
        }

        private boolean isAllowedSecureKey(String key) {
            return "sonicview_google_access_token".equals(key)
                || "sonicview_user_session".equals(key)
                || "sonicview_google_client_id".equals(key);
        }

        private synchronized SecretKey getOrCreateSecureKey() {
            try {
                KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
                ks.load(null);
                if (ks.containsAlias("sonicview_auth_aes_key")) {
                    KeyStore.Entry entry = ks.getEntry("sonicview_auth_aes_key", null);
                    if (entry instanceof KeyStore.SecretKeyEntry) {
                        return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                    }
                }
                KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
                KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                    "sonicview_auth_aes_key",
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build();
                kg.init(spec);
                return kg.generateKey();
            } catch (Throwable t) {
                return null;
            }
        }

        @JavascriptInterface
        public void downloadAndInstallUpdate(String apkUrl) {
            emitUpdateState("error", -1, "Blocked update: missing required SHA-256 checksum.");
        }

        @JavascriptInterface
        public void downloadAndInstallUpdateWithHash(String apkUrl, String expectedSha256) {
            if (isDownloadingUpdate) return;
            if (!isAllowedGithubUpdateUrl(apkUrl, true)) {
                emitUpdateState("error", -1, "Blocked untrusted update source.");
                return;
            }
            final String cleanExpectedHash = expectedSha256 != null
                ? expectedSha256.trim().toLowerCase(Locale.US).replaceFirst("^sha256:", "")
                : "";
            if (!cleanExpectedHash.matches("^[0-9a-f]{64}$")) {
                emitUpdateState("error", -1, "Blocked update: missing valid SHA-256 checksum.");
                return;
            }
            isDownloadingUpdate = true;
            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    emitUpdateState("downloading", 0, "Connecting to release server...");
                    String currentUrl = apkUrl;
                    for (int hop = 0; hop < 6; hop++) {
                        if (!isAllowedGithubUpdateUrl(currentUrl, hop == 0)) {
                            throw new SecurityException("Blocked redirect to untrusted host.");
                        }
                        conn = (HttpURLConnection) new URL(currentUrl).openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "SonicView-Updater");
                        int code = conn.getResponseCode();
                        if (code >= 300 && code < 400) {
                            String next = conn.getHeaderField("Location");
                            conn.disconnect();
                            conn = null;
                            if (next == null || next.isEmpty()) throw new RuntimeException("Empty redirect.");
                            currentUrl = next;
                            continue;
                        }
                        if (code != 200) {
                            throw new RuntimeException("Download failed (HTTP " + code + ")");
                        }
                        break;
                    }
                    if (conn == null) throw new RuntimeException("Too many redirects.");

                    File updatesDir = new File(getCacheDir(), "updates");
                    if (!updatesDir.exists()) updatesDir.mkdirs();
                    File outFile = new File(updatesDir, "SonicView-update.apk");
                    if (outFile.exists()) outFile.delete();

                    long total = conn.getContentLengthLong();
                    long downloaded = 0;
                    int lastPct = -1;
                    try (InputStream in = conn.getInputStream();
                         FileOutputStream fos = new FileOutputStream(outFile)) {
                        byte[] buf = new byte[16384];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            fos.write(buf, 0, read);
                            downloaded += read;
                            if (total > 0) {
                                int pct = (int) Math.min(99, (downloaded * 100L) / total);
                                if (pct != lastPct && (pct - lastPct >= 3 || pct == 99)) {
                                    lastPct = pct;
                                    emitUpdateState("downloading", pct, "Downloading official APK (" + pct + "%)...");
                                }
                            }
                        }
                    }

                    emitUpdateState("verifying", 100, "Verifying SHA-256 checksum...");
                    String actualHash = fileSha256Hex(outFile);
                    if (actualHash == null || !MessageDigest.isEqual(
                        cleanExpectedHash.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                        actualHash.toLowerCase(Locale.US).getBytes(java.nio.charset.StandardCharsets.UTF_8)
                    )) {
                        outFile.delete();
                        emitUpdateState("error", -1, "Checksum mismatch! Blocked corrupted update.");
                        return;
                    }

                    emitUpdateState("verifying", 100, "Verifying RSA release signature...");
                    if (!verifyDownloadedApkSignature(outFile.getAbsolutePath())) {
                        outFile.delete();
                        emitUpdateState("error", -1, "Signature mismatch! Blocked untrusted update.");
                        return;
                    }

                    launchApkInstaller(outFile);
                } catch (Exception e) {
                    emitUpdateState("error", -1, e.getMessage() != null ? e.getMessage() : "Update download failed.");
                } finally {
                    if (conn != null) conn.disconnect();
                    isDownloadingUpdate = false;
                }
            }).start();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pendingVerifiedApkPath != null) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                File f = new File(pendingVerifiedApkPath);
                pendingVerifiedApkPath = null;
                if (f.exists() && verifyDownloadedApkSignature(f.getAbsolutePath())) {
                    launchApkInstaller(f);
                }
            }
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewAlive();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewAlive();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) {
            keepWebViewAlive();
        }
    }

    private void keepWebViewAlive() {
        try {
            if (!isFinishing() && !isDestroyed() && bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().onResume();
                bridge.getWebView().resumeTimers();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        if (pendingOfflineDispatchRunnable != null) {
            mainHandler.removeCallbacks(pendingOfflineDispatchRunnable);
            pendingOfflineDispatchRunnable = null;
        }
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {}
            networkCallback = null;
        }
        asyncBridgeExecutor.shutdownNow();
        if (isServiceBound) {
            try {
                unbindService(serviceConnection);
            } catch (Exception ignored) {}
            isServiceBound = false;
        }
        instance = null;
        super.onDestroy();
    }
}
