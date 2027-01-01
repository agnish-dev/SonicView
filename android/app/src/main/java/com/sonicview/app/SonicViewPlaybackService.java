package com.sonicview.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.NetworkRequest;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Binder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.text.Html;
import android.util.Base64;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.audio.AudioProcessor;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.cache.Cache;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.CacheEvictor;
import androidx.media3.datasource.cache.CacheSpan;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.analytics.AnalyticsListener;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaStyleNotificationHelper;

import org.json.JSONArray;
import org.json.JSONObject;
import org.schabi.newpipe.extractor.NewPipe;
import org.schabi.newpipe.extractor.localization.Localization;
import org.schabi.newpipe.extractor.services.youtube.YoutubeJavaScriptPlayerManager;
import org.schabi.newpipe.extractor.stream.AudioStream;
import org.schabi.newpipe.extractor.stream.StreamInfo;
import org.schabi.newpipe.extractor.utils.JavaScript;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

import okhttp3.ConnectionPool;
import okhttp3.Dispatcher;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Protocol;
import okhttp3.RequestBody;
import okhttp3.Response;

@OptIn(markerClass = UnstableApi.class)
public class SonicViewPlaybackService extends Service {
    private static final String CHANNEL_ID = "sonicview_playback_channel_v3";
    private static final int NOTIFICATION_ID = 1001;
    private static final String CLIENT_PREFS_NAME = "sonicview_native_client_cfg";
    private static final String EQ_PREFS_KEY = "last_eq_config_json";
    private static final String DSP_LOG_TAG = "SonicViewDSP";
    private static final String CLIENT_PREFS_KEY = "config_json";
    private static final String STREAM_CACHE_LIMIT_KEY = "stream_cache_limit_mb";
    private static final String STREAM_CACHE_DIR_NAME = "sonicview_audio_cache";
    public static final long MIN_STREAM_CACHE_MB = 100L;
    public static final long DEFAULT_STREAM_CACHE_MB = 250L;
    public static final long MAX_STREAM_CACHE_MB = 10240L; // 10 GB
    private static final MediaType JSON_MEDIA_TYPE = MediaType.parse("application/json; charset=utf-8");
    private static final String CHROME_MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
    private static final String NEWPIPE_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
    private static final String MWEB_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final String ANDROID_VR_UA =
        "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
    private static final String DEFAULT_VISIONOS_UA =
        "com.google.visionos.youtube/1.04(RealityDevice17,1; U; CPU visionOS 26_6_0 like Mac OS X; en_IN)";
    private static final String DEFAULT_ANDROID_STD_UA =
        "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";
    private static final String DEFAULT_IOS_UA =
        "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";

    private volatile String visionOsClientVersion = "1.04";
    private volatile String visionOsClientModel = "RealityDevice17,1";
    private volatile String visionOsOsVersion = "26.6.0.23O770";
    private volatile String visionOsClientUa = DEFAULT_VISIONOS_UA;
    private volatile String androidClientVersion = "20.10.38";
    private volatile int androidClientSdkVersion = 30;
    private volatile String androidClientUa = DEFAULT_ANDROID_STD_UA;
    private volatile String iosClientVersion = "20.10.4";
    private volatile String iosClientModel = "iPhone16,2";
    private volatile String iosClientOsVersion = "18.3.2.22D82";
    private volatile String iosClientUa = DEFAULT_IOS_UA;
    private volatile String mwebClientVersion = "2.20250213.07.00";
    private volatile String webRemixClientVersion = "1.20250212.01.00";
    private volatile Integer cachedSignatureTimestamp = null;

    private static SonicViewPlaybackService instance;
    private static SimpleCache downloadCache;
    private static DynamicLruCacheEvictor streamCacheEvictor;
    private static final ExecutorService cacheAdminExecutor = Executors.newSingleThreadExecutor();
    private static volatile boolean newPipeInitialized = false;
    private static volatile OffscreenJsEvaluator jsEvaluator;
    private volatile long throttlingJsDisabledUntilMs = 0L;
    private volatile int throttlingJsConsecutiveFails = 0;
    private volatile long sigJsDisabledUntilMs = 0L;
    private volatile int sigJsConsecutiveFails = 0;
    private volatile String lastNotificationSignature = "";

    public static SonicViewPlaybackService getInstance() {
        return instance;
    }

    public static final class QueueTrack {
        public final String id;
        public final String quality;
        public final String title;
        public final String artist;
        public final String art;

        public QueueTrack(String id, String quality, String title, String artist, String art) {
            this.id = id != null ? id : "";
            this.quality = (quality != null && !quality.isEmpty()) ? quality : "high";
            this.title = title != null ? title : "SonicView";
            this.artist = artist != null ? artist : "";
            this.art = art != null ? art : "";
        }
    }

    private static final class ResolvedStream {
        public final String url;
        public final String userAgent;
        public final String source;

        public ResolvedStream(String url, String userAgent, String source) {
            this.url = url;
            this.userAgent = (userAgent != null && !userAgent.isEmpty()) ? userAgent : CHROME_MOBILE_UA;
            this.source = source;
        }
    }

    public class LocalBinder extends Binder {
        public SonicViewPlaybackService getService() {
            return SonicViewPlaybackService.this;
        }
    }

    private final IBinder localBinder = new LocalBinder();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService resolverExecutor = Executors.newSingleThreadExecutor();
    private final AtomicLong playSeq = new AtomicLong(0);
    private volatile int consecutiveErrorRetries = 0;

    private static final int PREFETCH_LOOKAHEAD_TRACKS = 3;
    private static final long PREFETCH_BYTES_IMMEDIATE_NEXT = 6L * 1024L * 1024L;
    private static final long PREFETCH_BYTES_LOOKAHEAD = 3L * 1024L * 1024L;

    private final CopyOnWriteArrayList<QueueTrack> nativeQueue = new CopyOnWriteArrayList<>();
    private final ConcurrentHashMap<String, QueueTrack> attachedTrackMetaMap = new ConcurrentHashMap<>();
    private volatile int currentQueueIndex = -1;
    private volatile String repeatMode = "off";
    private volatile boolean shuffleEnabled = false;
    private volatile boolean endOfTrackStop = false;
    private volatile String attachedNextVideoId = "";

    private ExoPlayer player;
    private ExoPlayer crossfadePlayer;
    private DataSource.Factory activeMediaDataSourceFactory;
    private AudioAttributes activeAudioAttributes;
    private volatile String crossfadeActiveVideoId = "";
    private volatile boolean crossfadeOverlapActive = false;
    private MediaSession mediaSession;
    private OkHttpClient streamHttpClient;
    private OkHttpClient apiHttpClient;
    private OkHttpClient downloadHttpClient;
    private BotGuardSession botGuardSession;
    private CacheDataSource.Factory cacheDataSourceFactory;
    private volatile String activeStreamUserAgent = CHROME_MOBILE_UA;
    private final ExecutorService prefetchExecutor = Executors.newSingleThreadExecutor();
    private final ExecutorService downloadWorkerExecutor = Executors.newFixedThreadPool(16);
    private final ConcurrentHashMap<String, PreloadedStream> preloadedStreams = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, InFlightResolve> inFlightResolves = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Integer> offlineDownloadProgress = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> urlUserAgentMap = new ConcurrentHashMap<>();
    private final AtomicLong prefetchEpoch = new AtomicLong(0);
    private final AtomicInteger activeOfflineDownloads = new AtomicInteger(0);

    private static final class InFlightResolve {
        final CountDownLatch latch = new CountDownLatch(1);
        volatile ResolvedStream result = null;
    }

    private static class PreloadedStream {
        final ResolvedStream stream;
        final long resolvedAtMs;
        PreloadedStream(ResolvedStream stream, long resolvedAtMs) {
            this.stream = stream;
            this.resolvedAtMs = resolvedAtMs;
        }
    }

    private volatile String currentTitle = "SonicView";
    private volatile String currentArtist = "Ready to play";
    private volatile String currentArtUri = "";
    private volatile String currentVideoId = "";
    private volatile String currentQuality = "high";

    private String nextVideoId = "";
    private String nextQuality = "high";
    private String nextTitle = "";
    private String nextArtist = "";
    private String nextArtUri = "";

    private volatile String cachedVisitorData = "";
    private volatile long cachedVisitorDataTs = 0;
    private volatile String lastEngineSource = "idle";
    private volatile String lastError = "";
    private volatile String lastPlaybackStateName = "IDLE";

    private volatile long cachedPositionMs = 0;
    private volatile long cachedDurationMs = 0;
    private volatile boolean cachedIsPlaying = false;
    private volatile boolean cachedIsBuffering = false;
    private volatile boolean userPausedOrStopped = true;
    private volatile boolean pausedByNetworkLoss = false;
    private volatile long pausedNetworkResumePosMs = 0L;
    private volatile boolean networkWasLost = false;
    private volatile Network lastNetworkHandle = null;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback playbackNetworkCallback;
    private boolean isInForeground = false;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private final SonicViewDspAudioProcessor dspAudioProcessor = new SonicViewDspAudioProcessor();
    private android.media.audiofx.Equalizer nativeEqualizer;
    private android.media.audiofx.LoudnessEnhancer nativeLoudnessEnhancer;
    private int effectsAudioSessionId = C.AUDIO_SESSION_ID_UNSET;
    private volatile String lastEqConfigJson = null;
    private volatile boolean eqEnabled = true;
    private volatile boolean normalizationEnabled = true;
    private final ConcurrentHashMap<String, Double> trackLoudnessDbMap = new ConcurrentHashMap<>();
    private volatile float currentNormVolumeMultiplier = 1.0f;
    private volatile int currentNormGainMb = 0;
    private volatile double crossfadeSec = 0.0;
    private volatile float currentFadeVolume = 1.0f;

    private void recordTrackLoudnessDb(String videoId, JSONObject playerJson) {
        if (videoId == null || videoId.isEmpty() || playerJson == null) return;
        try {
            JSONObject pc = playerJson.optJSONObject("playerConfig");
            JSONObject ac = pc != null ? pc.optJSONObject("audioConfig") : null;
            if (ac == null || !ac.has("loudnessDb")) return;
            double ldb = ac.optDouble("loudnessDb", Double.NaN);
            if (!Double.isFinite(ldb) || ldb < -30.0 || ldb > 20.0) return;
            if (trackLoudnessDbMap.size() >= 400) {
                trackLoudnessDbMap.clear();
            }
            trackLoudnessDbMap.put(videoId, ldb);
            if (videoId.equals(currentVideoId)) {
                mainHandler.post(() -> computeAndApplyTrackLoudness(videoId));
            }
        } catch (Throwable ignored) {}
    }

    private void computeAndApplyTrackLoudness(String videoId) {
        int nextGainMb = 0;
        float nextVolMult = 1.0f;
        if (normalizationEnabled && videoId != null && !videoId.isEmpty()) {
            Double ldb = trackLoudnessDbMap.get(videoId);
            if (ldb != null && Double.isFinite(ldb)) {
                // YouTube loudnessDb is relative to its -14 LUFS target:
                // negative ldb = quieter than target -> lift via LoudnessEnhancer (clamped +6 dB max)
                // positive ldb = louder than target -> attenuate cleanly via player volume (no clipping)
                double deltaDb = -ldb;
                if (deltaDb > 0.2) {
                    nextGainMb = (int) Math.min(600L, Math.round(deltaDb * 100.0));
                } else if (deltaDb < -0.2) {
                    nextVolMult = Math.max(0.35f, Math.min(1.0f, (float) Math.pow(10.0, deltaDb / 20.0)));
                }
            }
        }
        currentNormGainMb = nextGainMb;
        currentNormVolumeMultiplier = nextVolMult;
        if (nativeLoudnessEnhancer != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            try {
                boolean active = normalizationEnabled && nextGainMb > 0;
                nativeLoudnessEnhancer.setEnabled(active);
                nativeLoudnessEnhancer.setTargetGain(active ? nextGainMb : 0);
            } catch (Throwable t) {
                Log.w(DSP_LOG_TAG, "LoudnessEnhancer apply failed: " + t.getMessage());
            }
        }
        if (player != null) {
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                try {
                    player.setVolume(Math.max(0.05f, Math.min(1.0f, currentFadeVolume * currentNormVolumeMultiplier)));
                } catch (Throwable ignored) {}
            } else {
                mainHandler.post(() -> {
                    if (player != null) {
                        try {
                            player.setVolume(Math.max(0.05f, Math.min(1.0f, currentFadeVolume * currentNormVolumeMultiplier)));
                        } catch (Throwable ignored) {}
                    }
                });
            }
        }
    }

    private interface CancelCheck {
        boolean isCancelled();
    }

    private final Runnable stateSyncRunnable = new Runnable() {
        @Override
        public void run() {
            syncPlayerStateOnMainThread();
            if (cachedIsPlaying || cachedIsBuffering || !userPausedOrStopped) {
                mainHandler.postDelayed(this, 300);
            }
        }
    };

    private final Runnable networkWaitTimeoutRunnable = () -> {
        if (pausedByNetworkLoss && !userPausedOrStopped && !isNetworkAvailable()) {
            pausedByNetworkLoss = false;
            userPausedOrStopped = true;
            cachedIsPlaying = false;
            cachedIsBuffering = false;
            lastError = "";
            releaseLocks();
            mainHandler.removeCallbacks(stateSyncRunnable);
            updateForegroundNotification(false);
        }
    };

    private void syncPlayerStateOnMainThread() {
        if (player == null) {
            cachedPositionMs = 0;
            cachedDurationMs = 0;
            cachedIsPlaying = false;
            cachedIsBuffering = false;
            return;
        }
        try {
            long pos = player.getCurrentPosition();
            long dur = player.getDuration();
            cachedPositionMs = pos >= 0 ? pos : 0;
            cachedDurationMs = dur > 0 ? dur : 0;
            cachedIsPlaying = player.isPlaying();
            cachedIsBuffering = player.getPlaybackState() == Player.STATE_BUFFERING;

            // Equal-power dual-player overlapping crossfade when enabled (>0.5s)
            double cfSec = crossfadeSec;
            if (cfSec > 0.5 && cachedIsPlaying && dur > (long) (cfSec * 1000.0) + 3000L && pos >= 0) {
                long fadeInMs = (long) Math.min(2000.0, cfSec * 500.0);
                long fadeOutMs = (long) (cfSec * 1000.0);
                long remMs = dur - pos;
                if (remMs > 0 && remMs < fadeOutMs && fadeOutMs > 0) {
                    float progress = Math.max(0.0f, Math.min(1.0f, 1.0f - ((float) remMs / (float) fadeOutMs)));
                    float outVol = Math.max(0.04f, (float) Math.cos(progress * Math.PI * 0.5));
                    float inVol = Math.max(0.04f, (float) Math.sin(progress * Math.PI * 0.5));
                    // Lazily start secondary ExoPlayer on the already-attached next track for true DJ-style overlap
                    if (!crossfadeOverlapActive && !attachedNextVideoId.isEmpty() && !"one".equals(repeatMode)) {
                        try {
                            int curIdx = player.getCurrentMediaItemIndex();
                            if (curIdx >= 0 && curIdx + 1 < player.getMediaItemCount() && activeMediaDataSourceFactory != null && activeAudioAttributes != null) {
                                MediaItem nextItem = player.getMediaItemAt(curIdx + 1);
                                if (nextItem != null && nextItem.mediaId != null && !nextItem.mediaId.isEmpty()) {
                                    releaseCrossfadePlayer();
                                    crossfadePlayer = new ExoPlayer.Builder(this)
                                        .setMediaSourceFactory(new DefaultMediaSourceFactory(activeMediaDataSourceFactory))
                                        .setAudioAttributes(activeAudioAttributes, false)
                                        .setWakeMode(C.WAKE_MODE_NETWORK)
                                        .build();
                                    crossfadePlayer.setVolume(inVol * computeTrackNormMultiplier(nextItem.mediaId));
                                    crossfadePlayer.setMediaItem(nextItem);
                                    crossfadePlayer.prepare();
                                    crossfadePlayer.play();
                                    crossfadeActiveVideoId = nextItem.mediaId;
                                    crossfadeOverlapActive = true;
                                }
                            }
                        } catch (Throwable t) {
                            releaseCrossfadePlayer();
                        }
                    }
                    if (crossfadeOverlapActive && crossfadePlayer != null) {
                        try {
                            crossfadePlayer.setVolume(Math.max(0.04f, Math.min(1.0f, inVol * computeTrackNormMultiplier(crossfadeActiveVideoId))));
                        } catch (Throwable ignored) {}
                    }
                    if (Math.abs(outVol - currentFadeVolume) >= 0.02f) {
                        currentFadeVolume = outVol;
                        player.setVolume(Math.max(0.04f, Math.min(1.0f, outVol * currentNormVolumeMultiplier)));
                    }
                } else {
                    if (crossfadeOverlapActive) {
                        releaseCrossfadePlayer();
                    }
                    float targetVol = 1.0f;
                    if (pos < fadeInMs && fadeInMs > 0) {
                        targetVol = Math.min(1.0f, Math.max(0.08f, (float) pos / (float) fadeInMs));
                    }
                    if (Math.abs(targetVol - currentFadeVolume) >= 0.02f) {
                        currentFadeVolume = targetVol;
                        player.setVolume(Math.max(0.05f, Math.min(1.0f, targetVol * currentNormVolumeMultiplier)));
                    }
                }
            } else {
                if (crossfadeOverlapActive) {
                    releaseCrossfadePlayer();
                }
                if (Math.abs(currentFadeVolume - 1.0f) >= 0.01f) {
                    currentFadeVolume = 1.0f;
                    player.setVolume(Math.max(0.05f, Math.min(1.0f, currentNormVolumeMultiplier)));
                }
            }
        } catch (Exception ignored) {}
    }

    private float computeTrackNormMultiplier(String videoId) {
        if (!normalizationEnabled || videoId == null || videoId.isEmpty()) return 1.0f;
        Double ldb = trackLoudnessDbMap.get(videoId);
        if (ldb == null || !Double.isFinite(ldb)) return 1.0f;
        double deltaDb = -ldb;
        if (deltaDb < -0.2) {
            return Math.max(0.35f, Math.min(1.0f, (float) Math.pow(10.0, deltaDb / 20.0)));
        }
        return 1.0f;
    }

    private void releaseCrossfadePlayer() {
        crossfadeOverlapActive = false;
        crossfadeActiveVideoId = "";
        ExoPlayer cf = crossfadePlayer;
        crossfadePlayer = null;
        if (cf != null) {
            if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) {
                try { cf.stop(); } catch (Throwable ignored) {}
                try { cf.release(); } catch (Throwable ignored) {}
            } else {
                mainHandler.post(() -> {
                    try { cf.stop(); } catch (Throwable ignored) {}
                    try { cf.release(); } catch (Throwable ignored) {}
                });
            }
        }
    }

    private void startStateSyncLoop() {
        mainHandler.removeCallbacks(stateSyncRunnable);
        mainHandler.post(stateSyncRunnable);
    }

    private void releaseAudioEffects() {
        if (nativeEqualizer != null) {
            try { nativeEqualizer.release(); } catch (Exception ignored) {}
            nativeEqualizer = null;
        }
        if (nativeLoudnessEnhancer != null) {
            try { nativeLoudnessEnhancer.release(); } catch (Exception ignored) {}
            nativeLoudnessEnhancer = null;
        }
        effectsAudioSessionId = C.AUDIO_SESSION_ID_UNSET;
    }

    public void setupAudioEffects(int audioSessionId) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId == 0) return;

        // If ExoPlayer switched audio sessions, release stale effects before re-attaching
        if (effectsAudioSessionId != C.AUDIO_SESSION_ID_UNSET && effectsAudioSessionId != audioSessionId) {
            releaseAudioEffects();
        }
        effectsAudioSessionId = audioSessionId;

        // Isolate each native AudioEffect so an unsupported OEM effect never breaks the others
        if (nativeEqualizer == null) {
            try {
                nativeEqualizer = new android.media.audiofx.Equalizer(0, audioSessionId);
                nativeEqualizer.setEnabled(eqEnabled);
            } catch (Throwable t) {
                Log.w(DSP_LOG_TAG, "Equalizer init failed for session " + audioSessionId + ": " + t.getMessage());
                nativeEqualizer = null;
            }
        }
        if (nativeLoudnessEnhancer == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            try {
                nativeLoudnessEnhancer = new android.media.audiofx.LoudnessEnhancer(audioSessionId);
                computeAndApplyTrackLoudness(currentVideoId);
            } catch (Throwable t) {
                Log.w(DSP_LOG_TAG, "LoudnessEnhancer init failed for session " + audioSessionId + ": " + t.getMessage());
                nativeLoudnessEnhancer = null;
            }
        }

        String pendingEq = lastEqConfigJson;
        if (pendingEq != null && !pendingEq.isEmpty()) {
            applyEqualizerConfig(pendingEq, false);
        }
    }

    public void applyEqualizerConfig(String configJson) {
        applyEqualizerConfig(configJson, true);
    }

    private void applyEqualizerConfig(String configJson, boolean persist) {
        if (configJson == null || configJson.isEmpty()) return;
        lastEqConfigJson = configJson;
        if (persist) {
            try {
                SharedPreferences prefs = getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putString(EQ_PREFS_KEY, configJson).apply();
            } catch (Throwable ignored) {}
        }

        JSONObject obj;
        try {
            obj = new JSONObject(configJson);
        } catch (Throwable t) {
            Log.w(DSP_LOG_TAG, "Invalid EQ config JSON: " + t.getMessage());
            return;
        }

        boolean enabled = obj.optBoolean("enabled", true);
        eqEnabled = enabled;
        normalizationEnabled = obj.optBoolean("normalization", true);
        if (obj.has("crossfade")) {
            crossfadeSec = Math.max(0.0, Math.min(12.0, obj.optDouble("crossfade", 0.0)));
        }

        int boost = Math.max(0, Math.min(100, obj.optInt("bassBoost", 0)));
        int virt = Math.max(0, Math.min(100, obj.optInt("virtualizer", 0)));
        dspAudioProcessor.updateConfig(enabled, boost, virt);

        // Attach/re-attach native session effects lazily if player already has a session ID
        if (persist && player != null) {
            try {
                int sid = player.getAudioSessionId();
                if (sid != C.AUDIO_SESSION_ID_UNSET && sid != 0
                        && (effectsAudioSessionId != sid || (nativeEqualizer == null && nativeLoudnessEnhancer == null))) {
                    setupAudioEffects(sid);
                    return;
                }
            } catch (Throwable ignored) {}
        }

        if (nativeEqualizer != null) {
            try {
                nativeEqualizer.setEnabled(enabled);
                JSONArray gains = obj.optJSONArray("gains");
                if (gains != null && gains.length() > 0) {
                    final double[] uiFreqs = {32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0};
                    short numBands = nativeEqualizer.getNumberOfBands();
                    short[] range = nativeEqualizer.getBandLevelRange();
                    short minLevel = range[0];
                    short maxLevel = range[1];
                    int gainCount = Math.min(gains.length(), uiFreqs.length);
                    for (short b = 0; b < numBands; b++) {
                        double bandHz = Math.max(20.0, nativeEqualizer.getCenterFreq(b) / 1000.0);
                        double gainDb = 0.0;
                        if (bandHz <= uiFreqs[0]) {
                            gainDb = gains.optDouble(0, 0.0);
                        } else if (bandHz >= uiFreqs[gainCount - 1]) {
                            gainDb = gains.optDouble(gainCount - 1, 0.0);
                        } else {
                            for (int k = 0; k < gainCount - 1; k++) {
                                if (bandHz >= uiFreqs[k] && bandHz <= uiFreqs[k + 1]) {
                                    double ratio = Math.log(bandHz / uiFreqs[k]) / Math.log(uiFreqs[k + 1] / uiFreqs[k]);
                                    double g0 = gains.optDouble(k, 0.0);
                                    double g1 = gains.optDouble(k + 1, 0.0);
                                    gainDb = g0 + (g1 - g0) * ratio;
                                    break;
                                }
                            }
                        }
                        short mB = (short) Math.max(minLevel, Math.min(maxLevel, Math.round(gainDb * 100.0)));
                        nativeEqualizer.setBandLevel(b, mB);
                    }
                }
            } catch (Throwable t) {
                Log.w(DSP_LOG_TAG, "Equalizer apply failed: " + t.getMessage());
            }
        }
        computeAndApplyTrackLoudness(currentVideoId);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;

        createNotificationChannel();
        initWakeAndWifiLocks();
        loadSavedClientConfig();

        apiHttpClient = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(12, 5, TimeUnit.MINUTES))
            .pingInterval(15, TimeUnit.SECONDS)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .writeTimeout(8, TimeUnit.SECONDS)
            .callTimeout(10, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();

        Dispatcher dlDispatcher = new Dispatcher(downloadWorkerExecutor);
        dlDispatcher.setMaxRequests(48);
        dlDispatcher.setMaxRequestsPerHost(16);
        downloadHttpClient = new OkHttpClient.Builder()
            .dispatcher(dlDispatcher)
            .protocols(Collections.singletonList(Protocol.HTTP_1_1))
            .connectionPool(new ConnectionPool(16, 120, TimeUnit.SECONDS))
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .callTimeout(90, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();

        botGuardSession = new BotGuardSession(this, apiHttpClient);
        prefetchExecutor.execute(() -> {
            try {
                String vd = getVisitorDataNative();
                if (vd != null && !vd.isEmpty() && botGuardSession != null) {
                    botGuardSession.prewarmAsync(vd);
                }
            } catch (Throwable ignored) {}
            try {
                ensureNewPipeInitialized();
            } catch (Throwable ignored) {}
            // Lightweight DNS/TLS warm-up so the first tap skips cold handshake latency
            for (String warmUrl : new String[] { "https://music.youtube.com/generate_204", "https://lrclib.net/" }) {
                try (okhttp3.Response r = apiHttpClient.newCall(
                        new okhttp3.Request.Builder().url(warmUrl).head().build()
                ).execute()) {
                    // Socket warmed and returned to keep-alive pool
                } catch (Throwable ignored) {}
            }
        });

        streamHttpClient = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(10, 5, TimeUnit.MINUTES))
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .addInterceptor(chain -> {
                okhttp3.Request req = chain.request();
                okhttp3.Request.Builder rb = req.newBuilder();
                String mappedUa = urlUserAgentMap.get(req.url().toString());
                String ua = (mappedUa != null && !mappedUa.isEmpty())
                    ? mappedUa
                    : (req.url().queryParameter("c") != null
                        ? inferUserAgentForUrl(req.url().toString())
                        : activeStreamUserAgent);
                rb.header("User-Agent", ua);
                return chain.proceed(rb.build());
            })
            .build();

        OkHttpDataSource.Factory httpDataSourceFactory = new OkHttpDataSource.Factory(streamHttpClient);
        DefaultDataSource.Factory upstreamFactory = new DefaultDataSource.Factory(this, httpDataSourceFactory);
        DataSource.Factory mediaDataSourceFactory = upstreamFactory;

        try {
            synchronized (SonicViewPlaybackService.class) {
                if (downloadCache == null) {
                    File cacheDir = new File(getCacheDir(), STREAM_CACHE_DIR_NAME);
                    long limitBytes = getStreamCacheLimitMb(this) * 1024L * 1024L;
                    streamCacheEvictor = new DynamicLruCacheEvictor(limitBytes);
                    downloadCache = new SimpleCache(cacheDir, streamCacheEvictor);
                }
            }
            if (downloadCache != null) {
                cacheDataSourceFactory = new CacheDataSource.Factory()
                    .setCache(downloadCache)
                    .setUpstreamDataSourceFactory(upstreamFactory)
                    .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
                mediaDataSourceFactory = cacheDataSourceFactory;
            }
        } catch (Throwable ignored) {
            mediaDataSourceFactory = upstreamFactory;
        }

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
            .setBufferDurationsMs(5_000, 120_000, 300, 1_000)
            .setTargetBufferBytes(8 * 1024 * 1024)
            .setBackBuffer(20_000, true)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .setUsage(C.USAGE_MEDIA)
            .build();
        this.activeMediaDataSourceFactory = mediaDataSourceFactory;
        this.activeAudioAttributes = audioAttributes;

        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this) {
            @Nullable
            @Override
            protected AudioSink buildAudioSink(
                    Context context,
                    boolean enableFloatOutput,
                    boolean enableAudioTrackPlaybackParams) {
                return new DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(enableFloatOutput)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(new AudioProcessor[] { dspAudioProcessor })
                    .build();
            }
        }.setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);

        player = new ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(mediaDataSourceFactory))
            .setLoadControl(loadControl)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();

        // Keep native EQ & LoudnessEnhancer attached whenever ExoPlayer changes audio session ID
        player.addAnalyticsListener(new AnalyticsListener() {
            @Override
            public void onAudioSessionIdChanged(EventTime eventTime, int audioSessionId) {
                setupAudioEffects(audioSessionId);
            }
        });

        // Restore saved EQ / Bass Boost / 3D Spatializer settings immediately
        try {
            SharedPreferences eqPrefs = getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
            String savedEq = eqPrefs.getString(EQ_PREFS_KEY, null);
            if (savedEq != null && !savedEq.isEmpty()) {
                applyEqualizerConfig(savedEq, false);
            }
        } catch (Throwable ignored) {}

        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                syncPlayerStateOnMainThread();
                if (isPlaying) {
                    consecutiveErrorRetries = 0;
                    userPausedOrStopped = false;
                    startStateSyncLoop();
                    updateForegroundNotification(true);
                    notifyWebview("play");
                } else {
                    if (userPausedOrStopped) {
                        mainHandler.removeCallbacks(stateSyncRunnable);
                        updateForegroundNotification(false);
                        notifyWebview("pause");
                    } else {
                        String activeSig = "FG|true|" + (currentTitle != null ? currentTitle : "") + "|" + (currentArtist != null ? currentArtist : "");
                        if (isInForeground && !activeSig.equals(lastNotificationSignature)) {
                            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                            if (nm != null) {
                                nm.notify(NOTIFICATION_ID, buildPlaybackNotification(true));
                                lastNotificationSignature = activeSig;
                            }
                        }
                    }
                }
            }

            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (mediaItem == null) return;
                if (reason != Player.MEDIA_ITEM_TRANSITION_REASON_AUTO
                    && reason != Player.MEDIA_ITEM_TRANSITION_REASON_SEEK) {
                    return;
                }
                String newId = mediaItem.mediaId != null ? mediaItem.mediaId : "";
                if (newId.isEmpty() || newId.equals(currentVideoId)) {
                    return;
                }

                try {
                    int curIdx = player.getCurrentMediaItemIndex();
                    if (curIdx > 0) {
                        player.removeMediaItems(0, curIdx);
                    }
                } catch (Throwable ignored) {}

                playSeq.incrementAndGet();
                consecutiveErrorRetries = 0;
                currentVideoId = newId;
                attachedNextVideoId = "";
                nextVideoId = "";

                QueueTrack meta = findTrackMetadata(newId, mediaItem);
                if (meta != null) {
                    currentTitle = meta.title;
                    currentArtist = meta.artist;
                    currentArtUri = sanitizeNativeArtUri(meta.art);
                    currentQuality = meta.quality;
                } else if (mediaItem.mediaMetadata != null) {
                    CharSequence t = mediaItem.mediaMetadata.title;
                    CharSequence a = mediaItem.mediaMetadata.artist;
                    currentTitle = t != null ? t.toString() : "SonicView";
                    currentArtist = a != null ? a.toString() : "";
                    currentArtUri = mediaItem.mediaMetadata.artworkUri != null
                        ? sanitizeNativeArtUri(mediaItem.mediaMetadata.artworkUri.toString()) : "";
                }

                String itemUriStr = (mediaItem.localConfiguration != null && mediaItem.localConfiguration.uri != null)
                    ? mediaItem.localConfiguration.uri.toString() : "";
                if (!itemUriStr.isEmpty()) {
                    String mappedUa = urlUserAgentMap.get(itemUriStr);
                    activeStreamUserAgent = (mappedUa != null && !mappedUa.isEmpty())
                        ? mappedUa
                        : inferUserAgentForUrl(itemUriStr);
                }

                PreloadedStream pre = preloadedStreams.get(newId);
                if (itemUriStr.startsWith("file:")) {
                    lastEngineSource = "ExoPlayer(Offline+Gapless)";
                } else if (pre != null && pre.stream != null && pre.stream.source != null) {
                    lastEngineSource = pre.stream.source + "+Gapless";
                } else {
                    lastEngineSource = "ExoPlayer(Gapless)";
                }

                lastError = "";
                syncQueueIndexToVideoId(newId);
                cachedPositionMs = 0;
                long dur = player != null ? player.getDuration() : 0;
                cachedDurationMs = dur > 0 ? dur : 0;
                cachedIsPlaying = true;
                cachedIsBuffering = player != null && player.getPlaybackState() == Player.STATE_BUFFERING;
                boolean seamlesslyHandedOff = false;
                if (crossfadeOverlapActive && crossfadePlayer != null && newId.equals(crossfadeActiveVideoId)) {
                    try {
                        long overlapPos = crossfadePlayer.getCurrentPosition();
                        if (overlapPos > 100L && player != null) {
                            player.seekTo(overlapPos);
                            seamlesslyHandedOff = true;
                        }
                    } catch (Throwable ignored) {}
                }
                releaseCrossfadePlayer();
                if (player != null) {
                    currentFadeVolume = (!seamlesslyHandedOff && crossfadeSec > 0.5) ? 0.08f : 1.0f;
                    computeAndApplyTrackLoudness(newId);
                }
                syncPlayerStateOnMainThread();
                updateForegroundNotification(true);
                notifyWebview("auto_next:" + newId);
                scheduleUpcomingPrefetch();
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                syncPlayerStateOnMainThread();
                if (playbackState == Player.STATE_IDLE) lastPlaybackStateName = "IDLE";
                else if (playbackState == Player.STATE_BUFFERING) lastPlaybackStateName = "BUFFERING";
                else if (playbackState == Player.STATE_READY) lastPlaybackStateName = "READY";
                else if (playbackState == Player.STATE_ENDED) lastPlaybackStateName = "ENDED";

                if (playbackState == Player.STATE_BUFFERING || playbackState == Player.STATE_READY) {
                    if (!userPausedOrStopped) {
                        startStateSyncLoop();
                        if (playbackState == Player.STATE_READY && attachedNextVideoId.isEmpty() && !nativeQueue.isEmpty()) {
                            scheduleUpcomingPrefetch();
                        }
                    }
                } else if (playbackState == Player.STATE_ENDED) {
                    mainHandler.removeCallbacks(stateSyncRunnable);
                    if (!userPausedOrStopped && playNextFromNativeQueue(false)) {
                        return;
                    }
                    if (!userPausedOrStopped && nextVideoId != null && !nextVideoId.isEmpty()) {
                        String vid = nextVideoId;
                        String qual = nextQuality;
                        String ttl = nextTitle;
                        String art = nextArtist;
                        String img = nextArtUri;
                        nextVideoId = "";
                        notifyWebview("auto_next:" + vid);
                        resolveAndPlayVideo(vid, qual, ttl, art, img);
                    } else {
                        notifyWebview("ended");
                    }
                }
            }

            @Override
            public void onPlaybackSuppressionReasonChanged(int reason) {
                if (reason != Player.PLAYBACK_SUPPRESSION_REASON_NONE) {
                    lastError = "Suppressed(" + reason + ")";
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                Log.w("SonicViewPlayback", "onPlayerError code=" + error.getErrorCodeName()
                    + " cause=" + (error.getCause() != null ? error.getCause().getMessage() : "none")
                    + " vid=" + currentVideoId + " src=" + lastEngineSource + " qual=" + currentQuality);
                final String failedVid = currentVideoId != null ? currentVideoId : "";
                final String failedQual = currentQuality != null ? currentQuality : "high";
                final String failedTitle = currentTitle != null ? currentTitle : "SonicView";
                final String failedArtist = currentArtist != null ? currentArtist : "";
                final String failedArt = currentArtUri != null ? currentArtUri : "";
                final String prevSource = lastEngineSource != null ? lastEngineSource : "";
                final long errSeq = playSeq.get();
                long livePos = 0L;
                try {
                    if (player != null) livePos = Math.max(0L, player.getCurrentPosition());
                } catch (Throwable ignored) {}
                final long resumePosMs = Math.max(livePos, Math.max(cachedPositionMs, pausedNetworkResumePosMs));

                if (!failedVid.isEmpty()) {
                    preloadedStreams.remove(failedVid);
                }
                attachedNextVideoId = "";

                if (!userPausedOrStopped && !failedVid.isEmpty() && !failedVid.startsWith("local_") && !failedVid.startsWith("jiosaavn:")) {
                    if (getVerifiedOfflineUri(failedVid) != null && playNextFromNativeQueue(false)) {
                        return;
                    }
                    if (!isNetworkAvailable()) {
                        pauseForNetworkLoss(resumePosMs);
                        return;
                    }

                    // Network may have switched/reconnected with a new IP or stale socket: evict pools & old-IP stream URLs
                    evictStaleNetworkState(true);

                    if (consecutiveErrorRetries < 2) {
                        consecutiveErrorRetries++;
                        cachedIsPlaying = false;
                        cachedIsBuffering = true;
                        lastError = "Recovering(" + error.getErrorCodeName() + ")";
                        syncPlayerStateOnMainThread();

                        resolverExecutor.execute(() -> {
                            if (playSeq.get() != errSeq || userPausedOrStopped) return;
                            if (!isNetworkAvailable()) {
                                mainHandler.post(() -> {
                                    if (playSeq.get() == errSeq && !userPausedOrStopped) {
                                        pauseForNetworkLoss(resumePosMs);
                                    }
                                });
                                return;
                            }
                            ResolvedStream recovered = resolveRecoveryStreamNative(
                                failedVid, failedQual, failedTitle, failedArtist, prevSource,
                                () -> playSeq.get() != errSeq || userPausedOrStopped
                            );
                            if (playSeq.get() != errSeq || userPausedOrStopped) return;
                            if (recovered != null && recovered.url != null && !recovered.url.isEmpty()) {
                                lastError = "";
                                lastEngineSource = recovered.source + "+Retry";
                                activeStreamUserAgent = recovered.userAgent;
                                rememberStreamUserAgent(recovered);
                                mainHandler.post(() -> {
                                    if (playSeq.get() == errSeq && !userPausedOrStopped) {
                                        playTrackInternal(recovered.url, failedTitle, failedArtist, failedArt, false, resumePosMs);
                                    }
                                });
                                return;
                            }
                            mainHandler.post(() -> {
                                if (playSeq.get() == errSeq && !userPausedOrStopped) {
                                    if (!isNetworkAvailable()) {
                                        pauseForNetworkLoss(resumePosMs);
                                    } else {
                                        failPlaybackToWebview("ExoPlayer: " + error.getErrorCodeName());
                                    }
                                }
                            });
                        });
                        return;
                    }
                }

                failPlaybackToWebview("ExoPlayer: " + error.getErrorCodeName());
            }

            private void failPlaybackToWebview(String errMessage) {
                pausedByNetworkLoss = false;
                userPausedOrStopped = true;
                cachedIsPlaying = false;
                cachedIsBuffering = false;
                lastError = errMessage;
                syncPlayerStateOnMainThread();
                mainHandler.removeCallbacks(stateSyncRunnable);
                updateForegroundNotification(false);
                notifyWebview("error");
            }
        });

        Intent sessionIntent = new Intent(this, MainActivity.class);
        sessionIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, sessionIntent, pFlags);

        // Wrap ExoPlayer in a ForwardingPlayer so MediaSession lockscreen/Bluetooth Next & Prev
        // work natively via our service queue even when MainActivity is destroyed.
        Player sessionPlayer = new ForwardingPlayer(player) {
            @Override
            public Player.Commands getAvailableCommands() {
                return super.getAvailableCommands().buildUpon()
                    .add(Player.COMMAND_SEEK_TO_NEXT)
                    .add(Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS)
                    .add(Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM)
                    .build();
            }

            @Override
            public boolean isCommandAvailable(int command) {
                if (command == Player.COMMAND_SEEK_TO_NEXT
                    || command == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                    || command == Player.COMMAND_SEEK_TO_PREVIOUS
                    || command == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) {
                    return true;
                }
                return super.isCommandAvailable(command);
            }

            @Override
            public boolean hasNextMediaItem() {
                return hasNextInNativeQueue() || super.hasNextMediaItem();
            }

            @Override
            public boolean hasPreviousMediaItem() {
                return hasPrevInNativeQueue() || getCurrentPosition() > 3000 || super.hasPreviousMediaItem();
            }

            @Override
            public void seekToNext() {
                if (!playNextFromNativeQueue(true)) {
                    notifyWebview("next");
                }
            }

            @Override
            public void seekToNextMediaItem() {
                if (!playNextFromNativeQueue(true)) {
                    notifyWebview("next");
                }
            }

            @Override
            public void seekToPrevious() {
                if (!playPrevFromNativeQueue()) {
                    notifyWebview("prev");
                }
            }

            @Override
            public void seekToPreviousMediaItem() {
                if (!playPrevFromNativeQueue()) {
                    notifyWebview("prev");
                }
            }
        };

        mediaSession = new MediaSession.Builder(this, sessionPlayer)
            .setSessionActivity(pendingIntent)
            .build();

        registerNetworkCallback();
    }

    private boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            @SuppressWarnings("deprecation")
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Throwable ignored) {
            return true;
        }
    }

    private void evictStaleNetworkState(boolean clearPreloadedStreams) {
        if (clearPreloadedStreams) {
            preloadedStreams.clear();
            attachedNextVideoId = "";
        }
        prefetchExecutor.execute(() -> {
            try {
                if (streamHttpClient != null) streamHttpClient.connectionPool().evictAll();
                if (apiHttpClient != null) apiHttpClient.connectionPool().evictAll();
            } catch (Throwable ignored) {}
        });
    }

    private void pauseForNetworkLoss(long resumePosMs) {
        if (userPausedOrStopped) return;
        pausedByNetworkLoss = true;
        networkWasLost = true;
        pausedNetworkResumePosMs = Math.max(pausedNetworkResumePosMs, Math.max(0L, resumePosMs));
        cachedIsPlaying = false;
        cachedIsBuffering = true;
        lastError = "Waiting for internet...";
        releaseLocks();
        mainHandler.removeCallbacks(stateSyncRunnable);
        mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
        mainHandler.postDelayed(networkWaitTimeoutRunnable, 30L * 60L * 1000L);
        syncPlayerStateOnMainThread();
        if (isInForeground) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    String waitSig = "FG|wait|" + (currentTitle != null ? currentTitle : "") + "|" + (currentArtist != null ? currentArtist : "");
                    if (!waitSig.equals(lastNotificationSignature)) {
                        nm.notify(NOTIFICATION_ID, buildPlaybackNotification(false));
                        lastNotificationSignature = waitSig;
                    }
                }
            } catch (Throwable ignored) {}
        }
        notifyWebview("pause");
    }

    private void registerNetworkCallback() {
        try {
            connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (connectivityManager == null) return;
            playbackNetworkCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(@NonNull Network network) {
                    boolean changed = lastNetworkHandle != null && !network.equals(lastNetworkHandle);
                    boolean hadLost = networkWasLost;
                    lastNetworkHandle = network;
                    networkWasLost = false;
                    if (!hadLost && !changed) return;

                    evictStaleNetworkState(true);

                    if (pausedByNetworkLoss && !userPausedOrStopped
                        && currentVideoId != null && !currentVideoId.isEmpty()) {
                        final String vid = currentVideoId;
                        final String qual = currentQuality;
                        final String title = currentTitle;
                        final String artist = currentArtist;
                        final String art = currentArtUri;
                        final long resumeAt = pausedNetworkResumePosMs;
                        final String prevSrc = lastEngineSource;
                        pausedByNetworkLoss = false;
                        mainHandler.postDelayed(() -> {
                            if (!userPausedOrStopped && vid.equals(currentVideoId) && isNetworkAvailable()) {
                                recoverPlaybackAtPosition(vid, qual, title, artist, art, resumeAt, prevSrc, 0);
                            }
                        }, 1100);
                    } else if (!userPausedOrStopped && cachedIsPlaying && player != null) {
                        scheduleUpcomingPrefetch();
                    }
                }

                @Override
                public void onLost(@NonNull Network network) {
                    if (!isNetworkAvailable()) {
                        networkWasLost = true;
                    }
                }
            };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                lastNetworkHandle = connectivityManager.getActiveNetwork();
                connectivityManager.registerDefaultNetworkCallback(playbackNetworkCallback);
            } else {
                NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
                connectivityManager.registerNetworkCallback(req, playbackNetworkCallback);
            }
        } catch (Throwable ignored) {}
    }

    private void unregisterNetworkCallback() {
        if (connectivityManager != null && playbackNetworkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(playbackNetworkCallback);
            } catch (Throwable ignored) {}
            playbackNetworkCallback = null;
        }
    }

    private void recoverPlaybackAtPosition(
        String videoId,
        String quality,
        String title,
        String artist,
        String artUri,
        long resumePosMs,
        String prevSource
    ) {
        recoverPlaybackAtPosition(videoId, quality, title, artist, artUri, resumePosMs, prevSource, 0);
    }

    private void recoverPlaybackAtPosition(
        String videoId,
        String quality,
        String title,
        String artist,
        String artUri,
        long resumePosMs,
        String prevSource,
        int attempt
    ) {
        if (videoId == null || videoId.isEmpty()) return;
        final long mySeq = playSeq.incrementAndGet();
        consecutiveErrorRetries = 0;
        preloadedStreams.remove(videoId);
        mainHandler.post(() -> {
            if (playSeq.get() != mySeq) return;
            mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
            pausedByNetworkLoss = false;
            userPausedOrStopped = false;
            cachedIsBuffering = true;
            cachedIsPlaying = false;
            lastError = "Reconnecting...";
            acquireLocks();
            promoteToForeground(true);
            startStateSyncLoop();
        });

        resolverExecutor.execute(() -> {
            String offlineUri = getVerifiedOfflineUri(videoId);
            if (offlineUri != null) {
                if (playSeq.get() != mySeq || userPausedOrStopped) return;
                lastError = "";
                lastEngineSource = "ExoPlayer(Offline)";
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq && !userPausedOrStopped) {
                        playTrackInternal(offlineUri, title, artist, artUri, false, resumePosMs);
                    }
                });
                return;
            }
            ResolvedStream recovered = resolveStreamNative(videoId, quality, title, artist, () -> playSeq.get() != mySeq || userPausedOrStopped);
            if (playSeq.get() != mySeq || userPausedOrStopped) return;
            if (recovered != null && recovered.url != null && !recovered.url.isEmpty()) {
                cachePreloadedStream(videoId, recovered);
                lastError = "";
                lastEngineSource = recovered.source + "+Reconnect";
                activeStreamUserAgent = recovered.userAgent;
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq && !userPausedOrStopped) {
                        playTrackInternal(recovered.url, title, artist, artUri, false, resumePosMs);
                    }
                });
            } else if (!isNetworkAvailable()) {
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq && !userPausedOrStopped) {
                        pauseForNetworkLoss(resumePosMs);
                    }
                });
            } else if (attempt < 1) {
                // Newly reconnected Wi-Fi/cellular DNS can take a moment after onAvailable: retry once
                mainHandler.postDelayed(() -> {
                    if (playSeq.get() == mySeq && !userPausedOrStopped && videoId.equals(currentVideoId)) {
                        recoverPlaybackAtPosition(videoId, quality, title, artist, artUri, resumePosMs, prevSource, attempt + 1);
                    }
                }, 2200);
            } else {
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        pausedByNetworkLoss = false;
                        userPausedOrStopped = true;
                        cachedIsPlaying = false;
                        cachedIsBuffering = false;
                        lastError = "Reconnect failed";
                        syncPlayerStateOnMainThread();
                        updateForegroundNotification(false);
                        notifyWebview("error");
                    }
                });
            }
        });
    }

    @Nullable
    @Override
    public IBinder onBind(@Nullable Intent intent) {
        return localBinder;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "SonicView Music Player",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("Playback controls and background music streaming");
                channel.setShowBadge(false);
                channel.setSound(null, null);
                channel.enableVibration(false);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                NotificationManager manager = getSystemService(NotificationManager.class);
                if (manager != null) {
                    manager.createNotificationChannel(channel);
                }
            } catch (Exception ignored) {}
        }
    }

    private void initWakeAndWifiLocks() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SonicView:PlaybackWakeLock");
                wakeLock.setReferenceCounted(false);
            }
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "SonicView:PlaybackWifiLock");
                wifiLock.setReferenceCounted(false);
            }
        } catch (Exception ignored) {}
    }

    private void acquireLocks() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(180 * 60 * 1000L);
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
            if (wifiLock != null && wifiLock.isHeld()) {
                wifiLock.release();
            }
        } catch (Exception ignored) {}
    }

    private Notification buildPlaybackNotification(boolean isPlaying) {
        Intent sessionIntent = new Intent(this, MainActivity.class);
        sessionIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, sessionIntent, pFlags);

        Intent playPauseIntent = new Intent(this, SonicViewPlaybackService.class)
            .setAction(isPlaying ? "ACTION_PAUSE" : "ACTION_PLAY");
        PendingIntent playPausePending = PendingIntent.getService(this, 2, playPauseIntent, pFlags);

        Intent nextIntent = new Intent(this, SonicViewPlaybackService.class)
            .setAction("ACTION_NEXT");
        PendingIntent nextPending = PendingIntent.getService(this, 3, nextIntent, pFlags);

        Intent prevIntent = new Intent(this, SonicViewPlaybackService.class)
            .setAction("ACTION_PREV");
        PendingIntent prevPending = PendingIntent.getService(this, 1, prevIntent, pFlags);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(currentTitle != null && !currentTitle.isEmpty() ? currentTitle : "SonicView")
            .setContentText(currentArtist != null && !currentArtist.isEmpty() ? currentArtist : "Ready to play")
            .setContentIntent(pendingIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .addAction(android.R.drawable.ic_media_previous, "Previous", prevPending)
            .addAction(isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, isPlaying ? "Pause" : "Play", playPausePending)
            .addAction(android.R.drawable.ic_media_next, "Next", nextPending);

        try {
            if (mediaSession != null) {
                builder.setStyle(
                    new MediaStyleNotificationHelper.MediaStyle(mediaSession)
                        .setShowActionsInCompactView(0, 1, 2)
                );
            }
        } catch (Throwable t) {
            lastError = "MediaStyle: " + t.getClass().getSimpleName();
        }
        return builder.build();
    }

    private void promoteToForeground(boolean isPlaying) {
        String sig = "FG|" + isPlaying + "|" + (currentTitle != null ? currentTitle : "") + "|" + (currentArtist != null ? currentArtist : "");
        if (isInForeground && sig.equals(lastNotificationSignature)) {
            return;
        }
        try {
            createNotificationChannel();
            Notification notification = buildPlaybackNotification(isPlaying);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            isInForeground = true;
            lastNotificationSignature = sig;
        } catch (Throwable t) {
            lastError = "FG: " + t.getClass().getSimpleName() + ": " + t.getMessage();
        }
    }

    public synchronized void updateForegroundNotification(boolean isPlaying) {
        try {
            if (isPlaying) {
                acquireLocks();
                promoteToForeground(true);
            } else {
                releaseLocks();
                String sig = "BG|false|" + (currentTitle != null ? currentTitle : "") + "|" + (currentArtist != null ? currentArtist : "");
                if (!isInForeground && sig.equals(lastNotificationSignature)) {
                    return;
                }
                createNotificationChannel();
                Notification notification = buildPlaybackNotification(false);
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.notify(NOTIFICATION_ID, notification);
                }
                if (isInForeground) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        stopForeground(STOP_FOREGROUND_DETACH);
                    } else {
                        stopForeground(false);
                    }
                    isInForeground = false;
                }
                lastNotificationSignature = sig;
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) {
            String action = intent.getAction();
            switch (action) {
                case "ACTION_PLAY":
                    resumeAudio();
                    break;
                case "ACTION_PAUSE":
                    pauseAudio();
                    break;
                case "ACTION_NEXT":
                    if (!playNextFromNativeQueue(true)) {
                        notifyWebview("next");
                    }
                    break;
                case "ACTION_PREV":
                    if (!playPrevFromNativeQueue()) {
                        notifyWebview("prev");
                    }
                    break;
            }
        } else if (!userPausedOrStopped) {
            promoteToForeground(true);
        }
        return START_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (!userPausedOrStopped || pausedByNetworkLoss) {
            return;
        }
        releaseLocks();
        stopSelf();
    }

    // ========================================================
    // NATIVE QUEUE MANAGEMENT (SURVIVES APP CLOSE / REOPEN)
    // ========================================================

    public synchronized void setQueue(String queueJson, int startIndex) {
        if (queueJson == null || queueJson.isEmpty()) return;
        try {
            String prevSig = computeUpcomingSignature();
            JSONArray arr = new JSONArray(queueJson);
            List<QueueTrack> parsed = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", "");
                if (id.isEmpty() || id.startsWith("local_")) continue;
                QueueTrack qt = new QueueTrack(
                    id,
                    obj.optString("quality", currentQuality),
                    obj.optString("title", "SonicView"),
                    obj.optString("artist", ""),
                    sanitizeNativeArtUri(obj.optString("art", ""))
                );
                parsed.add(qt);
                if (attachedTrackMetaMap.size() > 128) attachedTrackMetaMap.clear();
                attachedTrackMetaMap.put(id, qt);
            }
            nativeQueue.clear();
            nativeQueue.addAll(parsed);
            currentQueueIndex = -1;
            if (startIndex >= 0 && startIndex < nativeQueue.size()) {
                currentQueueIndex = startIndex;
            } else {
                syncQueueIndexToVideoId(currentVideoId);
            }
            String nextSig = computeUpcomingSignature();
            if (!nextSig.equals(prevSig) || attachedNextVideoId.isEmpty()) {
                scheduleUpcomingPrefetch();
            }
        } catch (Throwable ignored) {}
    }

    public synchronized void setRepeatMode(String mode) {
        String normalized = "one".equalsIgnoreCase(mode) ? "one" : ("all".equalsIgnoreCase(mode) ? "all" : "off");
        if (normalized.equals(this.repeatMode)) return;
        this.repeatMode = normalized;
        if (player != null) {
            mainHandler.post(() -> {
                if (player != null) {
                    try {
                        player.setRepeatMode("one".equals(normalized) ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
                    } catch (Throwable ignored) {}
                }
            });
        }
        if ("one".equals(normalized)) {
            clearAttachedUpcomingMediaItems();
        } else {
            scheduleUpcomingPrefetch();
        }
    }

    public synchronized void setPlaybackFlags(boolean shuffle, boolean stopAfterTrack) {
        boolean changed = (this.shuffleEnabled != shuffle) || (this.endOfTrackStop != stopAfterTrack);
        this.shuffleEnabled = shuffle;
        this.endOfTrackStop = stopAfterTrack;
        if (!changed) return;
        if (stopAfterTrack || shuffle) {
            clearAttachedUpcomingMediaItems();
        }
        if (!stopAfterTrack) {
            scheduleUpcomingPrefetch();
        }
    }

    private String computeUpcomingSignature() {
        List<QueueTrack> targets = buildUpcomingTargets();
        if (targets.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        for (QueueTrack qt : targets) {
            sb.append(qt.id).append(',');
        }
        return sb.toString();
    }

    private QueueTrack findTrackMetadata(String videoId, MediaItem mediaItem) {
        if (videoId == null || videoId.isEmpty()) return null;
        for (QueueTrack qt : nativeQueue) {
            if (videoId.equals(qt.id)) return qt;
        }
        QueueTrack mapped = attachedTrackMetaMap.get(videoId);
        if (mapped != null) return mapped;
        if (mediaItem != null && mediaItem.mediaMetadata != null) {
            String t = mediaItem.mediaMetadata.title != null ? mediaItem.mediaMetadata.title.toString() : "SonicView";
            String a = mediaItem.mediaMetadata.artist != null ? mediaItem.mediaMetadata.artist.toString() : "";
            String art = mediaItem.mediaMetadata.artworkUri != null ? mediaItem.mediaMetadata.artworkUri.toString() : "";
            return new QueueTrack(videoId, currentQuality, t, a, art);
        }
        return null;
    }

    private void clearAttachedUpcomingMediaItems() {
        attachedNextVideoId = "";
        mainHandler.post(() -> {
            if (player == null) return;
            try {
                int curIdx = player.getCurrentMediaItemIndex();
                int count = player.getMediaItemCount();
                if (curIdx >= 0 && count > curIdx + 1) {
                    player.removeMediaItems(curIdx + 1, count);
                }
            } catch (Throwable ignored) {}
        });
    }

    private void syncQueueIndexToVideoId(String videoId) {
        if (videoId == null || videoId.isEmpty() || nativeQueue.isEmpty()) return;
        for (int i = 0; i < nativeQueue.size(); i++) {
            if (videoId.equals(nativeQueue.get(i).id)) {
                currentQueueIndex = i;
                return;
            }
        }
    }

    private boolean hasNextInNativeQueue() {
        if (nativeQueue.isEmpty()) return false;
        int idx = currentQueueIndex;
        if (idx < 0) {
            syncQueueIndexToVideoId(currentVideoId);
            idx = currentQueueIndex;
        }
        return idx >= 0 && idx + 1 < nativeQueue.size();
    }

    private boolean hasPrevInNativeQueue() {
        if (nativeQueue.isEmpty()) return false;
        int idx = currentQueueIndex;
        if (idx < 0) {
            syncQueueIndexToVideoId(currentVideoId);
            idx = currentQueueIndex;
        }
        return idx > 0;
    }

    public boolean playNextFromNativeQueue(boolean manualSkip) {
        if (nativeQueue.isEmpty()) return false;
        int idx = currentQueueIndex;
        if (idx < 0) {
            syncQueueIndexToVideoId(currentVideoId);
            idx = currentQueueIndex;
        }
        int nextIdx = idx + 1;
        if (nextIdx >= 0 && nextIdx < nativeQueue.size()) {
            currentQueueIndex = nextIdx;
            QueueTrack nextTrack = nativeQueue.get(nextIdx);
            notifyWebview((manualSkip ? "track_changed:" : "auto_next:") + nextTrack.id);
            resolveAndPlayVideo(nextTrack.id, nextTrack.quality, nextTrack.title, nextTrack.artist, nextTrack.art);
            return true;
        }
        return false;
    }

    public boolean playPrevFromNativeQueue() {
        if (player != null && cachedPositionMs > 3000) {
            seekToAudio(0);
            return true;
        }
        if (nativeQueue.isEmpty()) return false;
        int idx = currentQueueIndex;
        if (idx < 0) {
            syncQueueIndexToVideoId(currentVideoId);
            idx = currentQueueIndex;
        }
        int prevIdx = idx - 1;
        if (prevIdx >= 0 && prevIdx < nativeQueue.size()) {
            currentQueueIndex = prevIdx;
            QueueTrack prevTrack = nativeQueue.get(prevIdx);
            notifyWebview("track_changed:" + prevTrack.id);
            resolveAndPlayVideo(prevTrack.id, prevTrack.quality, prevTrack.title, prevTrack.artist, prevTrack.art);
            return true;
        }
        if (player != null) {
            seekToAudio(0);
            return true;
        }
        return false;
    }

    public String getActiveStateJson() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", currentVideoId != null ? currentVideoId : "");
            obj.put("title", currentTitle != null ? currentTitle : "");
            obj.put("artist", currentArtist != null ? currentArtist : "");
            obj.put("art", sanitizeNativeArtUri(currentArtUri));
            obj.put("isPlaying", cachedIsPlaying);
            obj.put("isBuffering", cachedIsBuffering);
            obj.put("activeEngine", !userPausedOrStopped);
            obj.put("positionMs", cachedPositionMs);
            obj.put("durationMs", cachedDurationMs);
            obj.put("queueIndex", currentQueueIndex);
            obj.put("engineSource", lastEngineSource != null ? lastEngineSource : "idle");
            return obj.toString();
        } catch (Throwable e) {
            return "{}";
        }
    }

    // ========================================================
    // NATIVE ON-DEVICE MULTI-STAGE AUDIO STREAM RESOLVER
    // ========================================================

    private void ensureNewPipeInitialized() {
        if (newPipeInitialized) return;
        synchronized (SonicViewPlaybackService.class) {
            if (!newPipeInitialized) {
                if (jsEvaluator == null) {
                    jsEvaluator = new OffscreenJsEvaluator(getApplicationContext());
                }
                JavaScript.setExternalJavaScriptInterpreter(jsEvaluator);
                NewPipe.init(NewPipeDownloaderImpl.getInstance(), new Localization("IN", "en"));
                newPipeInitialized = true;
            }
        }
    }

    public void applyRemoteClientConfig(String configJson) {
        if (configJson == null || configJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(configJson);
            applyRemoteClientConfigObject(obj);
            SharedPreferences prefs = getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(CLIENT_PREFS_KEY, configJson).apply();
        } catch (Throwable ignored) {}
    }

    private void loadSavedClientConfig() {
        try {
            SharedPreferences prefs = getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(CLIENT_PREFS_KEY, null);
            if (raw != null && !raw.isEmpty()) {
                applyRemoteClientConfigObject(new JSONObject(raw));
            }
        } catch (Throwable ignored) {}
    }

    private void applyRemoteClientConfigObject(JSONObject obj) {
        String vv = obj.optString("visionOsVersion", "");
        if (!vv.isEmpty()) visionOsClientVersion = vv;
        String vm = obj.optString("visionOsModel", "");
        if (!vm.isEmpty()) visionOsClientModel = vm;
        String vos = obj.optString("visionOsOsVersion", "");
        if (!vos.isEmpty()) visionOsOsVersion = vos;
        String vua = obj.optString("visionOsUserAgent", "");
        if (!vua.isEmpty()) visionOsClientUa = vua;
        String av = obj.optString("androidVersion", "");
        if (!av.isEmpty()) androidClientVersion = av;
        int sdk = obj.optInt("androidSdkVersion", 0);
        if (sdk > 0) androidClientSdkVersion = sdk;
        String aua = obj.optString("androidUserAgent", "");
        if (!aua.isEmpty()) androidClientUa = aua;
        String iv = obj.optString("iosVersion", "");
        if (!iv.isEmpty()) iosClientVersion = iv;
        String im = obj.optString("iosModel", "");
        if (!im.isEmpty()) iosClientModel = im;
        String ios = obj.optString("iosOsVersion", "");
        if (!ios.isEmpty()) iosClientOsVersion = ios;
        String iua = obj.optString("iosUserAgent", "");
        if (!iua.isEmpty()) iosClientUa = iua;
        String mv = obj.optString("mwebVersion", "");
        if (!mv.isEmpty()) mwebClientVersion = mv;
        String wv = obj.optString("webRemixVersion", "");
        if (!wv.isEmpty()) webRemixClientVersion = wv;
    }

    private void rememberStreamUserAgent(ResolvedStream stream) {
        if (stream == null || stream.url == null || stream.url.isEmpty()) return;
        if (urlUserAgentMap.size() > 128) {
            int removed = 0;
            for (String key : urlUserAgentMap.keySet()) {
                if (removed >= 32) break;
                urlUserAgentMap.remove(key);
                removed++;
            }
        }
        urlUserAgentMap.put(stream.url, stream.userAgent);
    }

    private Integer resolveSignatureTimestamp(String videoId) {
        if (cachedSignatureTimestamp != null) return cachedSignatureTimestamp;
        Integer scanned = fetchSignatureTimestampLightweight();
        if (scanned != null) {
            cachedSignatureTimestamp = scanned;
            return scanned;
        }
        return null;
    }

    private Integer fetchSignatureTimestampLightweight() {
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();
        try {
            String apiJs = httpGetText("https://www.youtube.com/iframe_api", NEWPIPE_UA);
            if (apiJs == null || apiJs.isEmpty()) return null;
            Matcher m = Pattern.compile("/s/player/([a-zA-Z0-9_-]+)/").matcher(apiJs);
            if (!m.find()) return null;
            String playerHash = m.group(1);
            String playerUrl = "https://www.youtube.com/s/player/" + playerHash + "/player_ias.vflset/en_US/base.js";

            okhttp3.Request req = new okhttp3.Request.Builder()
                .url(playerUrl)
                .get()
                .header("User-Agent", NEWPIPE_UA)
                .build();
            Pattern stsPattern = Pattern.compile("signatureTimestamp[:=](\\d{4,6})");
            try (Response resp = client.newCall(req).execute()) {
                if (!resp.isSuccessful() || resp.body() == null) return null;
                try (InputStream in = resp.body().byteStream()) {
                    byte[] chunk = new byte[16384];
                    String tail = "";
                    int n;
                    long total = 0L;
                    while ((n = in.read(chunk)) != -1) {
                        total += n;
                        if (total > 16L * 1024L * 1024L) break;
                        String window = tail + new String(chunk, 0, n, StandardCharsets.UTF_8);
                        Matcher sm = stsPattern.matcher(window);
                        if (sm.find()) {
                            return Integer.valueOf(sm.group(1));
                        }
                        tail = window.length() > 64 ? window.substring(window.length() - 64) : window;
                    }
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private String httpPostJson(String urlStr, String bodyJson, String userAgent, String visitorData) {
        return httpPostJson(urlStr, bodyJson, userAgent, visitorData, null);
    }

    private String httpPostJson(String urlStr, String bodyJson, String userAgent, String visitorData, String origin) {
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();
        okhttp3.Request.Builder rb = new okhttp3.Request.Builder()
            .url(urlStr)
            .post(RequestBody.create(bodyJson, JSON_MEDIA_TYPE))
            .header("Content-Type", "application/json")
            .header("User-Agent", userAgent);
        if (visitorData != null && !visitorData.isEmpty()) {
            rb.header("X-Goog-Visitor-Id", visitorData);
        }
        if (origin != null && !origin.isEmpty()) {
            rb.header("Origin", origin);
            rb.header("Referer", origin + "/");
            if ("https://music.youtube.com".equals(origin)) {
                String cookie = YtAccountManager.getInstance(this).getStoredCookie();
                if (cookie != null) {
                    String auth = YtAccountManager.computeSapisidHash(cookie, origin);
                    if (auth != null) {
                        rb.header("Cookie", cookie);
                        rb.header("Authorization", auth);
                        rb.header("X-Origin", origin);
                    }
                }
            }
        }
        try (Response resp = client.newCall(rb.build()).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return null;
            return resp.body().string();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private String getVisitorDataNative() {
        long now = System.currentTimeMillis();
        if (cachedVisitorData != null && !cachedVisitorData.isEmpty() && (now - cachedVisitorDataTs < 30 * 60 * 1000L)) {
            return cachedVisitorData;
        }
        try {
            JSONObject client = new JSONObject()
                .put("clientName", "ANDROID_VR")
                .put("clientVersion", "1.65.10")
                .put("hl", "en")
                .put("gl", "IN");
            JSONObject ctx = new JSONObject().put("client", client);
            JSONObject payload = new JSONObject().put("context", ctx);
            String resp = httpPostJson(
                "https://youtubei.googleapis.com/youtubei/v1/visitor_id?prettyPrint=false",
                payload.toString(),
                ANDROID_VR_UA,
                null
            );
            if (resp != null) {
                JSONObject json = new JSONObject(resp);
                JSONObject rc = json.optJSONObject("responseContext");
                String vd = rc != null ? rc.optString("visitorData", "") : "";
                if (vd != null && !vd.isEmpty()) {
                    cachedVisitorData = vd;
                    cachedVisitorDataTs = now;
                    return vd;
                }
            }
        } catch (Throwable ignored) {}
        return cachedVisitorData != null ? cachedVisitorData : "";
    }

    private String selectBestAudioFromJson(JSONObject streamingData, String quality, String videoId, boolean isWebClient) {
        return selectAndProbeBestAudioFromJson(streamingData, quality, videoId, isWebClient, null, null, false);
    }

    private String selectAndProbeBestAudioFromJson(
        JSONObject streamingData,
        String quality,
        String videoId,
        boolean isWebClient,
        String userAgent,
        String mediaPoToken,
        boolean deepProbe
    ) {
        if (streamingData == null) return null;
        List<JSONObject> audioFormats = new ArrayList<>();
        String[] keys = {"adaptiveFormats", "formats"};
        for (String key : keys) {
            JSONArray arr = streamingData.optJSONArray(key);
            if (arr == null) continue;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject f = arr.optJSONObject(i);
                if (f == null) continue;
                String mime = f.optString("mimeType", "");
                if (!mime.startsWith("audio/")) continue;
                String u = f.optString("url", "");
                String sc = f.optString("signatureCipher", f.optString("cipher", ""));
                if (!u.isEmpty() || !sc.isEmpty()) {
                    audioFormats.add(f);
                }
            }
        }
        if (audioFormats.isEmpty()) return null;

        Collections.sort(audioFormats, (a, b) -> Integer.compare(b.optInt("bitrate", 0), a.optInt("bitrate", 0)));

        List<JSONObject> prioritized = new ArrayList<>();
        if ("low".equals(quality) || "standard".equals(quality)) {
            for (JSONObject f : audioFormats) {
                if (f.optInt("bitrate", 0) <= 105000 && !prioritized.contains(f)) prioritized.add(f);
            }
            JSONObject tail = audioFormats.get(audioFormats.size() - 1);
            if (!prioritized.contains(tail)) prioritized.add(tail);
            // Step up to standard 128k AAC/Opus if low-bitrate itags (139/249/599/600) are 403-gated
            for (JSONObject f : audioFormats) {
                if (f.optString("mimeType", "").contains("audio/mp4") && !prioritized.contains(f)) {
                    prioritized.add(f);
                }
            }
        } else if ("normal".equals(quality) || "good".equals(quality)) {
            for (JSONObject f : audioFormats) {
                if (f.optInt("bitrate", 0) <= 170000 && f.optString("mimeType", "").contains("audio/mp4")) {
                    prioritized.add(f);
                }
            }
            for (JSONObject f : audioFormats) {
                if (f.optInt("bitrate", 0) <= 170000 && !prioritized.contains(f)) {
                    prioritized.add(f);
                }
            }
            for (JSONObject f : audioFormats) {
                if (f.optString("mimeType", "").contains("audio/mp4") && !prioritized.contains(f)) {
                    prioritized.add(f);
                }
            }
        }
        // For "high" (and any remaining fallback), audioFormats is already sorted highest bitrate first (Opus ~160k / AAC)
        for (JSONObject f : audioFormats) {
            if (!prioritized.contains(f)) {
                prioritized.add(f);
            }
        }

        int maxTries = deepProbe ? Math.min(5, prioritized.size()) : prioritized.size();
        for (int i = 0; i < maxTries; i++) {
            JSONObject f = prioritized.get(i);
            String resolved = resolveFormatUrl(f, videoId, isWebClient);
            if (resolved == null || resolved.isEmpty()) continue;
            if (mediaPoToken != null && !mediaPoToken.isEmpty() && !resolved.contains("&pot=")) {
                try {
                    resolved = resolved + "&pot=" + URLEncoder.encode(mediaPoToken, "UTF-8");
                } catch (Throwable ignored) {}
            }
            if (!deepProbe || userAgent == null || userAgent.isEmpty()) {
                return resolved;
            }
            if (probeStreamPlayable(resolved, userAgent, true)) {
                return resolved;
            }
            Log.w("SonicViewPlayback", "Format probe failed vid=" + videoId + " itag=" + f.optInt("itag", -1)
                + " mime=" + f.optString("mimeType", ""));
        }
        return null;
    }

    private static long computeJsBackoffMs(int consecutiveFails, Throwable err) {
        String msg = err != null ? String.valueOf(err.getMessage()).toLowerCase(Locale.US) : "";
        boolean transientErr = (err instanceof InterruptedException)
            || msg.contains("timed out")
            || msg.contains("timeout")
            || msg.contains("disposed");
        if (transientErr) {
            if (consecutiveFails <= 1) return 30_000L;
            if (consecutiveFails == 2) return 120_000L;
            return 15L * 60L * 1000L;
        }
        if (consecutiveFails <= 1) return 120_000L;
        if (consecutiveFails == 2) return 5L * 60L * 1000L;
        return 15L * 60L * 1000L;
    }

    private String resolveFormatUrl(JSONObject format, String videoId, boolean isWebClient) {
        if (format == null) return null;
        long now = System.currentTimeMillis();
        String direct = format.optString("url", "");
        if (!direct.isEmpty()) {
            if (isWebClient && videoId != null && !videoId.isEmpty()
                && (direct.contains("&n=") || direct.contains("?n="))
                && now >= throttlingJsDisabledUntilMs) {
                try {
                    ensureNewPipeInitialized();
                    String deobf = YoutubeJavaScriptPlayerManager.getUrlWithThrottlingParameterDeobfuscated(videoId, direct);
                    if (deobf != null && !deobf.isEmpty()) {
                        throttlingJsConsecutiveFails = 0;
                        return deobf;
                    }
                } catch (Throwable err) {
                    int fails = ++throttlingJsConsecutiveFails;
                    throttlingJsDisabledUntilMs = now + computeJsBackoffMs(fails, err);
                    try { YoutubeJavaScriptPlayerManager.clearAllCaches(); } catch (Throwable ignored2) {}
                }
            }
            return direct;
        }

        if (now < sigJsDisabledUntilMs) return null;
        String cipherRaw = format.optString("signatureCipher", format.optString("cipher", ""));
        if (cipherRaw.isEmpty() || videoId == null || videoId.isEmpty()) return null;

        try {
            Map<String, String> params = new HashMap<>();
            for (String pair : cipherRaw.split("&")) {
                int eq = pair.indexOf('=');
                if (eq > 0) {
                    String k = URLDecoder.decode(pair.substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    params.put(k, v);
                }
            }
            String baseUrl = params.get("url");
            String encSig = params.get("s");
            String sigParam = params.get("sp");
            if (sigParam == null || sigParam.isEmpty()) sigParam = "sig";
            if (baseUrl == null || baseUrl.isEmpty() || encSig == null || encSig.isEmpty()) return null;

            ensureNewPipeInitialized();
            String decSig = YoutubeJavaScriptPlayerManager.deobfuscateSignature(videoId, encSig);
            if (decSig == null || decSig.isEmpty()) return null;
            sigJsConsecutiveFails = 0;

            String sep = baseUrl.contains("?") ? "&" : "?";
            String signedUrl = baseUrl + sep + URLEncoder.encode(sigParam, "UTF-8") + "=" + URLEncoder.encode(decSig, "UTF-8");
            if (System.currentTimeMillis() >= throttlingJsDisabledUntilMs
                && (signedUrl.contains("&n=") || signedUrl.contains("?n="))) {
                try {
                    String deobf = YoutubeJavaScriptPlayerManager.getUrlWithThrottlingParameterDeobfuscated(videoId, signedUrl);
                    if (deobf != null && !deobf.isEmpty()) {
                        throttlingJsConsecutiveFails = 0;
                        return deobf;
                    }
                } catch (Throwable err) {
                    int fails = ++throttlingJsConsecutiveFails;
                    throttlingJsDisabledUntilMs = System.currentTimeMillis() + computeJsBackoffMs(fails, err);
                    try { YoutubeJavaScriptPlayerManager.clearAllCaches(); } catch (Throwable ignored2) {}
                }
            }
            return signedUrl;
        } catch (Throwable err) {
            int fails = ++sigJsConsecutiveFails;
            sigJsDisabledUntilMs = System.currentTimeMillis() + computeJsBackoffMs(fails, err);
            try { YoutubeJavaScriptPlayerManager.clearAllCaches(); } catch (Throwable ignored2) {}
            return null;
        }
    }

    private String httpGetText(String urlStr, String userAgent) {
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();
        okhttp3.Request req = new okhttp3.Request.Builder()
            .url(urlStr)
            .get()
            .header("User-Agent", userAgent)
            .build();
        try (Response resp = client.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return null;
            return resp.body().string();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private boolean probeStreamPlayable(String urlStr, String userAgent, boolean deepProbe) {
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();
        if (!deepProbe) {
            okhttp3.Request quickReq = new okhttp3.Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", userAgent)
                .header("Range", "bytes=0-2047")
                .build();
            try (Response resp = client.newCall(quickReq).execute()) {
                int code = resp.code();
                return code == 200 || code == 206;
            } catch (Throwable ignored) {
                return false;
            }
        }

        // Fire head (2KB) and mid-track (>512KB) checks concurrently so deep verification finishes in 1 RTT
        Future<Integer> midFuture = downloadWorkerExecutor.submit(() -> {
            okhttp3.Request midReq = new okhttp3.Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", userAgent)
                .header("Range", "bytes=524288-540671")
                .build();
            try (Response midResp = client.newCall(midReq).execute()) {
                return midResp.code();
            } catch (Throwable ignored) {
                return -1;
            }
        });

        long reportedLength = parseClenFromUrl(urlStr);
        okhttp3.Request headReq = new okhttp3.Request.Builder()
            .url(urlStr)
            .get()
            .header("User-Agent", userAgent)
            .header("Range", "bytes=0-2047")
            .build();
        try (Response resp = client.newCall(headReq).execute()) {
            int code = resp.code();
            if (code != 200 && code != 206) {
                midFuture.cancel(true);
                return false;
            }
            long crLen = parseTotalLengthFromContentRange(resp.header("Content-Range", ""));
            if (crLen > 0L) {
                reportedLength = crLen;
            } else if (reportedLength <= 0L && code == 200) {
                try {
                    String cl = resp.header("Content-Length");
                    if (cl != null && !cl.isEmpty()) {
                        reportedLength = Long.parseLong(cl.trim());
                    }
                } catch (Throwable ignored) {}
            }
        } catch (Throwable ignored) {
            midFuture.cancel(true);
            return false;
        }

        if (reportedLength > 0L && reportedLength <= 650_000L) {
            midFuture.cancel(true);
            return true;
        }
        try {
            int mc = midFuture.get(10, TimeUnit.SECONDS);
            if (mc == 416 && reportedLength <= 0L) {
                return true;
            }
            return mc == 200 || mc == 206;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private List<String> cleanMatchTokens(String raw) {
        if (raw == null) return Collections.emptyList();
        String txt = Html.fromHtml(raw, Html.FROM_HTML_MODE_LEGACY).toString().toLowerCase(Locale.ROOT);
        txt = txt.replaceAll("\\(.*?\\)|\\[.*?\\]", " ");
        txt = txt.replaceAll("\\b(feat|ft|featuring)\\b.*", " ");
        txt = txt.replaceAll("\\b(official|video|audio|lyrical|lyrics|full|song|music|hd|4k|uhd|visualizer)\\b", " ");
        txt = txt.replaceAll("[^a-z0-9\\s]", " ").trim();
        if (txt.isEmpty()) return Collections.emptyList();
        String[] parts = txt.split("\\s+");
        List<String> out = new ArrayList<>();
        for (String p : parts) {
            if (!p.isEmpty()) out.add(p);
        }
        return out;
    }

    private String extractCoreTitle(String raw) {
        if (raw == null) return "";
        String decoded = Html.fromHtml(raw, Html.FROM_HTML_MODE_LEGACY).toString();
        // Strip everything after pipe / em-dash / double-slash / " - " separators commonly used on YouTube
        String[] split = decoded.split("\\s*[|\\u2014\\u2013]|\\s+-\\s+|\\s*//\\s*");
        String core = (split.length > 0 && !split[0].trim().isEmpty()) ? split[0].trim() : decoded.trim();
        List<String> tokens = cleanMatchTokens(core);
        if (tokens.isEmpty()) {
            tokens = cleanMatchTokens(decoded);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < tokens.size(); i++) {
            if (i > 0) sb.append(' ');
            sb.append(tokens.get(i));
        }
        return sb.toString();
    }

    private String decryptJioSaavnUrl(String encryptedBase64, String quality) {
        if (encryptedBase64 == null || encryptedBase64.trim().isEmpty()) return null;
        try {
            SecretKeySpec keySpec = new SecretKeySpec("38346591".getBytes(StandardCharsets.UTF_8), "DES");
            Cipher cipher = Cipher.getInstance("DES/ECB/PKCS5Padding");
            cipher.init(Cipher.DECRYPT_MODE, keySpec);
            byte[] decoded = Base64.decode(encryptedBase64.trim(), Base64.DEFAULT);
            byte[] decrypted = cipher.doFinal(decoded);
            String url = new String(decrypted, StandardCharsets.UTF_8).trim();
            if ("low".equals(quality) || "standard".equals(quality)) {
                return url.replace("_320.mp4", "_96.mp4").replace("_160.mp4", "_96.mp4");
            }
            if ("normal".equals(quality) || "good".equals(quality)) {
                return url.replace("_96.mp4", "_160.mp4").replace("_320.mp4", "_160.mp4");
            }
            return url.replace("_96.mp4", "_320.mp4").replace("_160.mp4", "_320.mp4");
        } catch (Throwable ignored) {
            return null;
        }
    }

    private Set<String> extractRawWordSet(String raw) {
        if (raw == null || raw.isEmpty()) return Collections.emptySet();
        String txt = Html.fromHtml(raw, Html.FROM_HTML_MODE_LEGACY).toString().toLowerCase(Locale.ROOT);
        txt = txt.replaceAll("[^a-z0-9]+", " ").trim();
        if (txt.isEmpty()) return Collections.emptySet();
        Set<String> words = new HashSet<>();
        for (String w : txt.split("\\s+")) {
            if (!w.isEmpty()) words.add(w);
        }
        return words;
    }

    private String resolveJioSaavnStreamNative(String title, String artist, String quality) {
        String coreTitle = extractCoreTitle(title);
        List<String> qt = cleanMatchTokens(coreTitle);
        if (qt.isEmpty()) qt = cleanMatchTokens(title);
        if (qt.isEmpty()) return null;

        List<String> fullTitleTokens = cleanMatchTokens(title);
        List<String> at = cleanMatchTokens(artist);
        Set<String> queryWords = extractRawWordSet(title);
        String[] variantTags = {
            "remix", "lofi", "slowed", "reverb", "cover", "karaoke",
            "mashup", "dj", "8d", "instrumental", "acoustic", "live",
            "unplugged", "sped", "female", "male"
        };
        Set<String> nonArtistTokens = new HashSet<>(Arrays.asList(
            "unknown", "artist", "various", "coke", "studio", "topic",
            "official", "music", "records", "record", "entertainment", "vevo"
        ));

        StringBuilder qTitle = new StringBuilder();
        for (int i = 0; i < qt.size(); i++) {
            if (i > 0) qTitle.append(' ');
            qTitle.append(qt.get(i));
        }

        List<String> validArtists = new ArrayList<>();
        for (String a : at) {
            if (a.length() >= 3 && !nonArtistTokens.contains(a) && !validArtists.contains(a)) {
                validArtists.add(a);
            }
        }
        String firstArtist = validArtists.isEmpty() ? "" : validArtists.get(0);

        List<String> extraTitleArtistTokens = new ArrayList<>();
        for (String tTok : fullTitleTokens) {
            if (tTok.length() >= 4 && !qt.contains(tTok) && !nonArtistTokens.contains(tTok)
                && !extraTitleArtistTokens.contains(tTok)) {
                extraTitleArtistTokens.add(tTok);
            }
        }
        // Without any verifiable artist token, never risk substituting a wrong song by title alone.
        if (validArtists.isEmpty() && extraTitleArtistTokens.isEmpty()) {
            return null;
        }

        List<String> queries = new ArrayList<>();
        if (!firstArtist.isEmpty()) {
            queries.add(qTitle + " " + firstArtist);
        }
        queries.add(qTitle.toString());

        for (String q : queries) {
            try {
                String apiUrl = "https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&n=8&p=1&q="
                    + URLEncoder.encode(q, "UTF-8");
                String resp = httpGetText(apiUrl, CHROME_MOBILE_UA);
                if (resp == null || resp.isEmpty()) continue;
                JSONObject json = new JSONObject(resp);
                JSONArray results = json.optJSONArray("results");
                if (results == null) continue;

                String bestUrl = null;
                double bestScore = -1;
                for (int i = 0; i < results.length(); i++) {
                    JSONObject item = results.optJSONObject(i);
                    if (item == null) continue;
                    JSONObject more = item.optJSONObject("more_info");
                    String enc = more != null ? more.optString("encrypted_media_url", "") : "";
                    if (enc.isEmpty()) continue;

                    String candTitle = item.optString("title", "");
                    Set<String> candWords = extractRawWordSet(candTitle);
                    boolean variantMismatch = false;
                    for (String tag : variantTags) {
                        if (candWords.contains(tag) != queryWords.contains(tag)) {
                            variantMismatch = true;
                            break;
                        }
                    }
                    if (variantMismatch) continue;

                    List<String> ct = cleanMatchTokens(candTitle);
                    if (ct.isEmpty()) continue;
                    int hits = 0;
                    for (String w : qt) {
                        if (ct.contains(w)) hits++;
                    }
                    double ov = (double) hits / qt.size();
                    if (ov < 0.80) continue;

                    int revHits = 0;
                    for (String w : ct) {
                        if (qt.contains(w)) revHits++;
                    }
                    double ovRev = (double) revHits / ct.size();
                    if (ovRev < 0.65) {
                        List<String> ctCore = cleanMatchTokens(extractCoreTitle(candTitle));
                        if (!ctCore.isEmpty()) {
                            int coreRev = 0;
                            for (String w : ctCore) {
                                if (qt.contains(w)) coreRev++;
                            }
                            ovRev = (double) coreRev / ctCore.size();
                        }
                    }
                    if (ovRev < 0.65) continue;

                    Set<String> subWords = extractRawWordSet(item.optString("subtitle", ""));
                    int artHits = 0;
                    for (String a : validArtists) {
                        if (subWords.contains(a)) {
                            artHits++;
                        }
                    }
                    // Also check artist credits embedded in YouTube title (e.g. "Jhol | Coke Studio | Maanu x Annural Khalid")
                    int titleArtistHits = 0;
                    for (String tTok : extraTitleArtistTokens) {
                        if (subWords.contains(tTok)) {
                            titleArtistHits++;
                        }
                    }

                    // Strict artist verification: never substitute another artist's song with the same title.
                    if (artHits == 0 && titleArtistHits == 0) {
                        continue;
                    }

                    double sc = ov * 100.0 + ovRev * 35.0 + artHits * 45.0 + titleArtistHits * 35.0;
                    if (sc > bestScore) {
                        String dec = decryptJioSaavnUrl(enc, quality);
                        if (dec != null && !dec.isEmpty() && probeStreamPlayable(dec, CHROME_MOBILE_UA, true)) {
                            bestScore = sc;
                            bestUrl = dec;
                        }
                    }
                }
                if (bestUrl != null) return bestUrl;
            } catch (Throwable ignored) {}
        }
        return null;
    }

    private ResolvedStream resolveNewPipeStreamNative(String videoId, String quality) {
        try {
            ensureNewPipeInitialized();
            String watchUrl = "https://www.youtube.com/watch?v=" + videoId;
            StreamInfo streamInfo = StreamInfo.getInfo(watchUrl);
            if (streamInfo == null) return null;

            List<AudioStream> streams = streamInfo.getAudioStreams();
            if (streams == null || streams.isEmpty()) return null;

            List<AudioStream> usable = new ArrayList<>();
            for (AudioStream s : streams) {
                if (s != null && s.getContent() != null && !s.getContent().isEmpty()) {
                    usable.add(s);
                }
            }
            if (usable.isEmpty()) return null;

            Collections.sort(usable, (a, b) -> Integer.compare(b.getAverageBitrate(), a.getAverageBitrate()));

            List<AudioStream> ordered = new ArrayList<>();
            if ("low".equals(quality) || "standard".equals(quality)) {
                for (AudioStream s : usable) {
                    if (s.getAverageBitrate() > 0 && s.getAverageBitrate() <= 105) {
                        ordered.add(s);
                    }
                }
                AudioStream tail = usable.get(usable.size() - 1);
                if (!ordered.contains(tail)) ordered.add(tail);
            } else if ("normal".equals(quality) || "good".equals(quality)) {
                for (AudioStream s : usable) {
                    String fmt = s.getFormat() != null ? s.getFormat().getName().toLowerCase(Locale.ROOT) : "";
                    if (s.getAverageBitrate() <= 170 && (fmt.contains("m4a") || fmt.contains("mp4"))) {
                        ordered.add(s);
                    }
                }
                for (AudioStream s : usable) {
                    if (s.getAverageBitrate() <= 170 && !ordered.contains(s)) {
                        ordered.add(s);
                    }
                }
                for (AudioStream s : usable) {
                    String fmt = s.getFormat() != null ? s.getFormat().getName().toLowerCase(Locale.ROOT) : "";
                    if ((fmt.contains("m4a") || fmt.contains("mp4")) && !ordered.contains(s)) {
                        ordered.add(s);
                    }
                }
            }
            // For "high", usable is already sorted descending by highest bitrate
            for (AudioStream s : usable) {
                if (!ordered.contains(s)) {
                    ordered.add(s);
                }
            }

            int tries = Math.min(3, ordered.size());
            for (int i = 0; i < tries; i++) {
                String url = ordered.get(i).getContent();
                if (url == null || url.isEmpty()) continue;
                // Strictly use deepProbe = true so 300KB-capped 403 YouTube traps never poison NewPipe or preloads
                if (probeStreamPlayable(url, NEWPIPE_UA, true)) {
                    return new ResolvedStream(url, NEWPIPE_UA, "ExoPlayer(NewPipe)");
                }
                if (probeStreamPlayable(url, CHROME_MOBILE_UA, true)) {
                    return new ResolvedStream(url, CHROME_MOBILE_UA, "ExoPlayer(NewPipe)");
                }
            }
        } catch (Throwable t) {
            lastError = "NewPipe: " + t.getClass().getSimpleName();
        }
        return null;
    }

    private ResolvedStream resolveVisionOsStreamNative(String videoId, String quality, String vd) {
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();
        String visUa = visionOsClientUa;
        try {
            JSONObject visClient = new JSONObject()
                .put("clientName", "VISIONOS")
                .put("clientVersion", visionOsClientVersion)
                .put("deviceMake", "Apple")
                .put("deviceModel", visionOsClientModel)
                .put("osName", "visionOS")
                .put("osVersion", visionOsOsVersion)
                .put("platform", "MOBILE")
                .put("hl", "en")
                .put("gl", "IN");
            if (vd != null && !vd.isEmpty()) visClient.put("visitorData", vd);

            JSONObject body = new JSONObject()
                .put("context", new JSONObject().put("client", visClient))
                .put("videoId", videoId)
                .put("contentCheckOk", true)
                .put("racyCheckOk", true);

            okhttp3.Request.Builder rb = new okhttp3.Request.Builder()
                .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false&id=" + URLEncoder.encode(videoId, "UTF-8"))
                .post(RequestBody.create(body.toString(), JSON_MEDIA_TYPE))
                .header("Content-Type", "application/json")
                .header("User-Agent", visUa)
                .header("X-Goog-Api-Format-Version", "2");
            if (vd != null && !vd.isEmpty()) {
                rb.header("X-Goog-Visitor-Id", vd);
            }
            try (Response resp = client.newCall(rb.build()).execute()) {
                if (!resp.isSuccessful() || resp.body() == null) return null;
                JSONObject json = new JSONObject(resp.body().string());
                JSONObject ps = json.optJSONObject("playabilityStatus");
                if (ps != null && "OK".equals(ps.optString("status"))) {
                    recordTrackLoudnessDb(videoId, json);
                    String direct = selectAndProbeBestAudioFromJson(
                        json.optJSONObject("streamingData"), quality, videoId, false, visUa, null, true
                    );
                    if (direct != null && !direct.isEmpty()) {
                        return new ResolvedStream(direct, visUa, "ExoPlayer(YT-VIS)");
                    }
                } else {
                    Log.w("SonicViewPlayback", "VISIONOS status=" + (ps != null ? ps.optString("status") : "null")
                        + " reason=" + (ps != null ? ps.optString("reason") : "") + " vid=" + videoId);
                }
            }
        } catch (Throwable t) {
            Log.w("SonicViewPlayback", "VISIONOS err=" + t.getClass().getSimpleName() + " vid=" + videoId);
        }
        return null;
    }

    private ResolvedStream resolveInnerTubeStreamNative(String videoId, String quality, CancelCheck cancelCheck) {
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        String vd = getVisitorDataNative();
        try {
            // 0. VISIONOS direct mobile playback (no cipher, no Rhino, ~500ms, passes >512KB probe cleanly)
            ResolvedStream vis = resolveVisionOsStreamNative(videoId, quality, vd);
            if (vis != null) return vis;
            if (cancelCheck != null && cancelCheck.isCancelled()) return null;
            // Retry once with fresh visitorData if cached token turned stale
            cachedVisitorData = "";
            cachedVisitorDataTs = 0L;
            String freshVd = getVisitorDataNative();
            if (freshVd != null && !freshVd.isEmpty() && !freshVd.equals(vd)) {
                vd = freshVd;
                vis = resolveVisionOsStreamNative(videoId, quality, vd);
                if (vis != null) return vis;
            }

            // 1. WEB_REMIX & MWEB with on-device BotGuard PoToken + out-of-process V8 solver
            if (cancelCheck != null && cancelCheck.isCancelled()) return null;
            if (botGuardSession != null && !vd.isEmpty()) {
                BotGuardSession.TokenPair tokens = botGuardSession.mintTokens(videoId, vd);
                if (tokens != null && tokens.sessionToken != null && !tokens.sessionToken.isEmpty()) {
                    Integer sts = resolveSignatureTimestamp(videoId);

                    // 1a. WEB_REMIX (Music client with PoToken + signatureTimestamp)
                    JSONObject remixClient = new JSONObject()
                        .put("clientName", "WEB_REMIX")
                        .put("clientVersion", webRemixClientVersion)
                        .put("visitorData", vd)
                        .put("hl", "en")
                        .put("gl", "IN");
                    JSONObject remixBody = new JSONObject()
                        .put("context", new JSONObject().put("client", remixClient))
                        .put("serviceIntegrityDimensions", new JSONObject().put("poToken", tokens.sessionToken))
                        .put("videoId", videoId);
                    if (sts != null) {
                        remixBody.put("playbackContext", new JSONObject().put(
                            "contentPlaybackContext", new JSONObject().put("signatureTimestamp", sts)
                        ));
                    }
                    String respRemix = httpPostJson(
                        "https://music.youtube.com/youtubei/v1/player?prettyPrint=false",
                        remixBody.toString(),
                        NEWPIPE_UA,
                        vd,
                        "https://music.youtube.com"
                    );
                    if (respRemix != null) {
                        JSONObject json = new JSONObject(respRemix);
                        JSONObject ps = json.optJSONObject("playabilityStatus");
                        if (ps != null && "OK".equals(ps.optString("status"))) {
                            recordTrackLoudnessDb(videoId, json);
                            String direct = selectAndProbeBestAudioFromJson(
                                json.optJSONObject("streamingData"), quality, videoId, true, NEWPIPE_UA, tokens.mediaToken, true
                            );
                            if (direct != null && !direct.isEmpty()) {
                                return new ResolvedStream(direct, NEWPIPE_UA, "ExoPlayer(YTM-WEB)");
                            }
                        }
                    }

                    if (cancelCheck != null && cancelCheck.isCancelled()) return null;
                    // 1b. MWEB (Mobile Web client with PoToken + signatureTimestamp)
                    JSONObject mwebClient = new JSONObject()
                        .put("clientName", "MWEB")
                        .put("clientVersion", mwebClientVersion)
                        .put("visitorData", vd)
                        .put("hl", "en")
                        .put("gl", "IN");

                    JSONObject mwebBody = new JSONObject()
                        .put("context", new JSONObject().put("client", mwebClient))
                        .put("serviceIntegrityDimensions", new JSONObject().put("poToken", tokens.sessionToken))
                        .put("videoId", videoId);
                    if (sts != null) {
                        mwebBody.put("playbackContext", new JSONObject().put(
                            "contentPlaybackContext", new JSONObject().put("signatureTimestamp", sts)
                        ));
                    }

                    String resp4 = httpPostJson(
                        "https://m.youtube.com/youtubei/v1/player?prettyPrint=false",
                        mwebBody.toString(),
                        MWEB_UA,
                        vd,
                        "https://m.youtube.com"
                    );
                    if (resp4 != null) {
                        JSONObject json = new JSONObject(resp4);
                        JSONObject ps = json.optJSONObject("playabilityStatus");
                        if (ps != null && "OK".equals(ps.optString("status"))) {
                            recordTrackLoudnessDb(videoId, json);
                            String direct = selectAndProbeBestAudioFromJson(
                                json.optJSONObject("streamingData"), quality, videoId, true, MWEB_UA, tokens.mediaToken, true
                            );
                            if (direct != null && !direct.isEmpty()) {
                                return new ResolvedStream(direct, MWEB_UA, "ExoPlayer(YT-MWEB)");
                            }
                        }
                    }
                }
            }

            if (cancelCheck != null && cancelCheck.isCancelled()) return null;
            // 2. ANDROID (verified via deep un-ranged + >512KB probe so 300KB traps are rejected)
            JSONObject andClient = new JSONObject()
                .put("clientName", "ANDROID")
                .put("clientVersion", androidClientVersion)
                .put("androidSdkVersion", androidClientSdkVersion)
                .put("hl", "en")
                .put("gl", "IN");
            if (!vd.isEmpty()) andClient.put("visitorData", vd);

            JSONObject andBody = new JSONObject()
                .put("context", new JSONObject().put("client", andClient))
                .put("videoId", videoId);

            String resp2 = httpPostJson(
                "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false",
                andBody.toString(),
                androidClientUa,
                vd
            );
            if (resp2 != null) {
                JSONObject json = new JSONObject(resp2);
                JSONObject ps = json.optJSONObject("playabilityStatus");
                if (ps != null && "OK".equals(ps.optString("status"))) {
                    recordTrackLoudnessDb(videoId, json);
                    String direct = selectAndProbeBestAudioFromJson(
                        json.optJSONObject("streamingData"), quality, videoId, false, androidClientUa, null, true
                    );
                    if (direct != null && !direct.isEmpty()) {
                        return new ResolvedStream(direct, androidClientUa, "ExoPlayer(YT-AND)");
                    }
                } else {
                    Log.w("SonicViewPlayback", "ANDROID status=" + (ps != null ? ps.optString("status") : "null") + " vid=" + videoId);
                }
            }

            if (cancelCheck != null && cancelCheck.isCancelled()) return null;
            // 3. IOS
            JSONObject iosClient = new JSONObject()
                .put("clientName", "IOS")
                .put("clientVersion", iosClientVersion)
                .put("deviceMake", "Apple")
                .put("deviceModel", iosClientModel)
                .put("osName", "iPhone")
                .put("osVersion", iosClientOsVersion)
                .put("hl", "en")
                .put("gl", "IN");
            if (!vd.isEmpty()) iosClient.put("visitorData", vd);

            JSONObject iosBody = new JSONObject()
                .put("context", new JSONObject().put("client", iosClient))
                .put("videoId", videoId);

            String resp3 = httpPostJson(
                "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false",
                iosBody.toString(),
                iosClientUa,
                vd
            );
            if (resp3 != null) {
                JSONObject json = new JSONObject(resp3);
                JSONObject ps = json.optJSONObject("playabilityStatus");
                if (ps != null && "OK".equals(ps.optString("status"))) {
                    recordTrackLoudnessDb(videoId, json);
                    String direct = selectAndProbeBestAudioFromJson(
                        json.optJSONObject("streamingData"), quality, videoId, false, iosClientUa, null, true
                    );
                    if (direct != null && !direct.isEmpty()) {
                        return new ResolvedStream(direct, iosClientUa, "ExoPlayer(YT-IOS)");
                    }
                } else {
                    Log.w("SonicViewPlayback", "IOS status=" + (ps != null ? ps.optString("status") : "null") + " vid=" + videoId);
                }
            }

            if (cancelCheck != null && cancelCheck.isCancelled()) return null;
            // 4. ANDROID_VR (last fallback; verified via deep probe so 300KB-only traps are rejected)
            JSONObject vrClient = new JSONObject()
                .put("clientName", "ANDROID_VR")
                .put("clientVersion", "1.65.10")
                .put("deviceMake", "Oculus")
                .put("deviceModel", "Quest 3")
                .put("osName", "Android")
                .put("osVersion", "12L")
                .put("androidSdkVersion", 32)
                .put("hl", "en")
                .put("gl", "IN");
            if (!vd.isEmpty()) vrClient.put("visitorData", vd);

            JSONObject vrBody = new JSONObject()
                .put("context", new JSONObject().put("client", vrClient))
                .put("videoId", videoId);

            String respVr = httpPostJson(
                "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false",
                vrBody.toString(),
                ANDROID_VR_UA,
                vd
            );
            if (respVr != null) {
                JSONObject json = new JSONObject(respVr);
                JSONObject ps = json.optJSONObject("playabilityStatus");
                if (ps != null && "OK".equals(ps.optString("status"))) {
                    recordTrackLoudnessDb(videoId, json);
                    String direct = selectAndProbeBestAudioFromJson(
                        json.optJSONObject("streamingData"), quality, videoId, false, ANDROID_VR_UA, null, true
                    );
                    if (direct != null && !direct.isEmpty()) {
                        return new ResolvedStream(direct, ANDROID_VR_UA, "ExoPlayer(YT-VR)");
                    }
                } else {
                    Log.w("SonicViewPlayback", "ANDROID_VR status=" + (ps != null ? ps.optString("status") : "null") + " vid=" + videoId);
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    private ResolvedStream resolveRecoveryStreamNative(
        String videoId,
        String quality,
        String title,
        String artist,
        String failedSource,
        CancelCheck cancelCheck
    ) {
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        if (failedSource == null || !failedSource.contains("CDN")) {
            String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
            if (cdnUrl != null && !cdnUrl.isEmpty()) {
                return new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)");
            }
        }
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        ResolvedStream it = resolveInnerTubeStreamNative(videoId, quality, cancelCheck);
        if (it != null) return it;
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        return resolveNewPipeStreamNative(videoId, quality);
    }

    private ResolvedStream resolveStreamNative(String videoId, String quality, String title, String artist) {
        return resolveStreamNative(videoId, quality, title, artist, null);
    }

    private ResolvedStream resolveStreamNative(String videoId, String quality, String title, String artist, CancelCheck cancelCheck) {
        if (videoId == null || videoId.isEmpty() || videoId.startsWith("local_")) {
            return null;
        }
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        if (videoId.startsWith("jiosaavn:")) {
            String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
            if (cdnUrl != null && !cdnUrl.isEmpty()) {
                ResolvedStream cdn = new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)");
                rememberStreamUserAgent(cdn);
                return cdn;
            }
            return null;
        }
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        // 1. Direct InnerTube API first (fast pooled JSON + PoToken, keeps HTML extraction off hot path)
        ResolvedStream it = resolveInnerTubeStreamNative(videoId, quality, cancelCheck);
        if (it != null) {
            rememberStreamUserAgent(it);
            return it;
        }

        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        // 2. Hardened On-Device Failsafe (NewPipeExtractor on exact clicked videoId)
        ResolvedStream np = resolveNewPipeStreamNative(videoId, quality);
        if (np != null) {
            rememberStreamUserAgent(np);
            return np;
        }

        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        // 3. Final Matched CDN Fallback (JioSaavn AAC 320k) - ONLY when exact videoId extractors fail,
        // and strictly verified by artist + track title/variant matching.
        String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
        if (cdnUrl != null && !cdnUrl.isEmpty()) {
            ResolvedStream cdn = new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)");
            rememberStreamUserAgent(cdn);
            return cdn;
        }
        return null;
    }

    private String getVerifiedOfflineUri(String videoId) {
        if (videoId == null || videoId.isEmpty() || videoId.startsWith("local_")) return null;
        try {
            String safeId = sanitizeOfflineId(videoId);
            File f = new File(new File(getFilesDir(), "offline_audio"), safeId + ".m4a");
            if (f.exists() && f.isFile() && f.length() >= 16384L) {
                return Uri.fromFile(f).toString();
            }
        } catch (Throwable ignored) {}
        return null;
    }

    public void resolveAndPlayVideo(String videoId, String quality, String title, String artist, String artUri) {
        final long mySeq = playSeq.incrementAndGet();
        consecutiveErrorRetries = 0;
        pausedByNetworkLoss = false;
        pausedNetworkResumePosMs = 0L;
        mainHandler.post(() -> {
            this.currentVideoId = videoId != null ? videoId : "";
            this.currentQuality = (quality != null && !quality.isEmpty()) ? quality : "high";
            this.currentTitle = title != null ? title : "SonicView";
            this.currentArtist = artist != null ? artist : "";
            this.currentArtUri = sanitizeNativeArtUri(artUri);
            this.userPausedOrStopped = false;
            this.cachedIsBuffering = true;
            this.cachedIsPlaying = false;
            this.cachedPositionMs = 0;
            this.cachedDurationMs = 0;
            if (this.currentVideoId.equals(this.nextVideoId)) {
                this.nextVideoId = "";
            }
            this.attachedNextVideoId = "";
            if (player != null) {
                try {
                    releaseCrossfadePlayer();
                    player.pause();
                } catch (Exception ignored) {}
            }
            syncQueueIndexToVideoId(this.currentVideoId);
            if (!isInForeground) {
                try {
                    Intent serviceIntent = new Intent(this, SonicViewPlaybackService.class);
                    ContextCompat.startForegroundService(this, serviceIntent);
                } catch (Exception ignored) {}
            }
            acquireLocks();
            promoteToForeground(true);
        });

        resolverExecutor.execute(() -> {
            String offlineUri = getVerifiedOfflineUri(videoId);
            if (offlineUri != null) {
                if (playSeq.get() != mySeq) return;
                lastError = "";
                lastEngineSource = "ExoPlayer(Offline)";
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        playTrackInternal(offlineUri, title, artist, artUri, false);
                    }
                });
                return;
            }

            PreloadedStream pre = (videoId != null) ? preloadedStreams.get(videoId) : null;
            ResolvedStream resolved = null;
            if (pre != null && (System.currentTimeMillis() - pre.resolvedAtMs) < 15 * 60 * 1000L) {
                resolved = pre.stream;
            } else if (videoId != null && !videoId.isEmpty() && !videoId.startsWith("local_")) {
                InFlightResolve tracker = new InFlightResolve();
                InFlightResolve existingFlight = inFlightResolves.putIfAbsent(videoId, tracker);
                if (existingFlight != null) {
                    try {
                        existingFlight.latch.await(12, TimeUnit.SECONDS);
                    } catch (InterruptedException ignored) {
                        Thread.currentThread().interrupt();
                    }
                    resolved = existingFlight.result;
                }
                if (resolved == null) {
                    try {
                        resolved = resolveStreamNative(videoId, quality, title, artist, () -> playSeq.get() != mySeq);
                        if (resolved != null && resolved.url != null && !resolved.url.isEmpty()) {
                            tracker.result = resolved;
                            cachePreloadedStream(videoId, resolved);
                        }
                    } finally {
                        tracker.latch.countDown();
                        inFlightResolves.remove(videoId, tracker);
                    }
                }
            }
            if (playSeq.get() != mySeq) return;
            if (resolved != null && resolved.url != null && !resolved.url.isEmpty()) {
                final ResolvedStream finalResolved = resolved;
                lastError = "";
                lastEngineSource = (pre != null && finalResolved == pre.stream)
                    ? finalResolved.source + "+Cache"
                    : finalResolved.source;
                activeStreamUserAgent = finalResolved.userAgent;
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        playTrackInternal(finalResolved.url, title, artist, artUri, false);
                    }
                });
            } else {
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        if (!isNetworkAvailable()) {
                            pauseForNetworkLoss(0L);
                        } else {
                            lastEngineSource = "Fallback(IFrame)";
                            if (lastError == null || lastError.isEmpty()) lastError = "Track not on direct CDN/YT";
                            userPausedOrStopped = true;
                            cachedIsBuffering = false;
                            updateForegroundNotification(false);
                            notifyWebview("error");
                        }
                    }
                });
            }
        });
    }

    private void cachePreloadedStream(String videoId, ResolvedStream stream) {
        if (videoId == null || videoId.isEmpty() || stream == null || stream.url == null || stream.url.isEmpty()) return;
        if (preloadedStreams.size() > 24) {
            String oldestKey = null;
            long oldestTs = Long.MAX_VALUE;
            for (Map.Entry<String, PreloadedStream> e : preloadedStreams.entrySet()) {
                if (e.getValue() != null && e.getValue().resolvedAtMs < oldestTs) {
                    oldestTs = e.getValue().resolvedAtMs;
                    oldestKey = e.getKey();
                }
            }
            if (oldestKey != null) preloadedStreams.remove(oldestKey);
        }
        preloadedStreams.put(videoId, new PreloadedStream(stream, System.currentTimeMillis()));
    }

    public synchronized void setNextTrackInfo(String videoId, String quality, String title, String artist, String artUri) {
        String cleanVid = videoId != null ? videoId : "";
        String cleanQual = quality != null ? quality : "high";
        boolean unchanged = cleanVid.equals(this.nextVideoId) && cleanQual.equals(this.nextQuality);
        this.nextVideoId = cleanVid;
        this.nextQuality = cleanQual;
        this.nextTitle = title != null ? title : "";
        this.nextArtist = artist != null ? artist : "";
        this.nextArtUri = sanitizeNativeArtUri(artUri);
        if (!cleanVid.isEmpty()) {
            attachedTrackMetaMap.put(cleanVid, new QueueTrack(cleanVid, cleanQual, this.nextTitle, this.nextArtist, this.nextArtUri));
        }
        if (unchanged && (!cleanVid.isEmpty() ? cleanVid.equals(attachedNextVideoId) : attachedNextVideoId.isEmpty())) {
            return;
        }
        scheduleUpcomingPrefetch();
    }

    private List<QueueTrack> buildUpcomingTargets() {
        List<QueueTrack> targets = new ArrayList<>();
        HashSet<String> seen = new HashSet<>();
        String activeVid = currentVideoId != null ? currentVideoId : "";

        if (nextVideoId != null && !nextVideoId.isEmpty() && !nextVideoId.equals(activeVid)) {
            QueueTrack explicitNext = new QueueTrack(nextVideoId, nextQuality, nextTitle, nextArtist, nextArtUri);
            targets.add(explicitNext);
            seen.add(nextVideoId);
        }

        int size = nativeQueue.size();
        if (size > 0) {
            int idx = currentQueueIndex;
            if (idx < 0) {
                syncQueueIndexToVideoId(activeVid);
                idx = currentQueueIndex;
            }
            if (idx >= 0) {
                boolean wrap = "all".equals(repeatMode);
                int maxSteps = wrap ? Math.min(size, PREFETCH_LOOKAHEAD_TRACKS + 2) : Math.min(size - 1 - idx, PREFETCH_LOOKAHEAD_TRACKS + 2);
                for (int step = 1; step <= maxSteps && targets.size() < PREFETCH_LOOKAHEAD_TRACKS; step++) {
                    int candidateIdx = idx + step;
                    if (candidateIdx >= size) {
                        if (!wrap) break;
                        candidateIdx = candidateIdx % size;
                    }
                    QueueTrack qt = nativeQueue.get(candidateIdx);
                    if (qt == null || qt.id.isEmpty() || qt.id.equals(activeVid) || seen.contains(qt.id)) continue;
                    targets.add(qt);
                    seen.add(qt.id);
                }
            }
        }
        return targets;
    }

    private void scheduleUpcomingPrefetch() {
        final long myEpoch = prefetchEpoch.incrementAndGet();
        final long myPlaySeq = playSeq.get();
        final List<QueueTrack> targets = buildUpcomingTargets();
        if (targets.isEmpty()) {
            clearAttachedUpcomingMediaItems();
            return;
        }

        prefetchExecutor.execute(() -> {
            for (int slot = 0; slot < targets.size(); slot++) {
                if (prefetchEpoch.get() != myEpoch || playSeq.get() != myPlaySeq
                    || userPausedOrStopped || activeOfflineDownloads.get() > 0) {
                    return;
                }
                prefetchSingleTrack(targets.get(slot), slot, myEpoch, myPlaySeq);
            }
        });
    }

    private void prefetchSingleTrack(QueueTrack track, int slotIndex, long myEpoch, long expectedPlaySeq) {
        if (track == null || track.id == null || track.id.isEmpty() || track.id.startsWith("local_")) return;
        if (activeOfflineDownloads.get() > 0) return;

        try {
            attachedTrackMetaMap.put(track.id, track);
            String offlineUri = getVerifiedOfflineUri(track.id);
            if (offlineUri != null) {
                if (slotIndex == 0) {
                    attachNextMediaItemGaplessly(track, offlineUri, CHROME_MOBILE_UA, expectedPlaySeq, myEpoch);
                }
                return;
            }
            if (!isNetworkAvailable()) {
                return;
            }

            PreloadedStream existing = preloadedStreams.get(track.id);
            ResolvedStream resolved = (existing != null && (System.currentTimeMillis() - existing.resolvedAtMs) < 15 * 60 * 1000L)
                ? existing.stream
                : resolveStreamNative(track.id, track.quality, track.title, track.artist,
                    () -> prefetchEpoch.get() != myEpoch || playSeq.get() != expectedPlaySeq || userPausedOrStopped);

            if (resolved == null || resolved.url == null || resolved.url.isEmpty()) return;
            if (prefetchEpoch.get() != myEpoch || playSeq.get() != expectedPlaySeq) return;

            rememberStreamUserAgent(resolved);
            final long targetCacheBytes = (slotIndex == 0) ? PREFETCH_BYTES_IMMEDIATE_NEXT : PREFETCH_BYTES_LOOKAHEAD;
            boolean cacheVerified = true;
            if (cacheDataSourceFactory != null && downloadCache != null) {
                cacheVerified = false;
                DataSpec dataSpec = new DataSpec.Builder()
                    .setUri(Uri.parse(resolved.url))
                    .setHttpRequestHeaders(Collections.singletonMap("User-Agent", resolved.userAgent))
                    .build();
                final CacheWriter[] holder = new CacheWriter[1];
                final long[] cachedBytes = new long[1];
                holder[0] = new CacheWriter(
                    cacheDataSourceFactory.createDataSourceForDownloading(),
                    dataSpec,
                    null,
                    (requestLength, bytesDone, newBytesCached) -> {
                        cachedBytes[0] = bytesDone;
                        if (prefetchEpoch.get() != myEpoch
                            || playSeq.get() != expectedPlaySeq
                            || activeOfflineDownloads.get() > 0
                            || bytesDone >= targetCacheBytes) {
                            if (holder[0] != null) holder[0].cancel();
                        }
                    }
                );
                try {
                    holder[0].cache();
                    cacheVerified = true;
                } catch (Throwable cacheErr) {
                    // Stopping early once target/usable chunk is cached is expected; <128KB indicates a 403/IO trap
                    cacheVerified = cachedBytes[0] >= 128L * 1024L;
                }
            }
            if (cacheVerified && prefetchEpoch.get() == myEpoch && playSeq.get() == expectedPlaySeq) {
                cachePreloadedStream(track.id, resolved);
                if (slotIndex == 0) {
                    attachNextMediaItemGaplessly(track, resolved.url, resolved.userAgent, expectedPlaySeq, myEpoch);
                }
            } else if (!cacheVerified) {
                preloadedStreams.remove(track.id);
            }
        } catch (Throwable ignored) {
            preloadedStreams.remove(track.id);
        }
    }

    private void attachNextMediaItemGaplessly(
        QueueTrack nextTrack,
        String playableUrl,
        String userAgent,
        long expectedPlaySeq,
        long expectedEpoch
    ) {
        if (nextTrack == null || playableUrl == null || !isAllowedPlaybackUri(playableUrl)) return;
        mainHandler.post(() -> {
            if (player == null || userPausedOrStopped || endOfTrackStop || "one".equals(repeatMode)) return;
            if (shuffleEnabled && !nextTrack.id.equals(nextVideoId)) return;
            if (playSeq.get() != expectedPlaySeq || prefetchEpoch.get() != expectedEpoch) return;
            if (nextTrack.id.equals(currentVideoId)) return;

            int state = player.getPlaybackState();
            if (state != Player.STATE_READY && state != Player.STATE_BUFFERING) return;

            try {
                int curIdx = player.getCurrentMediaItemIndex();
                if (curIdx < 0) return;
                int count = player.getMediaItemCount();
                if (count > curIdx + 1) {
                    MediaItem existingNext = player.getMediaItemAt(curIdx + 1);
                    if (existingNext != null && nextTrack.id.equals(existingNext.mediaId)) {
                        attachedNextVideoId = nextTrack.id;
                        return;
                    }
                    player.removeMediaItems(curIdx + 1, count);
                }
                if (userAgent != null && !userAgent.isEmpty()) {
                    urlUserAgentMap.put(playableUrl, userAgent);
                }
                MediaItem nextItem = buildMediaItem(nextTrack.id, playableUrl, nextTrack.title, nextTrack.artist, nextTrack.art);
                player.addMediaItem(nextItem);
                attachedNextVideoId = nextTrack.id;
            } catch (Throwable ignored) {}
        });
    }

    // ========================================================
    // NATIVE OKHTTP OFFLINE DOWNLOADER (ZERO WEBVIEW / ZERO PROXY)
    // ========================================================

    private static String sanitizeOfflineId(String id) {
        if (id == null || id.isEmpty()) return "track";
        return id.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    public int getOfflineDownloadProgress(String videoId) {
        if (videoId == null || videoId.isEmpty()) return -1;
        Integer val = offlineDownloadProgress.get(videoId);
        return val != null ? val : -1;
    }

    public boolean hasOfflineTrackNative(String videoId) {
        return getVerifiedOfflineUri(videoId) != null;
    }

    private static long parseTotalLengthFromContentRange(String contentRange) {
        if (contentRange == null) return -1L;
        int slash = contentRange.lastIndexOf('/');
        if (slash < 0 || slash >= contentRange.length() - 1) return -1L;
        String tail = contentRange.substring(slash + 1).trim();
        if ("*".equals(tail)) return -1L;
        try {
            return Long.parseLong(tail);
        } catch (Throwable ignored) {
            return -1L;
        }
    }

    private static long parseClenFromUrl(String url) {
        if (url == null || url.isEmpty()) return -1L;
        try {
            String clen = Uri.parse(url).getQueryParameter("clen");
            if (clen != null && !clen.isEmpty()) {
                long parsed = Long.parseLong(clen.trim());
                return parsed > 0L ? parsed : -1L;
            }
        } catch (Throwable ignored) {}
        return -1L;
    }

    private void updateOfflineProgressMonotonic(String videoId, AtomicInteger lastPct, long doneBytes, long totalBytes) {
        if (videoId == null || videoId.isEmpty()) return;
        int pct;
        if (totalBytes > 0L) {
            pct = (int) Math.min(97L, Math.max(10L, (doneBytes * 87L) / totalBytes + 10L));
        } else {
            pct = (int) Math.min(92L, 12L + (doneBytes / 65536L));
        }
        int prev = lastPct.get();
        while (pct > prev) {
            if (lastPct.compareAndSet(prev, pct)) {
                offlineDownloadProgress.put(videoId, pct);
                break;
            }
            prev = lastPct.get();
        }
    }

    private long downloadSingleStreamFallback(ResolvedStream stream, File tmpAudio, OkHttpClient dlClient, String videoId, AtomicInteger lastPct) throws Exception {
        if (tmpAudio.exists()) tmpAudio.delete();
        String ua = stream.userAgent != null ? stream.userAgent : CHROME_MOBILE_UA;
        okhttp3.Request audioReq = new okhttp3.Request.Builder()
            .url(stream.url)
            .get()
            .header("User-Agent", ua)
            .build();

        long written = 0L;
        long totalLen = -1L;
        try (Response resp = dlClient.newCall(audioReq).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) {
                return -resp.code();
            }
            String ctype = resp.header("Content-Type", "");
            if (ctype != null && ctype.toLowerCase(Locale.ROOT).contains("text/html")) {
                return -1L;
            }
            totalLen = resp.body().contentLength();
            try (InputStream in = resp.body().byteStream();
                 FileOutputStream fos = new FileOutputStream(tmpAudio)) {
                byte[] buf = new byte[65536];
                int read;
                while ((read = in.read(buf)) != -1) {
                    fos.write(buf, 0, read);
                    written += read;
                    updateOfflineProgressMonotonic(videoId, lastPct, written, totalLen);
                }
                fos.flush();
            }
        }
        if (written < 16384L) return -1L;
        if (totalLen > 0L && written < (long) (totalLen * 0.90)) {
            return -1L;
        }
        return written;
    }

    private boolean fetchSingleRangeChunk(
        String url,
        String ua,
        long chunkStart,
        long chunkEnd,
        FileChannel channel,
        AtomicLong discoveredTotalLen,
        AtomicLong totalDownloaded,
        AtomicInteger lastPct,
        AtomicBoolean abortRequested,
        String videoId,
        OkHttpClient dlClient
    ) {
        for (int attempt = 0; attempt < 3 && !abortRequested.get(); attempt++) {
            long chunkWritten = 0L;
            try {
                okhttp3.Request chunkReq = new okhttp3.Request.Builder()
                    .url(url)
                    .get()
                    .header("User-Agent", ua)
                    .header("Range", "bytes=" + chunkStart + "-" + chunkEnd)
                    .build();
                try (Response resp = dlClient.newCall(chunkReq).execute()) {
                    if (resp.code() == 416) {
                        return true;
                    }
                    if (!resp.isSuccessful() || resp.body() == null) {
                        if (resp.code() == 403 || resp.code() == 404 || resp.code() == 410) {
                            abortRequested.set(true);
                            return false;
                        }
                        continue;
                    }
                    String ctype = resp.header("Content-Type", "");
                    if (ctype != null && ctype.toLowerCase(Locale.ROOT).contains("text/html")) {
                        abortRequested.set(true);
                        return false;
                    }
                    if (resp.code() == 200) {
                        // Server ignored Range and returned full body instead of 206
                        return false;
                    }
                    long crTotal = parseTotalLengthFromContentRange(resp.header("Content-Range", ""));
                    if (crTotal > 0L) {
                        discoveredTotalLen.set(crTotal);
                    }
                    long knownTotal = discoveredTotalLen.get();
                    long effectiveEnd = (knownTotal > 0L) ? Math.min(chunkEnd, knownTotal - 1L) : chunkEnd;
                    long expectedLen = Math.max(0L, effectiveEnd - chunkStart + 1L);

                    try (InputStream in = resp.body().byteStream()) {
                        byte[] buf = new byte[65536];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            if (abortRequested.get()) {
                                totalDownloaded.addAndGet(-chunkWritten);
                                return false;
                            }
                            long remainingAllowed = expectedLen - chunkWritten;
                            int toWrite = (remainingAllowed > 0L && read > remainingAllowed) ? (int) remainingAllowed : read;
                            if (toWrite > 0) {
                                ByteBuffer bb = ByteBuffer.wrap(buf, 0, toWrite);
                                long writePos = chunkStart + chunkWritten;
                                while (bb.hasRemaining()) {
                                    writePos += channel.write(bb, writePos);
                                }
                                chunkWritten += toWrite;
                                long doneNow = totalDownloaded.addAndGet(toWrite);
                                updateOfflineProgressMonotonic(videoId, lastPct, doneNow, discoveredTotalLen.get());
                            }
                            if (chunkWritten >= expectedLen) break;
                        }
                    }
                    knownTotal = discoveredTotalLen.get();
                    if (chunkWritten >= expectedLen || (knownTotal > 0L && chunkStart + chunkWritten >= knownTotal)) {
                        return true;
                    }
                }
            } catch (Throwable ignored) {}
            if (chunkWritten > 0L) {
                totalDownloaded.addAndGet(-chunkWritten);
            }
            try { Thread.sleep(60L * (attempt + 1)); } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                return false;
            }
        }
        return false;
    }

    private long downloadResolvedStreamToFile(ResolvedStream stream, File tmpAudio, OkHttpClient dlClient, String videoId) throws Exception {
        if (stream == null || stream.url == null || stream.url.isEmpty()) return -1L;
        if (tmpAudio.exists()) tmpAudio.delete();

        final long startTimeMs = System.currentTimeMillis();
        final String ua = stream.userAgent != null ? stream.userAgent : CHROME_MOBILE_UA;
        final long chunkSize = 524288L;
        final int maxWorkers = 8;

        AtomicInteger lastPct = new AtomicInteger(10);
        long knownTotal = parseClenFromUrl(stream.url);

        if (knownTotal > 0L && knownTotal <= chunkSize) {
            long singleRes = downloadSingleStreamFallback(stream, tmpAudio, dlClient, videoId, lastPct);
            if (singleRes >= 16384L) return singleRes;
        }

        // Fast parallel download using FileChannel + HTTP/1.1 multi-connection Range workers
        if (knownTotal > chunkSize) {
            int totalChunks = (int) ((knownTotal + chunkSize - 1L) / chunkSize);
            int workerCount = Math.min(maxWorkers, totalChunks);
            AtomicLong discoveredTotalLen = new AtomicLong(knownTotal);
            AtomicLong totalDownloaded = new AtomicLong(0L);
            AtomicInteger nextChunkIdx = new AtomicInteger(0);
            AtomicBoolean abortRequested = new AtomicBoolean(false);
            AtomicBoolean allOk = new AtomicBoolean(true);

            try (RandomAccessFile raf = new RandomAccessFile(tmpAudio, "rw")) {
                raf.setLength(knownTotal);
                try (FileChannel channel = raf.getChannel()) {
                    List<Future<?>> workers = new ArrayList<>(workerCount);
                    for (int w = 0; w < workerCount; w++) {
                        workers.add(downloadWorkerExecutor.submit(() -> {
                            while (!abortRequested.get()) {
                                int idx = nextChunkIdx.getAndIncrement();
                                if (idx >= totalChunks) break;
                                long curTotal = discoveredTotalLen.get();
                                long start = (long) idx * chunkSize;
                                if (curTotal > 0L && start >= curTotal) break;
                                long end = Math.min(start + chunkSize - 1L, curTotal - 1L);
                                boolean ok = fetchSingleRangeChunk(
                                    stream.url, ua, start, end, channel,
                                    discoveredTotalLen, totalDownloaded, lastPct,
                                    abortRequested, videoId, dlClient
                                );
                                if (!ok) {
                                    allOk.set(false);
                                    abortRequested.set(true);
                                    break;
                                }
                            }
                        }));
                    }
                    for (Future<?> f : workers) {
                        try { f.get(); } catch (Throwable t) {
                            allOk.set(false);
                            abortRequested.set(true);
                        }
                    }
                    if (allOk.get()) {
                        long exactTotal = discoveredTotalLen.get();
                        long gotBytes = totalDownloaded.get();
                        if (exactTotal > 0L && gotBytes >= (long) (exactTotal * 0.98)) {
                            if (exactTotal != knownTotal) {
                                raf.setLength(exactTotal);
                            }
                            channel.force(true);
                            long elapsed = Math.max(1L, System.currentTimeMillis() - startTimeMs);
                            Log.i("SonicViewOffline", "ParallelDL videoId=" + videoId
                                + " bytes=" + gotBytes + " elapsedMs=" + elapsed
                                + " speedKBps=" + ((gotBytes / 1024.0) / (elapsed / 1000.0))
                                + " workers=" + workerCount);
                            return gotBytes;
                        }
                    }
                }
            } catch (Throwable ignored) {}
            if (tmpAudio.exists()) tmpAudio.delete();
            return downloadSingleStreamFallback(stream, tmpAudio, dlClient, videoId, lastPct);
        }

        // Unknown total length (e.g. JioSaavn CDN): Chunk 0 discovers Content-Range on header arrival, then immediately spawns 5 parallel workers
        final CountDownLatch headerLatch = new CountDownLatch(1);
        final AtomicBoolean chunk0Handled200Full = new AtomicBoolean(false);
        final AtomicBoolean chunk0Error = new AtomicBoolean(false);
        final AtomicLong discoveredTotal = new AtomicLong(-1L);
        final AtomicLong totalDownloaded = new AtomicLong(0L);
        final AtomicBoolean abortRequested = new AtomicBoolean(false);
        final RandomAccessFile[] sharedRaf = new RandomAccessFile[1];
        final FileChannel[] sharedChannel = new FileChannel[1];
        final Object rafInitLock = new Object();

        Future<Boolean> chunk0Future = downloadWorkerExecutor.submit(() -> {
            long chunk0Written = 0L;
            try {
                okhttp3.Request req0 = new okhttp3.Request.Builder()
                    .url(stream.url)
                    .get()
                    .header("User-Agent", ua)
                    .header("Range", "bytes=0-" + (chunkSize - 1L))
                    .build();
                try (Response resp0 = dlClient.newCall(req0).execute()) {
                    if (!resp0.isSuccessful() || resp0.body() == null) {
                        chunk0Error.set(true);
                        headerLatch.countDown();
                        return false;
                    }
                    String ctype = resp0.header("Content-Type", "");
                    if (ctype != null && ctype.toLowerCase(Locale.ROOT).contains("text/html")) {
                        chunk0Error.set(true);
                        headerLatch.countDown();
                        return false;
                    }
                    if (resp0.code() == 206) {
                        long totalLen = parseTotalLengthFromContentRange(resp0.header("Content-Range", ""));
                        if (totalLen > 0L) {
                            discoveredTotal.set(totalLen);
                            synchronized (rafInitLock) {
                                sharedRaf[0] = new RandomAccessFile(tmpAudio, "rw");
                                sharedRaf[0].setLength(totalLen);
                                sharedChannel[0] = sharedRaf[0].getChannel();
                            }
                            headerLatch.countDown();
                            long expected0 = Math.min(chunkSize, totalLen);
                            try (InputStream in = resp0.body().byteStream()) {
                                byte[] buf = new byte[65536];
                                int read;
                                while ((read = in.read(buf)) != -1) {
                                    if (abortRequested.get()) return false;
                                    long rem = expected0 - chunk0Written;
                                    int toWrite = (rem > 0L && read > rem) ? (int) rem : read;
                                    if (toWrite > 0) {
                                        ByteBuffer bb = ByteBuffer.wrap(buf, 0, toWrite);
                                        long pos = chunk0Written;
                                        while (bb.hasRemaining()) {
                                            pos += sharedChannel[0].write(bb, pos);
                                        }
                                        chunk0Written += toWrite;
                                        long done = totalDownloaded.addAndGet(toWrite);
                                        updateOfflineProgressMonotonic(videoId, lastPct, done, discoveredTotal.get());
                                    }
                                    if (chunk0Written >= expected0) break;
                                }
                            }
                            return chunk0Written >= expected0;
                        }
                    }
                    // HTTP 200 or unknown Content-Range: stream linearly on this connection cleanly
                    chunk0Handled200Full.set(true);
                    long cl = resp0.body().contentLength();
                    if (cl > 0L) discoveredTotal.set(cl);
                    headerLatch.countDown();
                    try (InputStream in = resp0.body().byteStream();
                         FileOutputStream fos = new FileOutputStream(tmpAudio)) {
                        byte[] buf = new byte[65536];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            fos.write(buf, 0, read);
                            chunk0Written += read;
                            long done = totalDownloaded.addAndGet(read);
                            updateOfflineProgressMonotonic(videoId, lastPct, done, discoveredTotal.get());
                        }
                        fos.flush();
                    }
                    return chunk0Written >= 16384L;
                }
            } catch (Throwable t) {
                chunk0Error.set(true);
                headerLatch.countDown();
                return false;
            }
        });

        try {
            headerLatch.await(15, TimeUnit.SECONDS);
            long totalLen = discoveredTotal.get();
            if (!chunk0Error.get() && !chunk0Handled200Full.get() && totalLen > chunkSize && sharedChannel[0] != null) {
                int totalChunks = (int) ((totalLen + chunkSize - 1L) / chunkSize);
                AtomicInteger nextIdx = new AtomicInteger(1);
                int extraWorkers = Math.min(maxWorkers - 1, Math.max(0, totalChunks - 1));
                AtomicBoolean allWorkersOk = new AtomicBoolean(true);
                List<Future<?>> workers = new ArrayList<>(extraWorkers);
                for (int w = 0; w < extraWorkers; w++) {
                    workers.add(downloadWorkerExecutor.submit(() -> {
                        while (!abortRequested.get()) {
                            int idx = nextIdx.getAndIncrement();
                            if (idx >= totalChunks) break;
                            long start = (long) idx * chunkSize;
                            if (start >= totalLen) break;
                            long end = Math.min(start + chunkSize - 1L, totalLen - 1L);
                            boolean ok = fetchSingleRangeChunk(
                                stream.url, ua, start, end, sharedChannel[0],
                                discoveredTotal, totalDownloaded, lastPct,
                                abortRequested, videoId, dlClient
                            );
                            if (!ok) {
                                allWorkersOk.set(false);
                                abortRequested.set(true);
                                break;
                            }
                        }
                    }));
                }
                boolean c0Ok = Boolean.TRUE.equals(chunk0Future.get());
                for (Future<?> f : workers) {
                    try { f.get(); } catch (Throwable t) {
                        allWorkersOk.set(false);
                        abortRequested.set(true);
                    }
                }
                synchronized (rafInitLock) {
                    if (sharedChannel[0] != null) {
                        sharedChannel[0].force(true);
                        sharedChannel[0].close();
                    }
                    if (sharedRaf[0] != null) {
                        sharedRaf[0].close();
                    }
                }
                long got = totalDownloaded.get();
                if (c0Ok && allWorkersOk.get() && got >= (long) (totalLen * 0.98)) {
                    long elapsed = Math.max(1L, System.currentTimeMillis() - startTimeMs);
                    Log.i("SonicViewOffline", "ParallelCDN videoId=" + videoId
                        + " bytes=" + got + " elapsedMs=" + elapsed
                        + " speedKBps=" + ((got / 1024.0) / (elapsed / 1000.0))
                        + " workers=" + (extraWorkers + 1));
                    return got;
                }
                if (tmpAudio.exists()) tmpAudio.delete();
                return downloadSingleStreamFallback(stream, tmpAudio, dlClient, videoId, lastPct);
            }

            boolean ok0 = Boolean.TRUE.equals(chunk0Future.get());
            synchronized (rafInitLock) {
                try { if (sharedChannel[0] != null) sharedChannel[0].close(); } catch (Throwable ignored) {}
                try { if (sharedRaf[0] != null) sharedRaf[0].close(); } catch (Throwable ignored) {}
            }
            long got0 = totalDownloaded.get();
            if (ok0 && got0 >= 16384L && (totalLen <= 0L || got0 >= (long) (totalLen * 0.90))) {
                return got0;
            }
        } catch (Throwable ignored) {
            abortRequested.set(true);
            synchronized (rafInitLock) {
                try { if (sharedChannel[0] != null) sharedChannel[0].close(); } catch (Throwable ignored2) {}
                try { if (sharedRaf[0] != null) sharedRaf[0].close(); } catch (Throwable ignored2) {}
            }
        }
        if (tmpAudio.exists()) tmpAudio.delete();
        return downloadSingleStreamFallback(stream, tmpAudio, dlClient, videoId, lastPct);
    }

    private String fetchAndSaveOfflineArt(String safeId, String artUri) {
        if (artUri == null || (!artUri.startsWith("http://") && !artUri.startsWith("https://"))) return "";
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : downloadHttpClient;
        if (client == null) return "";
        try {
            okhttp3.Request imgReq = new okhttp3.Request.Builder()
                .url(artUri)
                .get()
                .header("User-Agent", CHROME_MOBILE_UA)
                .build();
            try (Response imgResp = client.newCall(imgReq).execute()) {
                if (imgResp.isSuccessful() && imgResp.body() != null) {
                    byte[] imgBytes = imgResp.body().bytes();
                    if (imgBytes.length > 0 && imgBytes.length <= 350_000) {
                        File artDir = new File(getFilesDir(), "offline_art");
                        if (!artDir.exists()) artDir.mkdirs();
                        File artFile = new File(artDir, safeId + ".jpg");
                        try (FileOutputStream afos = new FileOutputStream(artFile)) {
                            afos.write(imgBytes);
                        }
                        String mime = imgResp.header("Content-Type", "image/jpeg");
                        if (mime == null || !mime.startsWith("image/")) mime = "image/jpeg";
                        return "data:" + mime + ";base64," + Base64.encodeToString(imgBytes, Base64.NO_WRAP);
                    }
                }
            }
        } catch (Throwable ignored) {}
        return "";
    }

    private boolean isDownloadBlockedByNetworkPolicy() {
        try {
            SharedPreferences prefs = getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
            boolean wifiOnly = prefs.getBoolean("download_wifi_only", true);
            if (!wifiOnly) return false;
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active == null) return true;
            NetworkCapabilities caps = cm.getNetworkCapabilities(active);
            if (caps == null) return true;
            boolean onUnmeteredWifi = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                && !cm.isActiveNetworkMetered();
            return !onUnmeteredWifi;
        } catch (Throwable ignored) {
            return false;
        }
    }

    public JSONObject downloadTrackOfflineNative(String videoId, String quality, String title, String artist, String artUri) {
        JSONObject res = new JSONObject();
        activeOfflineDownloads.incrementAndGet();
        try {
            if (videoId == null || videoId.isEmpty() || videoId.startsWith("local_")) {
                res.put("ok", false);
                res.put("error", "Invalid track for offline download");
                return res;
            }

            String existingUri = getVerifiedOfflineUri(videoId);
            if (existingUri != null) {
                offlineDownloadProgress.put(videoId, 100);
                res.put("ok", true);
                res.put("audioUri", existingUri);
                res.put("alreadySaved", true);
                return res;
            }

            if (isDownloadBlockedByNetworkPolicy()) {
                res.put("ok", false);
                res.put("blockedByNetwork", true);
                res.put("error", "Connect to Wi-Fi to download, or allow Mobile Data in Settings");
                return res;
            }

            offlineDownloadProgress.put(videoId, 8);

            String safeId = sanitizeOfflineId(videoId);
            File audioDir = new File(getFilesDir(), "offline_audio");
            if (!audioDir.exists()) audioDir.mkdirs();
            File finalAudio = new File(audioDir, safeId + ".m4a");
            File tmpAudio = new File(audioDir, safeId + ".m4a.tmp");

            Future<String> artFuture = (artUri != null && (artUri.startsWith("http://") || artUri.startsWith("https://")))
                ? downloadWorkerExecutor.submit(() -> fetchAndSaveOfflineArt(safeId, artUri))
                : null;

            OkHttpClient dlClient = downloadHttpClient;
            if (dlClient == null) {
                Dispatcher dlDispatcher = new Dispatcher(downloadWorkerExecutor);
                dlDispatcher.setMaxRequests(48);
                dlDispatcher.setMaxRequestsPerHost(16);
                dlClient = new OkHttpClient.Builder()
                    .dispatcher(dlDispatcher)
                    .protocols(Collections.singletonList(Protocol.HTTP_1_1))
                    .connectionPool(new ConnectionPool(16, 120, TimeUnit.SECONDS))
                    .connectTimeout(8, TimeUnit.SECONDS)
                    .readTimeout(30, TimeUnit.SECONDS)
                    .writeTimeout(15, TimeUnit.SECONDS)
                    .callTimeout(90, TimeUnit.SECONDS)
                    .followRedirects(true)
                    .followSslRedirects(true)
                    .build();
                downloadHttpClient = dlClient;
            }

            // 1. Reuse already-resolved playback stream OR await in-flight playback resolve immediately (0ms resolve delay)
            ResolvedStream cachedStream = null;
            PreloadedStream pre = preloadedStreams.get(videoId);
            if (pre != null && (System.currentTimeMillis() - pre.resolvedAtMs) < 25 * 60 * 1000L && pre.stream != null) {
                cachedStream = pre.stream;
            } else {
                InFlightResolve flight = inFlightResolves.get(videoId);
                if (flight != null) {
                    try {
                        flight.latch.await(12, TimeUnit.SECONDS);
                        cachedStream = flight.result;
                    } catch (InterruptedException ignored) {
                        Thread.currentThread().interrupt();
                    }
                }
            }

            long written = -1L;
            if (cachedStream != null) {
                offlineDownloadProgress.put(videoId, 10);
                written = downloadResolvedStreamToFile(cachedStream, tmpAudio, dlClient, videoId);
            }

            // 2. Only resolve fresh if no cached stream existed or the cached URL failed
            if (written < 16384L) {
                if (videoId.startsWith("jiosaavn:")) {
                    String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
                    if (cdnUrl != null && !cdnUrl.isEmpty()) {
                        ResolvedStream cdn = new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)");
                        preloadedStreams.put(videoId, new PreloadedStream(cdn, System.currentTimeMillis()));
                        written = downloadResolvedStreamToFile(cdn, tmpAudio, dlClient, videoId);
                    }
                } else {
                    ResolvedStream primary = resolveStreamNative(videoId, quality, title, artist);
                    if (primary != null && (cachedStream == null || !primary.url.equals(cachedStream.url))) {
                        preloadedStreams.put(videoId, new PreloadedStream(primary, System.currentTimeMillis()));
                        written = downloadResolvedStreamToFile(primary, tmpAudio, dlClient, videoId);
                    }
                }
            }

            // 3. Fallback through NewPipe and JioSaavn CDN if primary URL rejected parallel/fallback GET
            if (written < 16384L && !videoId.startsWith("jiosaavn:")) {
                ResolvedStream np = resolveNewPipeStreamNative(videoId, quality);
                if (np != null) {
                    preloadedStreams.put(videoId, new PreloadedStream(np, System.currentTimeMillis()));
                    written = downloadResolvedStreamToFile(np, tmpAudio, dlClient, videoId);
                }
            }
            if (written < 16384L) {
                String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
                if (cdnUrl != null && !cdnUrl.isEmpty()) {
                    ResolvedStream cdn = new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)");
                    preloadedStreams.put(videoId, new PreloadedStream(cdn, System.currentTimeMillis()));
                    written = downloadResolvedStreamToFile(cdn, tmpAudio, dlClient, videoId);
                }
            }

            if (written < 16384L) {
                if (tmpAudio.exists()) tmpAudio.delete();
                offlineDownloadProgress.remove(videoId);
                res.put("ok", false);
                res.put("error", "Audio stream unavailable for offline download");
                return res;
            }
            if (finalAudio.exists()) finalAudio.delete();
            if (!tmpAudio.renameTo(finalAudio)) {
                tmpAudio.delete();
                offlineDownloadProgress.remove(videoId);
                res.put("ok", false);
                res.put("error", "Could not finalize offline audio file");
                return res;
            }
            offlineDownloadProgress.put(videoId, 98);

            String artDataUrl = "";
            if (artFuture != null) {
                try {
                    artDataUrl = artFuture.get(4, TimeUnit.SECONDS);
                } catch (Throwable ignored) {}
            }

            offlineDownloadProgress.put(videoId, 100);
            SonicViewNotifications.notifyDownloadComplete(this, title, artist);
            res.put("ok", true);
            res.put("audioUri", Uri.fromFile(finalAudio).toString());
            res.put("sizeBytes", written);
            if (artDataUrl != null && !artDataUrl.isEmpty()) res.put("artDataUrl", artDataUrl);
            return res;
        } catch (Throwable t) {
            offlineDownloadProgress.remove(videoId);
            try {
                res.put("ok", false);
                res.put("error", t.getMessage() != null ? t.getMessage() : "Offline download failed");
            } catch (Throwable ignored) {}
            return res;
        } finally {
            activeOfflineDownloads.decrementAndGet();
        }
    }

    public boolean deleteOfflineTrackNative(String videoId) {
        if (videoId == null || videoId.isEmpty()) return false;
        String safeId = sanitizeOfflineId(videoId);
        boolean deleted = false;
        try {
            File f1 = new File(new File(getFilesDir(), "offline_audio"), safeId + ".m4a");
            if (f1.exists()) deleted = f1.delete();
            File f2 = new File(new File(getFilesDir(), "offline_art"), safeId + ".jpg");
            if (f2.exists()) f2.delete();
        } catch (Throwable ignored) {}
        return deleted;
    }

    // ========================================================
    // PUBLIC CONTROLLER API FOR JAVASCRIPT BRIDGE
    // ========================================================

    private String inferUserAgentForUrl(String url) {
        if (url == null || url.isEmpty()) return CHROME_MOBILE_UA;
        try {
            String clientParam = Uri.parse(url).getQueryParameter("c");
            if (clientParam != null) {
                if ("VISIONOS".equalsIgnoreCase(clientParam)) return visionOsClientUa;
                if ("ANDROID".equalsIgnoreCase(clientParam)) return androidClientUa;
                if ("IOS".equalsIgnoreCase(clientParam)) return iosClientUa;
                if ("ANDROID_VR".equalsIgnoreCase(clientParam)) return ANDROID_VR_UA;
                if ("MWEB".equalsIgnoreCase(clientParam)) return MWEB_UA;
                if ("WEB_REMIX".equalsIgnoreCase(clientParam) || "WEB".equalsIgnoreCase(clientParam)) return NEWPIPE_UA;
            }
        } catch (Throwable ignored) {}
        return CHROME_MOBILE_UA;
    }

    public synchronized void playTrack(String url, String title, String artist, String artUri) {
        consecutiveErrorRetries = 0;
        String ua = inferUserAgentForUrl(url);
        activeStreamUserAgent = ua;
        if (url != null && !url.isEmpty()) {
            if (urlUserAgentMap.size() > 64) {
                urlUserAgentMap.clear();
            }
            urlUserAgentMap.put(url, ua);
        }
        lastEngineSource = "ExoPlayer(JS)";
        playTrackInternal(url, title, artist, artUri, true);
    }

    private static boolean isAllowedPlaybackUri(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            String scheme = Uri.parse(url).getScheme();
            if (scheme == null) return false;
            String lower = scheme.toLowerCase(java.util.Locale.US);
            return "https".equals(lower) || "content".equals(lower) || "file".equals(lower);
        } catch (Exception e) {
            return false;
        }
    }

    private static String sanitizeNativeArtUri(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty() || s.length() > 1024) return "";
        String lower = s.toLowerCase(java.util.Locale.US);
        if (lower.startsWith("data:") || lower.startsWith("blob:")) return "";
        if (lower.startsWith("https://") || lower.startsWith("http://")
            || lower.startsWith("file://") || lower.startsWith("content://")) {
            return s;
        }
        return "";
    }

    private MediaItem buildMediaItem(String videoId, String url, String title, String artist, String artUri) {
        MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
            .setTitle(title != null ? title : "SonicView")
            .setArtist(artist != null ? artist : "");

        String safeArt = sanitizeNativeArtUri(artUri);
        if (!safeArt.isEmpty()) {
            try {
                metaBuilder.setArtworkUri(Uri.parse(safeArt));
            } catch (Exception ignored) {}
        }

        MediaItem.Builder itemBuilder = new MediaItem.Builder()
            .setUri(Uri.parse(url))
            .setMediaMetadata(metaBuilder.build());
        if (videoId != null && !videoId.isEmpty()) {
            itemBuilder.setMediaId(videoId);
        }
        return itemBuilder.build();
    }

    private synchronized void playTrackInternal(String url, String title, String artist, String artUri, boolean incrementSeq) {
        playTrackInternal(url, title, artist, artUri, incrementSeq, 0L);
    }

    private synchronized void playTrackInternal(String url, String title, String artist, String artUri, boolean incrementSeq, long startPositionMs) {
        if (player == null || !isAllowedPlaybackUri(url)) return;

        try {
            if (incrementSeq) {
                playSeq.incrementAndGet(); // Cancel any older pending native resolution
            }
            this.pausedByNetworkLoss = false;
            this.pausedNetworkResumePosMs = 0L;
            this.userPausedOrStopped = false;
            this.attachedNextVideoId = "";
            this.currentTitle = title != null ? title : "SonicView";
            this.currentArtist = artist != null ? artist : "";
            this.currentArtUri = sanitizeNativeArtUri(artUri);

            MediaItem mediaItem = buildMediaItem(this.currentVideoId, url, this.currentTitle, this.currentArtist, this.currentArtUri);

            if (!isInForeground) {
                try {
                    Intent serviceIntent = new Intent(this, SonicViewPlaybackService.class);
                    ContextCompat.startForegroundService(this, serviceIntent);
                } catch (Exception e) {
                    try {
                        startService(new Intent(this, SonicViewPlaybackService.class));
                    } catch (Exception ignored) {}
                }
            }

            long safeStartMs = Math.max(0L, startPositionMs);
            releaseCrossfadePlayer();
            cachedIsPlaying = true;
            cachedPositionMs = safeStartMs;
            currentFadeVolume = crossfadeSec > 0.5 ? 0.08f : 1.0f;
            computeAndApplyTrackLoudness(currentVideoId);
            player.setRepeatMode("one".equals(repeatMode) ? Player.REPEAT_MODE_ONE : Player.REPEAT_MODE_OFF);
            acquireLocks();
            promoteToForeground(true);
            if (safeStartMs > 0L) {
                player.setMediaItem(mediaItem, safeStartMs);
            } else {
                player.setMediaItem(mediaItem);
            }
            player.prepare();
            player.play();
            startStateSyncLoop();
            try {
                setupAudioEffects(player.getAudioSessionId());
            } catch (Throwable ignored) {}
            scheduleUpcomingPrefetch();
        } catch (Throwable t) {
            t.printStackTrace();
            userPausedOrStopped = true;
            cachedIsPlaying = false;
            cachedIsBuffering = false;
            updateForegroundNotification(false);
            notifyWebview("error");
        }
    }

    public synchronized void queueNextTrack(String url, String title, String artist, String artUri) {
        if (player == null || !isAllowedPlaybackUri(url)) return;
        try {
            player.addMediaItem(buildMediaItem("", url, title, artist, artUri));
        } catch (Throwable ignored) {}
    }

    public synchronized void resumeAudio() {
        if (player != null) {
            try {
                mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
                boolean needsFreshRecovery = pausedByNetworkLoss
                    || player.getPlayerError() != null
                    || (player.getPlaybackState() == Player.STATE_IDLE
                        && currentVideoId != null && !currentVideoId.isEmpty() && !currentVideoId.startsWith("local_"));
                if (needsFreshRecovery && currentVideoId != null && !currentVideoId.isEmpty()) {
                    long resumeAt = Math.max(cachedPositionMs, pausedNetworkResumePosMs);
                    pausedByNetworkLoss = false;
                    evictStaleNetworkState(true);
                    recoverPlaybackAtPosition(currentVideoId, currentQuality, currentTitle, currentArtist, currentArtUri, resumeAt, lastEngineSource);
                    return;
                }
                pausedByNetworkLoss = false;
                userPausedOrStopped = false;
                cachedIsPlaying = true;
                acquireLocks();
                promoteToForeground(true);
                player.play();
                syncPlayerStateOnMainThread();
                startStateSyncLoop();
            } catch (Throwable ignored) {}
        }
    }

    public synchronized void pauseAudio() {
        if (player != null) {
            try {
                mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
                pausedByNetworkLoss = false;
                userPausedOrStopped = true;
                cachedIsPlaying = false;
                releaseCrossfadePlayer();
                player.pause();
                syncPlayerStateOnMainThread();
                mainHandler.removeCallbacks(stateSyncRunnable);
                updateForegroundNotification(false);
            } catch (Throwable ignored) {}
        }
    }

    public synchronized void seekToAudio(long msec) {
        if (player != null) {
            try {
                releaseCrossfadePlayer();
                player.seekTo(msec);
                cachedPositionMs = Math.max(0, msec);
            } catch (Throwable ignored) {}
        }
    }

    public synchronized void stopAudio() {
        if (player != null) {
            try {
                playSeq.incrementAndGet();
                mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
                pausedByNetworkLoss = false;
                pausedNetworkResumePosMs = 0L;
                userPausedOrStopped = true;
                nextVideoId = "";
                attachedNextVideoId = "";
                currentVideoId = "";
                lastNotificationSignature = "";
                nativeQueue.clear();
                currentQueueIndex = -1;
                releaseCrossfadePlayer();
                player.stop();
                player.clearMediaItems();
                cachedPositionMs = 0;
                cachedDurationMs = 0;
                cachedIsPlaying = false;
                cachedIsBuffering = false;
                mainHandler.removeCallbacks(stateSyncRunnable);
                releaseLocks();
                if (isInForeground) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        stopForeground(STOP_FOREGROUND_REMOVE);
                    } else {
                        stopForeground(true);
                    }
                    isInForeground = false;
                }
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.cancel(NOTIFICATION_ID);
                }
            } catch (Throwable ignored) {}
        }
    }

    public long getCachedPositionMs() {
        return cachedPositionMs;
    }

    public long getCachedDurationMs() {
        return cachedDurationMs;
    }

    public boolean isCachedPlaying() {
        return cachedIsPlaying;
    }

    public boolean isCachedBuffering() {
        return cachedIsBuffering;
    }

    public boolean isActiveEngine() {
        return !userPausedOrStopped;
    }

    public static long clampStreamCacheLimitMb(long limitMb) {
        if (limitMb < MIN_STREAM_CACHE_MB) return MIN_STREAM_CACHE_MB;
        if (limitMb > MAX_STREAM_CACHE_MB) return MAX_STREAM_CACHE_MB;
        return limitMb;
    }

    public static long getStreamCacheLimitMb(Context context) {
        if (context == null) return DEFAULT_STREAM_CACHE_MB;
        try {
            SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
            long saved = prefs.getLong(STREAM_CACHE_LIMIT_KEY, DEFAULT_STREAM_CACHE_MB);
            return clampStreamCacheLimitMb(saved);
        } catch (Throwable ignored) {
            return DEFAULT_STREAM_CACHE_MB;
        }
    }

    public static void setStreamCacheLimitMb(Context context, long limitMb) {
        final long clampedMb = clampStreamCacheLimitMb(limitMb);
        final long maxBytes = clampedMb * 1024L * 1024L;
        if (context != null) {
            try {
                SharedPreferences prefs = context.getApplicationContext()
                    .getSharedPreferences(CLIENT_PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putLong(STREAM_CACHE_LIMIT_KEY, clampedMb).apply();
            } catch (Throwable ignored) {}
        }
        final DynamicLruCacheEvictor evictor;
        final SimpleCache cache;
        synchronized (SonicViewPlaybackService.class) {
            evictor = streamCacheEvictor;
            cache = downloadCache;
        }
        if (evictor != null) {
            evictor.setMaxBytes(maxBytes);
            if (cache != null) {
                cacheAdminExecutor.execute(() -> {
                    try {
                        evictor.evictToLimit(cache);
                    } catch (Throwable ignored) {}
                });
            }
        }
    }

    public static long getStreamCacheUsageBytes(Context context) {
        final SimpleCache cache;
        synchronized (SonicViewPlaybackService.class) {
            cache = downloadCache;
        }
        if (cache != null) {
            try {
                return Math.max(0L, cache.getCacheSpace());
            } catch (Throwable ignored) {}
        }
        if (context == null) return 0L;
        try {
            File cacheDir = new File(context.getApplicationContext().getCacheDir(), STREAM_CACHE_DIR_NAME);
            return computeDirectorySizeBytes(cacheDir);
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    public static void clearStreamCache(Context context) {
        final Context appCtx = context != null ? context.getApplicationContext() : null;
        cacheAdminExecutor.execute(() -> {
            final SimpleCache cache;
            synchronized (SonicViewPlaybackService.class) {
                cache = downloadCache;
            }
            if (cache != null) {
                try {
                    List<String> keys = new ArrayList<>(cache.getKeys());
                    for (String key : keys) {
                        try {
                            cache.removeResource(key);
                        } catch (Throwable ignored) {}
                    }
                } catch (Throwable ignored) {}
            } else if (appCtx != null) {
                try {
                    deleteDirectoryContents(new File(appCtx.getCacheDir(), STREAM_CACHE_DIR_NAME));
                } catch (Throwable ignored) {}
            }
        });
    }

    private static long computeDirectorySizeBytes(File dir) {
        if (dir == null || !dir.exists()) return 0L;
        if (dir.isFile()) return Math.max(0L, dir.length());
        File[] children = dir.listFiles();
        if (children == null) return 0L;
        long total = 0L;
        for (File child : children) {
            total += computeDirectorySizeBytes(child);
        }
        return total;
    }

    private static void deleteDirectoryContents(File dir) {
        if (dir == null || !dir.exists()) return;
        File[] children = dir.listFiles();
        if (children == null) return;
        for (File child : children) {
            if (child.isDirectory()) {
                deleteDirectoryContents(child);
                try { child.delete(); } catch (Throwable ignored) {}
            } else {
                try { child.delete(); } catch (Throwable ignored) {}
            }
        }
    }

    private static final class DynamicLruCacheEvictor implements CacheEvictor {
        private final Object lock = new Object();
        private final TreeSet<CacheSpan> leastRecentlyUsed = new TreeSet<>(DynamicLruCacheEvictor::compareSpans);
        private long currentSize = 0L;
        private volatile long maxBytes;

        DynamicLruCacheEvictor(long maxBytes) {
            this.maxBytes = Math.max(MIN_STREAM_CACHE_MB * 1024L * 1024L, maxBytes);
        }

        void setMaxBytes(long newMaxBytes) {
            this.maxBytes = Math.max(MIN_STREAM_CACHE_MB * 1024L * 1024L, newMaxBytes);
        }

        @Override
        public boolean requiresCacheSpanTouches() {
            return true;
        }

        @Override
        public void onCacheInitialized() {
            // Spans are reported via onSpanAdded during SimpleCache initialization.
        }

        @Override
        public void onStartFile(Cache cache, String key, long position, long length) {
            if (length != C.LENGTH_UNSET && length > 0L) {
                evictCache(cache, length);
            }
        }

        @Override
        public void onSpanAdded(Cache cache, CacheSpan span) {
            synchronized (lock) {
                leastRecentlyUsed.add(span);
                currentSize += span.length;
            }
            evictCache(cache, 0L);
        }

        @Override
        public void onSpanRemoved(Cache cache, CacheSpan span) {
            synchronized (lock) {
                if (leastRecentlyUsed.remove(span)) {
                    currentSize = Math.max(0L, currentSize - span.length);
                }
            }
        }

        @Override
        public void onSpanTouched(Cache cache, CacheSpan oldSpan, CacheSpan newSpan) {
            onSpanRemoved(cache, oldSpan);
            onSpanAdded(cache, newSpan);
        }

        void evictToLimit(Cache cache) {
            if (cache == null) return;
            List<CacheSpan> snapshot;
            synchronized (lock) {
                if (currentSize <= maxBytes || leastRecentlyUsed.isEmpty()) {
                    return;
                }
                snapshot = new ArrayList<>(leastRecentlyUsed);
            }
            for (CacheSpan span : snapshot) {
                synchronized (lock) {
                    if (currentSize <= maxBytes) {
                        return;
                    }
                }
                try {
                    cache.removeSpan(span);
                } catch (Throwable ignored) {}
            }
        }

        private void evictCache(Cache cache, long requiredSpace) {
            if (cache == null) return;
            while (true) {
                CacheSpan spanToRemove;
                synchronized (lock) {
                    if (currentSize + requiredSpace <= maxBytes || leastRecentlyUsed.isEmpty()) {
                        return;
                    }
                    spanToRemove = leastRecentlyUsed.first();
                    if (spanToRemove == null) {
                        return;
                    }
                }
                try {
                    cache.removeSpan(spanToRemove);
                } catch (Throwable ignored) {
                    return;
                }
                // Guard against locked spans preventing eviction from advancing.
                synchronized (lock) {
                    if (!leastRecentlyUsed.isEmpty() && leastRecentlyUsed.first() == spanToRemove) {
                        return;
                    }
                }
            }
        }

        private static int compareSpans(CacheSpan lhs, CacheSpan rhs) {
            if (lhs.lastTouchTimestamp == rhs.lastTouchTimestamp) {
                return lhs.compareTo(rhs);
            }
            return lhs.lastTouchTimestamp < rhs.lastTouchTimestamp ? -1 : 1;
        }
    }

    public String getDebugStatus() {
        boolean notifAllowed = true;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                notifAllowed = nm.areNotificationsEnabled();
            }
        } catch (Throwable ignored) {}
        return lastEngineSource
            + " | q=" + nativeQueue.size()
            + " | state=" + lastPlaybackStateName
            + " | fg=" + isInForeground
            + " | notif=" + notifAllowed
            + (lastError != null && !lastError.isEmpty() ? " | " + lastError : "");
    }

    private void notifyWebview(String event) {
        MainActivity activity = MainActivity.getInstance();
        if (activity != null) {
            activity.sendWebviewEvent(event);
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        unregisterNetworkCallback();
        mainHandler.removeCallbacks(networkWaitTimeoutRunnable);
        mainHandler.removeCallbacks(stateSyncRunnable);
        resolverExecutor.shutdownNow();
        prefetchExecutor.shutdownNow();
        downloadWorkerExecutor.shutdownNow();
        releaseLocks();
        releaseAudioEffects();
        if (mediaSession != null) {
            try { mediaSession.release(); } catch (Exception ignored) {}
            mediaSession = null;
        }
        if (botGuardSession != null) {
            try { botGuardSession.shutdown(); } catch (Exception ignored) {}
            botGuardSession = null;
        }
        if (jsEvaluator != null) {
            try { jsEvaluator.shutdown(); } catch (Exception ignored) {}
            jsEvaluator = null;
            newPipeInitialized = false;
        }
        releaseCrossfadePlayer();
        if (player != null) {
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
        super.onDestroy();
    }

    private static final long VIDEO_STREAM_CACHE_TTL_MS = 45L * 60L * 1000L;
    private static final int VIDEO_STREAM_CACHE_MAX = 40;
    private static final class CachedVideoStreams {
        final JSONObject payload;
        final long cachedAtMs;
        CachedVideoStreams(JSONObject payload, long cachedAtMs) {
            this.payload = payload;
            this.cachedAtMs = cachedAtMs;
        }
    }
    private final ConcurrentHashMap<String, CachedVideoStreams> videoStreamCache = new ConcurrentHashMap<>();

    private JSONObject extractVideoStreamsFromStreamingData(JSONObject streamingData, String source, int preferredHeight) {
        if (streamingData == null) return null;
        try {
            int maxPref = (preferredHeight == 480 || preferredHeight == 720 || preferredHeight == 1080)
                ? preferredHeight : 720;
            String muxedUrl = "";
            int muxedWidth = 0;
            int muxedHeight = 0;

            // 1. Prefer direct muxed MP4 if available
            JSONArray formats = streamingData.optJSONArray("formats");
            if (formats != null) {
                for (int i = 0; i < formats.length(); i++) {
                    JSONObject f = formats.optJSONObject(i);
                    if (f == null) continue;
                    String mime = f.optString("mimeType", "").toLowerCase(Locale.ROOT);
                    String url = f.optString("url", "");
                    if (url.isEmpty() || !mime.startsWith("video/mp4")) continue;
                    int h = f.optInt("height", 0);
                    if (h > muxedHeight && h <= maxPref) {
                        if (probeStreamPlayable(url, CHROME_MOBILE_UA, true)) {
                            muxedUrl = url;
                            muxedWidth = f.optInt("width", 0);
                            muxedHeight = h;
                        }
                    }
                }
            }

            // 2. Adaptive H.264 MP4 video (plays directly in Android WebView <video>)
            JSONArray adaptive = streamingData.optJSONArray("adaptiveFormats");
            List<JSONObject> h264Videos = new ArrayList<>();
            List<JSONObject> audioCandidates = new ArrayList<>();

            if (adaptive != null) {
                for (int i = 0; i < adaptive.length(); i++) {
                    JSONObject f = adaptive.optJSONObject(i);
                    if (f == null) continue;
                    String url = f.optString("url", "");
                    if (url.isEmpty()) continue;
                    String mime = f.optString("mimeType", "").toLowerCase(Locale.ROOT);
                    if (mime.startsWith("video/mp4") && mime.contains("avc1")) {
                        h264Videos.add(f);
                    } else if (mime.startsWith("audio/mp4") || mime.startsWith("audio/webm")) {
                        audioCandidates.add(f);
                    }
                }
            }

            // Sort video candidates: preview stays lightweight (360p -> 240p -> 480p); full respects user's 480p / 720p / 1080p setting
            String previewUrl = "";
            String videoUrl = "";
            int bestWidth = muxedWidth;
            int bestHeight = muxedHeight;

            if (!h264Videos.isEmpty()) {
                int[] previewPref = {360, 240, 480, 144, 720};
                for (int targetH : previewPref) {
                    if (!previewUrl.isEmpty()) break;
                    for (JSONObject f : h264Videos) {
                        if (f.optInt("height", 0) == targetH) {
                            String u = f.optString("url", "");
                            if (!u.isEmpty() && probeStreamPlayable(u, CHROME_MOBILE_UA, true)) {
                                previewUrl = u;
                                break;
                            }
                        }
                    }
                }

                int[] fullPref = maxPref == 1080
                    ? new int[]{1080, 720, 480, 360, 240}
                    : maxPref == 480
                        ? new int[]{480, 360, 240, 720}
                        : new int[]{720, 480, 360, 240, 1080};

                for (int targetH : fullPref) {
                    if (!videoUrl.isEmpty()) break;
                    for (JSONObject f : h264Videos) {
                        if (f.optInt("height", 0) == targetH) {
                            String u = f.optString("url", "");
                            if (!u.isEmpty() && (u.equals(previewUrl) || probeStreamPlayable(u, CHROME_MOBILE_UA, true))) {
                                videoUrl = u;
                                bestWidth = f.optInt("width", 0);
                                bestHeight = targetH;
                                if (previewUrl.isEmpty()) previewUrl = u;
                                break;
                            }
                        }
                    }
                }
            }

            if (muxedUrl.isEmpty() && previewUrl.isEmpty() && videoUrl.isEmpty()) {
                return null;
            }

            // 3. Pick verified audio stream to pair with adaptive video
            String audioUrl = "";
            if (muxedUrl.isEmpty() && !audioCandidates.isEmpty()) {
                Collections.sort(audioCandidates, (a, b) -> {
                    String ma = a.optString("mimeType", "");
                    String mb = b.optString("mimeType", "");
                    boolean aMp4 = ma.contains("audio/mp4");
                    boolean bMp4 = mb.contains("audio/mp4");
                    int aBr = a.optInt("bitrate", 0);
                    int bBr = b.optInt("bitrate", 0);
                    // Prefer ~128kbps AAC (itag 140), then Opus 251, then lower AAC
                    int aScore = (aMp4 && aBr >= 96000 && aBr <= 170000 ? 300000 : (aBr >= 96000 ? 200000 : 100000)) + (aMp4 ? 10000 : 0) + Math.min(aBr, 160000) / 100;
                    int bScore = (bMp4 && bBr >= 96000 && bBr <= 170000 ? 300000 : (bBr >= 96000 ? 200000 : 100000)) + (bMp4 ? 10000 : 0) + Math.min(bBr, 160000) / 100;
                    return Integer.compare(bScore, aScore);
                });
                int tries = Math.min(4, audioCandidates.size());
                for (int i = 0; i < tries; i++) {
                    String u = audioCandidates.get(i).optString("url", "");
                    if (!u.isEmpty() && probeStreamPlayable(u, CHROME_MOBILE_UA, true)) {
                        audioUrl = u;
                        break;
                    }
                }
            }

            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("muxedUrl", muxedUrl);
            result.put("previewUrl", !previewUrl.isEmpty() ? previewUrl : muxedUrl);
            result.put("videoUrl", !videoUrl.isEmpty() ? videoUrl : muxedUrl);
            result.put("audioUrl", audioUrl);
            result.put("width", bestWidth);
            result.put("height", bestHeight);
            result.put("source", source);
            return result;
        } catch (Throwable ignored) {
            return null;
        }
    }

    public JSONObject resolveVideoStreamsNative(String videoId) {
        return resolveVideoStreamsNative(videoId, 720);
    }

    public JSONObject resolveVideoStreamsNative(String videoId, int preferredHeight) {
        JSONObject fail = new JSONObject();
        if (videoId == null || videoId.trim().isEmpty()) {
            try { fail.put("ok", false); fail.put("error", "Missing videoId"); } catch (Exception ignored) {}
            return fail;
        }
        int safePref = (preferredHeight == 480 || preferredHeight == 720 || preferredHeight == 1080)
            ? preferredHeight : 720;
        String cleanId = videoId.trim();
        String cacheKey = cleanId + "@" + safePref;
        long now = System.currentTimeMillis();
        CachedVideoStreams cached = videoStreamCache.get(cacheKey);
        if (cached != null && (now - cached.cachedAtMs) < VIDEO_STREAM_CACHE_TTL_MS) {
            return cached.payload;
        }

        String vd = getVisitorDataNative();
        OkHttpClient client = apiHttpClient != null ? apiHttpClient : NewPipeDownloaderImpl.getInstance().getHttpClient();

        // 1. VISIONOS direct H.264 + AAC (zero cipher, fast, HTTP 206 with Chrome WebView UA)
        try {
            String visUa = visionOsClientUa;
            JSONObject visClient = new JSONObject()
                .put("clientName", "VISIONOS")
                .put("clientVersion", visionOsClientVersion)
                .put("deviceMake", "Apple")
                .put("deviceModel", visionOsClientModel)
                .put("osName", "visionOS")
                .put("osVersion", visionOsOsVersion)
                .put("platform", "MOBILE")
                .put("hl", "en")
                .put("gl", "IN");
            if (vd != null && !vd.isEmpty()) visClient.put("visitorData", vd);

            JSONObject body = new JSONObject()
                .put("context", new JSONObject().put("client", visClient))
                .put("videoId", cleanId)
                .put("contentCheckOk", true)
                .put("racyCheckOk", true);

            okhttp3.Request.Builder rb = new okhttp3.Request.Builder()
                .url("https://www.youtube.com/youtubei/v1/player?prettyPrint=false&id=" + URLEncoder.encode(cleanId, "UTF-8"))
                .post(RequestBody.create(body.toString(), JSON_MEDIA_TYPE))
                .header("Content-Type", "application/json")
                .header("User-Agent", visUa)
                .header("X-Goog-Api-Format-Version", "2");
            if (vd != null && !vd.isEmpty()) rb.header("X-Goog-Visitor-Id", vd);

            try (Response resp = client.newCall(rb.build()).execute()) {
                if (resp.isSuccessful() && resp.body() != null) {
                    JSONObject json = new JSONObject(resp.body().string());
                    JSONObject ps = json.optJSONObject("playabilityStatus");
                    if (ps != null && "OK".equals(ps.optString("status"))) {
                        JSONObject extracted = extractVideoStreamsFromStreamingData(json.optJSONObject("streamingData"), "VISIONOS", safePref);
                        if (extracted != null) {
                            extracted.put("videoId", cleanId);
                            cacheVideoStreams(cacheKey, extracted, now);
                            return extracted;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {}

        // 2. ANDROID InnerTube fallback
        try {
            JSONObject andClient = new JSONObject()
                .put("clientName", "ANDROID")
                .put("clientVersion", androidClientVersion)
                .put("androidSdkVersion", androidClientSdkVersion)
                .put("hl", "en")
                .put("gl", "IN");
            if (vd != null && !vd.isEmpty()) andClient.put("visitorData", vd);

            JSONObject andBody = new JSONObject()
                .put("context", new JSONObject().put("client", andClient))
                .put("videoId", cleanId)
                .put("contentCheckOk", true)
                .put("racyCheckOk", true);

            String respText = httpPostJson(
                "https://youtubei.googleapis.com/youtubei/v1/player?prettyPrint=false",
                andBody.toString(),
                androidClientUa,
                vd
            );
            if (respText != null) {
                JSONObject json = new JSONObject(respText);
                JSONObject ps = json.optJSONObject("playabilityStatus");
                if (ps != null && "OK".equals(ps.optString("status"))) {
                    JSONObject extracted = extractVideoStreamsFromStreamingData(json.optJSONObject("streamingData"), "ANDROID", safePref);
                    if (extracted != null) {
                        extracted.put("videoId", cleanId);
                        cacheVideoStreams(cacheKey, extracted, now);
                        return extracted;
                    }
                }
            }
        } catch (Throwable ignored) {}

        try {
            fail.put("ok", false);
            fail.put("videoId", cleanId);
            fail.put("error", "No direct playable video stream available");
        } catch (Exception ignored) {}
        return fail;
    }

    private void cacheVideoStreams(String videoId, JSONObject payload, long nowMs) {
        if (videoStreamCache.size() >= VIDEO_STREAM_CACHE_MAX) {
            String oldestKey = null;
            long oldestTs = Long.MAX_VALUE;
            for (Map.Entry<String, CachedVideoStreams> e : videoStreamCache.entrySet()) {
                if (e.getValue().cachedAtMs < oldestTs) {
                    oldestTs = e.getValue().cachedAtMs;
                    oldestKey = e.getKey();
                }
            }
            if (oldestKey != null) videoStreamCache.remove(oldestKey);
        }
        videoStreamCache.put(videoId, new CachedVideoStreams(payload, nowMs));
    }
}
