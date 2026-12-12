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
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.CacheWriter;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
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

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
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
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import javax.crypto.Cipher;
import javax.crypto.spec.SecretKeySpec;

import okhttp3.ConnectionPool;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.RequestBody;
import okhttp3.Response;

@OptIn(markerClass = UnstableApi.class)
public class SonicViewPlaybackService extends Service {
    private static final String CHANNEL_ID = "sonicview_playback_channel_v3";
    private static final int NOTIFICATION_ID = 1001;
    private static final String CLIENT_PREFS_NAME = "sonicview_native_client_cfg";
    private static final String CLIENT_PREFS_KEY = "config_json";
    private static final MediaType JSON_MEDIA_TYPE = MediaType.parse("application/json; charset=utf-8");
    private static final String CHROME_MOBILE_UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
    private static final String NEWPIPE_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
    private static final String MWEB_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final String ANDROID_VR_UA =
        "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
    private static final String DEFAULT_ANDROID_STD_UA =
        "com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip";
    private static final String DEFAULT_IOS_UA =
        "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)";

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
    private static volatile boolean newPipeInitialized = false;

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

    private final CopyOnWriteArrayList<QueueTrack> nativeQueue = new CopyOnWriteArrayList<>();
    private volatile int currentQueueIndex = -1;

    private ExoPlayer player;
    private MediaSession mediaSession;
    private OkHttpClient streamHttpClient;
    private OkHttpClient apiHttpClient;
    private BotGuardSession botGuardSession;
    private CacheDataSource.Factory cacheDataSourceFactory;
    private volatile String activeStreamUserAgent = CHROME_MOBILE_UA;
    private final ExecutorService prefetchExecutor = Executors.newSingleThreadExecutor();
    private final ConcurrentHashMap<String, PreloadedStream> preloadedStreams = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Integer> offlineDownloadProgress = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, String> urlUserAgentMap = new ConcurrentHashMap<>();
    private final AtomicLong prefetchEpoch = new AtomicLong(0);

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
    private boolean isInForeground = false;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private android.media.audiofx.Equalizer nativeEqualizer;
    private android.media.audiofx.BassBoost nativeBassBoost;
    private android.media.audiofx.Virtualizer nativeVirtualizer;
    private android.media.audiofx.LoudnessEnhancer nativeLoudnessEnhancer;
    private volatile String lastEqConfigJson = null;
    private volatile boolean eqEnabled = true;
    private volatile boolean normalizationEnabled = true;
    private volatile double crossfadeSec = 0.0;
    private volatile float currentFadeVolume = 1.0f;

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

            // Gentle volume crossfade ramp (fade-in start & fade-out tail) when enabled
            double cfSec = crossfadeSec;
            if (cfSec > 0.5 && cachedIsPlaying && dur > (long) (cfSec * 1000.0) + 3000L && pos >= 0) {
                long fadeInMs = (long) Math.min(2000.0, cfSec * 500.0);
                long fadeOutMs = (long) (cfSec * 1000.0);
                long remMs = dur - pos;
                float targetVol = 1.0f;
                if (pos < fadeInMs && fadeInMs > 0) {
                    targetVol = Math.min(1.0f, Math.max(0.08f, (float) pos / (float) fadeInMs));
                } else if (remMs > 0 && remMs < fadeOutMs && fadeOutMs > 0) {
                    targetVol = Math.max(0.05f, (float) remMs / (float) fadeOutMs);
                }
                if (Math.abs(targetVol - currentFadeVolume) >= 0.02f) {
                    currentFadeVolume = targetVol;
                    player.setVolume(targetVol);
                }
            } else if (Math.abs(currentFadeVolume - 1.0f) >= 0.01f) {
                currentFadeVolume = 1.0f;
                player.setVolume(1.0f);
            }
        } catch (Exception ignored) {}
    }

    private void startStateSyncLoop() {
        mainHandler.removeCallbacks(stateSyncRunnable);
        mainHandler.post(stateSyncRunnable);
    }

    public void setupAudioEffects(int audioSessionId) {
        if (audioSessionId == C.AUDIO_SESSION_ID_UNSET || audioSessionId == 0) return;
        try {
            if (nativeEqualizer == null) {
                nativeEqualizer = new android.media.audiofx.Equalizer(0, audioSessionId);
                nativeEqualizer.setEnabled(eqEnabled);
            }
            if (nativeBassBoost == null) {
                nativeBassBoost = new android.media.audiofx.BassBoost(0, audioSessionId);
                nativeBassBoost.setEnabled(eqEnabled);
            }
            if (nativeVirtualizer == null) {
                nativeVirtualizer = new android.media.audiofx.Virtualizer(0, audioSessionId);
                nativeVirtualizer.setEnabled(eqEnabled);
            }
            if (nativeLoudnessEnhancer == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                nativeLoudnessEnhancer = new android.media.audiofx.LoudnessEnhancer(audioSessionId);
                nativeLoudnessEnhancer.setEnabled(normalizationEnabled);
                if (normalizationEnabled) {
                    nativeLoudnessEnhancer.setTargetGain(250);
                }
            }
            String pendingEq = lastEqConfigJson;
            if (pendingEq != null && !pendingEq.isEmpty()) {
                applyEqualizerConfig(pendingEq);
            }
        } catch (Throwable ignored) {}
    }

    public void applyEqualizerConfig(String configJson) {
        if (configJson == null || configJson.isEmpty()) return;
        lastEqConfigJson = configJson;
        try {
            JSONObject obj = new JSONObject(configJson);
            boolean enabled = obj.optBoolean("enabled", true);
            eqEnabled = enabled;
            normalizationEnabled = obj.optBoolean("normalization", true);
            if (obj.has("crossfade")) {
                crossfadeSec = Math.max(0.0, Math.min(12.0, obj.optDouble("crossfade", 0.0)));
            }

            if (nativeEqualizer != null) {
                nativeEqualizer.setEnabled(enabled);
                JSONArray gains = obj.optJSONArray("gains");
                if (gains != null && gains.length() > 0) {
                    final double[] uiFreqs = {32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0};
                    short numBands = nativeEqualizer.getNumberOfBands();
                    short minLevel = nativeEqualizer.getBandLevelRange()[0];
                    short maxLevel = nativeEqualizer.getBandLevelRange()[1];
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
            }
            if (nativeBassBoost != null) {
                nativeBassBoost.setEnabled(enabled);
                int boost = obj.optInt("bassBoost", 0);
                nativeBassBoost.setStrength((short) Math.max(0, Math.min(1000, boost * 10)));
            }
            if (nativeVirtualizer != null) {
                nativeVirtualizer.setEnabled(enabled);
                int virt = obj.optInt("virtualizer", 0);
                nativeVirtualizer.setStrength((short) Math.max(0, Math.min(1000, virt * 10)));
            }
            if (nativeLoudnessEnhancer != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                nativeLoudnessEnhancer.setEnabled(normalizationEnabled);
                nativeLoudnessEnhancer.setTargetGain(normalizationEnabled ? 250 : 0);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;

        createNotificationChannel();
        initWakeAndWifiLocks();
        loadSavedClientConfig();

        apiHttpClient = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(8, 60, TimeUnit.SECONDS))
            .pingInterval(15, TimeUnit.SECONDS)
            .connectTimeout(5, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .writeTimeout(8, TimeUnit.SECONDS)
            .callTimeout(10, TimeUnit.SECONDS)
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
                Integer sts = YoutubeJavaScriptPlayerManager.getSignatureTimestamp("dQw4w9WgXcQ");
                if (sts != null) cachedSignatureTimestamp = sts;
            } catch (Throwable ignored) {}
        });

        streamHttpClient = new OkHttpClient.Builder()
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
                    : activeStreamUserAgent;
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
                    File cacheDir = new File(getCacheDir(), "sonicview_audio_cache");
                    LeastRecentlyUsedCacheEvictor evictor = new LeastRecentlyUsedCacheEvictor(250 * 1024 * 1024L);
                    downloadCache = new SimpleCache(cacheDir, evictor);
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
            .setBufferDurationsMs(5_000, 120_000, 500, 1_000)
            .setBackBuffer(30_000, true)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build();

        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .setUsage(C.USAGE_MEDIA)
            .build();

        DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON);

        player = new ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(mediaDataSourceFactory))
            .setLoadControl(loadControl)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build();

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
                        if (isInForeground) {
                            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                            if (nm != null) {
                                nm.notify(NOTIFICATION_ID, buildPlaybackNotification(true));
                            }
                        }
                    }
                }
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
                final String failedVid = currentVideoId != null ? currentVideoId : "";
                final String failedQual = currentQuality != null ? currentQuality : "high";
                final String failedTitle = currentTitle != null ? currentTitle : "SonicView";
                final String failedArtist = currentArtist != null ? currentArtist : "";
                final String failedArt = currentArtUri != null ? currentArtUri : "";
                final String prevSource = lastEngineSource != null ? lastEngineSource : "";
                final long errSeq = playSeq.get();

                if (!failedVid.isEmpty()) {
                    preloadedStreams.remove(failedVid);
                }

                // Self-healing native recovery: keep foreground service alive in background and switch
                // seamlessly to clean JioSaavn CDN or alternate InnerTube extractor without dropping to WebView IFrame.
                if (!userPausedOrStopped && consecutiveErrorRetries < 2
                    && !failedVid.isEmpty() && !failedVid.startsWith("local_") && !failedVid.startsWith("jiosaavn:")) {
                    consecutiveErrorRetries++;
                    cachedIsPlaying = false;
                    cachedIsBuffering = true;
                    lastError = "Recovering(" + error.getErrorCodeName() + ")";
                    syncPlayerStateOnMainThread();

                    resolverExecutor.execute(() -> {
                        if (playSeq.get() != errSeq || userPausedOrStopped) return;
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
                                    playTrackInternal(recovered.url, failedTitle, failedArtist, failedArt, false);
                                }
                            });
                            return;
                        }
                        mainHandler.post(() -> {
                            if (playSeq.get() == errSeq) {
                                failPlaybackToWebview("ExoPlayer: " + error.getErrorCodeName());
                            }
                        });
                    });
                    return;
                }

                failPlaybackToWebview("ExoPlayer: " + error.getErrorCodeName());
            }

            private void failPlaybackToWebview(String errMessage) {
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
        try {
            createNotificationChannel();
            Notification notification = buildPlaybackNotification(isPlaying);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            isInForeground = true;
        } catch (Throwable t) {
            lastError = "FG: " + t.getClass().getSimpleName() + ": " + t.getMessage();
        }
    }

    public synchronized void updateForegroundNotification(boolean isPlaying) {
        try {
            createNotificationChannel();
            Notification notification = buildPlaybackNotification(isPlaying);

            if (isPlaying) {
                acquireLocks();
                promoteToForeground(true);
            } else {
                releaseLocks();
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
        if (!userPausedOrStopped) {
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
            JSONArray arr = new JSONArray(queueJson);
            List<QueueTrack> parsed = new ArrayList<>();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", "");
                if (id.isEmpty() || id.startsWith("local_") || id.startsWith("jiosaavn:")) continue;
                parsed.add(new QueueTrack(
                    id,
                    obj.optString("quality", currentQuality),
                    obj.optString("title", "SonicView"),
                    obj.optString("artist", ""),
                    obj.optString("art", "")
                ));
            }
            nativeQueue.clear();
            nativeQueue.addAll(parsed);
            currentQueueIndex = -1;
            this.nextVideoId = "";
            if (startIndex >= 0 && startIndex < nativeQueue.size()) {
                currentQueueIndex = startIndex;
            } else {
                syncQueueIndexToVideoId(currentVideoId);
            }
            scheduleUpcomingPrefetch();
        } catch (Throwable ignored) {}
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
            obj.put("art", currentArtUri != null ? currentArtUri : "");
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
        if (urlUserAgentMap.size() > 64) {
            urlUserAgentMap.clear();
        }
        urlUserAgentMap.put(stream.url, stream.userAgent);
    }

    private Integer resolveSignatureTimestamp(String videoId) {
        if (cachedSignatureTimestamp != null) return cachedSignatureTimestamp;
        try {
            ensureNewPipeInitialized();
            Integer sts = YoutubeJavaScriptPlayerManager.getSignatureTimestamp(videoId);
            if (sts != null) cachedSignatureTimestamp = sts;
            return sts;
        } catch (Throwable ignored) {
            return null;
        }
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
                if (f.optInt("bitrate", 0) <= 105000) prioritized.add(f);
            }
            prioritized.add(audioFormats.get(audioFormats.size() - 1));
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
        }
        for (JSONObject f : audioFormats) {
            if (f.optString("mimeType", "").contains("audio/mp4") && !prioritized.contains(f)) {
                prioritized.add(f);
            }
        }
        for (JSONObject f : audioFormats) {
            if (!prioritized.contains(f)) {
                prioritized.add(f);
            }
        }

        for (JSONObject f : prioritized) {
            String resolved = resolveFormatUrl(f, videoId, isWebClient);
            if (resolved != null && !resolved.isEmpty()) {
                return resolved;
            }
        }
        return null;
    }

    private String resolveFormatUrl(JSONObject format, String videoId, boolean isWebClient) {
        if (format == null) return null;
        String direct = format.optString("url", "");
        if (!direct.isEmpty()) {
            if (isWebClient && videoId != null && !videoId.isEmpty()) {
                try {
                    ensureNewPipeInitialized();
                    String deobf = YoutubeJavaScriptPlayerManager.getUrlWithThrottlingParameterDeobfuscated(videoId, direct);
                    if (deobf != null && !deobf.isEmpty()) return deobf;
                } catch (Throwable ignored) {}
            }
            return direct;
        }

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

            String sep = baseUrl.contains("?") ? "&" : "?";
            String signedUrl = baseUrl + sep + URLEncoder.encode(sigParam, "UTF-8") + "=" + URLEncoder.encode(decSig, "UTF-8");
            try {
                String deobf = YoutubeJavaScriptPlayerManager.getUrlWithThrottlingParameterDeobfuscated(videoId, signedUrl);
                if (deobf != null && !deobf.isEmpty()) return deobf;
            } catch (Throwable ignored) {}
            return signedUrl;
        } catch (Throwable ignored) {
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
        okhttp3.Request.Builder rb = new okhttp3.Request.Builder()
            .url(urlStr)
            .get()
            .header("User-Agent", userAgent);
        if (!deepProbe) {
            rb.header("Range", "bytes=0-2047");
        }
        long reportedLength = -1L;
        try (Response resp = client.newCall(rb.build()).execute()) {
            int code = resp.code();
            if (code != 200 && code != 206) return false;
            if (!deepProbe) return true;
            try {
                String cl = resp.header("Content-Length");
                if (cl != null && !cl.isEmpty()) {
                    reportedLength = Long.parseLong(cl.trim());
                }
            } catch (Throwable ignored) {}
        } catch (Throwable ignored) {
            return false;
        }
        // Reject streams capped around ~300KB that return 200/206 only at start but 403 mid-track
        if (reportedLength > 650_000L || reportedLength <= 0L) {
            okhttp3.Request midReq = new okhttp3.Request.Builder()
                .url(urlStr)
                .get()
                .header("User-Agent", userAgent)
                .header("Range", "bytes=524288-540671")
                .build();
            try (Response midResp = client.newCall(midReq).execute()) {
                int mc = midResp.code();
                if (mc == 416 && reportedLength <= 0L) {
                    return true;
                }
                return mc == 200 || mc == 206;
            } catch (Throwable ignored) {
                return false;
            }
        }
        return true;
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
            }
            for (AudioStream s : usable) {
                String fmt = s.getFormat() != null ? s.getFormat().getName().toLowerCase(Locale.ROOT) : "";
                if ((fmt.contains("m4a") || fmt.contains("mp4")) && !ordered.contains(s)) {
                    ordered.add(s);
                }
            }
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

    private ResolvedStream resolveInnerTubeStreamNative(String videoId, String quality, CancelCheck cancelCheck) {
        if (cancelCheck != null && cancelCheck.isCancelled()) return null;
        String vd = getVisitorDataNative();
        try {
            // 1. WEB_REMIX & MWEB with on-device BotGuard PoToken + in-process JS cipher/n-param solver first
            // (avoids wasting ~1s on ANDROID/IOS 403 probes on major-label tracks)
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
                            String direct = selectBestAudioFromJson(json.optJSONObject("streamingData"), quality, videoId, true);
                            if (direct != null && !direct.isEmpty()) {
                                if (tokens.mediaToken != null && !tokens.mediaToken.isEmpty() && !direct.contains("&pot=")) {
                                    direct = direct + "&pot=" + URLEncoder.encode(tokens.mediaToken, "UTF-8");
                                }
                                if (probeStreamPlayable(direct, NEWPIPE_UA, true)) {
                                    return new ResolvedStream(direct, NEWPIPE_UA, "ExoPlayer(YTM-WEB)");
                                }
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
                            String direct = selectBestAudioFromJson(json.optJSONObject("streamingData"), quality, videoId, true);
                            if (direct != null && !direct.isEmpty()) {
                                if (tokens.mediaToken != null && !tokens.mediaToken.isEmpty() && !direct.contains("&pot=")) {
                                    direct = direct + "&pot=" + URLEncoder.encode(tokens.mediaToken, "UTF-8");
                                }
                                if (probeStreamPlayable(direct, MWEB_UA, true)) {
                                    return new ResolvedStream(direct, MWEB_UA, "ExoPlayer(YT-MWEB)");
                                }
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
                    String direct = selectBestAudioFromJson(json.optJSONObject("streamingData"), quality, videoId, false);
                    if (direct != null && !direct.isEmpty() && probeStreamPlayable(direct, androidClientUa, true)) {
                        return new ResolvedStream(direct, androidClientUa, "ExoPlayer(YT-AND)");
                    }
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
                    String direct = selectBestAudioFromJson(json.optJSONObject("streamingData"), quality, videoId, false);
                    if (direct != null && !direct.isEmpty() && probeStreamPlayable(direct, iosClientUa, true)) {
                        return new ResolvedStream(direct, iosClientUa, "ExoPlayer(YT-IOS)");
                    }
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
                    String direct = selectBestAudioFromJson(json.optJSONObject("streamingData"), quality, videoId, false);
                    if (direct != null && !direct.isEmpty() && probeStreamPlayable(direct, ANDROID_VR_UA, true)) {
                        return new ResolvedStream(direct, ANDROID_VR_UA, "ExoPlayer(YT-VR)");
                    }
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
        if (videoId == null || videoId.isEmpty() || videoId.startsWith("local_") || videoId.startsWith("jiosaavn:")) {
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
        mainHandler.post(() -> {
            this.currentVideoId = videoId != null ? videoId : "";
            this.currentQuality = (quality != null && !quality.isEmpty()) ? quality : "high";
            this.currentTitle = title != null ? title : "SonicView";
            this.currentArtist = artist != null ? artist : "";
            this.currentArtUri = artUri != null ? artUri : "";
            this.userPausedOrStopped = false;
            this.cachedIsBuffering = true;
            this.cachedIsPlaying = false;
            this.cachedPositionMs = 0;
            this.cachedDurationMs = 0;
            this.nextVideoId = "";
            if (player != null) {
                try {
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
            ResolvedStream resolved = (pre != null && (System.currentTimeMillis() - pre.resolvedAtMs) < 15 * 60 * 1000L)
                ? pre.stream
                : resolveStreamNative(videoId, quality, title, artist, () -> playSeq.get() != mySeq);
            if (playSeq.get() != mySeq) return;
            if (resolved != null && resolved.url != null && !resolved.url.isEmpty()) {
                if (videoId != null && !videoId.isEmpty() && !videoId.startsWith("local_") && !videoId.startsWith("jiosaavn:")) {
                    if (preloadedStreams.size() > 16) preloadedStreams.clear();
                    preloadedStreams.put(videoId, new PreloadedStream(resolved, System.currentTimeMillis()));
                }
                lastError = "";
                lastEngineSource = (pre != null && resolved == pre.stream)
                    ? resolved.source + "+Cache"
                    : resolved.source;
                activeStreamUserAgent = resolved.userAgent;
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        playTrackInternal(resolved.url, title, artist, artUri, false);
                    }
                });
            } else {
                lastEngineSource = "Fallback(IFrame)";
                if (lastError == null || lastError.isEmpty()) lastError = "Track not on direct CDN/YT";
                mainHandler.post(() -> {
                    if (playSeq.get() == mySeq) {
                        userPausedOrStopped = true;
                        cachedIsBuffering = false;
                        updateForegroundNotification(false);
                        notifyWebview("error");
                    }
                });
            }
        });
    }

    public synchronized void setNextTrackInfo(String videoId, String quality, String title, String artist, String artUri) {
        this.nextVideoId = videoId != null ? videoId : "";
        this.nextQuality = quality != null ? quality : "high";
        this.nextTitle = title != null ? title : "";
        this.nextArtist = artist != null ? artist : "";
        this.nextArtUri = artUri != null ? artUri : "";
        scheduleUpcomingPrefetch();
    }

    private void scheduleUpcomingPrefetch() {
        final long myEpoch = prefetchEpoch.incrementAndGet();
        final List<QueueTrack> targets = new ArrayList<>();
        int idx = currentQueueIndex;
        if (idx < 0) {
            syncQueueIndexToVideoId(currentVideoId);
            idx = currentQueueIndex;
        }
        if (idx >= 0 && !nativeQueue.isEmpty()) {
            int nextIdx = idx + 1;
            if (nextIdx < nativeQueue.size()) {
                targets.add(nativeQueue.get(nextIdx));
            }
        }
        if (nextVideoId != null && !nextVideoId.isEmpty()) {
            boolean alreadyIncluded = false;
            for (QueueTrack qt : targets) {
                if (nextVideoId.equals(qt.id)) {
                    alreadyIncluded = true;
                    break;
                }
            }
            if (!alreadyIncluded) {
                targets.add(0, new QueueTrack(nextVideoId, nextQuality, nextTitle, nextArtist, nextArtUri));
            }
        }
        if (targets.isEmpty()) return;

        prefetchExecutor.execute(() -> {
            for (QueueTrack qt : targets) {
                if (prefetchEpoch.get() != myEpoch || userPausedOrStopped) return;
                prefetchSingleTrack(qt, myEpoch);
            }
        });
    }

    private void prefetchSingleTrack(QueueTrack track, long myEpoch) {
        if (track == null || track.id == null || track.id.isEmpty()) return;
        if (track.id.startsWith("local_") || track.id.startsWith("jiosaavn:")) return;
        if (getVerifiedOfflineUri(track.id) != null) return;

        try {
            PreloadedStream existing = preloadedStreams.get(track.id);
            ResolvedStream resolved = (existing != null && (System.currentTimeMillis() - existing.resolvedAtMs) < 15 * 60 * 1000L)
                ? existing.stream
                : resolveStreamNative(track.id, track.quality, track.title, track.artist,
                    () -> prefetchEpoch.get() != myEpoch || userPausedOrStopped);

            if (resolved == null || resolved.url == null || resolved.url.isEmpty()) return;
            if (prefetchEpoch.get() != myEpoch) return;

            rememberStreamUserAgent(resolved);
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
                        if (prefetchEpoch.get() != myEpoch || bytesDone >= 4L * 1024L * 1024L) {
                            if (holder[0] != null) holder[0].cancel();
                        }
                    }
                );
                try {
                    holder[0].cache();
                    cacheVerified = true;
                } catch (Throwable cacheErr) {
                    // Cancel after >= 128KB is expected when epoch shifts; failing at <128KB indicates a 403/IO trap
                    cacheVerified = cachedBytes[0] >= 128L * 1024L;
                }
            }
            if (cacheVerified && prefetchEpoch.get() == myEpoch) {
                if (preloadedStreams.size() > 12) {
                    preloadedStreams.clear();
                }
                preloadedStreams.put(track.id, new PreloadedStream(resolved, System.currentTimeMillis()));
            } else {
                preloadedStreams.remove(track.id);
            }
        } catch (Throwable ignored) {
            preloadedStreams.remove(track.id);
        }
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

    private long downloadResolvedStreamToFile(ResolvedStream stream, File tmpAudio, OkHttpClient dlClient, String videoId) throws Exception {
        if (stream == null || stream.url == null || stream.url.isEmpty()) return -1L;
        if (tmpAudio.exists()) tmpAudio.delete();

        String ua = stream.userAgent != null ? stream.userAgent : CHROME_MOBILE_UA;
        boolean isGoogleVideo = stream.url.contains("googlevideo.com");

        if (isGoogleVideo) {
            // Chunked 512KB Range requests bypass YouTube's single-GET ~66KB/s bandwidth throttle
            final long CHUNK_SIZE = 524288L;
            long offset = 0L;
            long totalLen = -1L;
            try (FileOutputStream fos = new FileOutputStream(tmpAudio)) {
                while (true) {
                    long endByte = (totalLen > 0L)
                        ? Math.min(offset + CHUNK_SIZE - 1L, totalLen - 1L)
                        : (offset + CHUNK_SIZE - 1L);
                    okhttp3.Request chunkReq = new okhttp3.Request.Builder()
                        .url(stream.url)
                        .get()
                        .header("User-Agent", ua)
                        .header("Range", "bytes=" + offset + "-" + endByte)
                        .build();
                    long chunkWritten = 0L;
                    try (Response resp = dlClient.newCall(chunkReq).execute()) {
                        if (resp.code() == 416) {
                            break;
                        }
                        if (!resp.isSuccessful() || resp.body() == null) {
                            return -resp.code();
                        }
                        String ctype = resp.header("Content-Type", "");
                        if (ctype != null && ctype.toLowerCase(Locale.ROOT).contains("text/html")) {
                            return -1L;
                        }
                        if (totalLen <= 0L) {
                            totalLen = parseTotalLengthFromContentRange(resp.header("Content-Range", ""));
                            if (totalLen <= 0L && resp.code() == 200) {
                                totalLen = resp.body().contentLength();
                            }
                        }
                        boolean isFullSingleResponse = (resp.code() == 200);
                        try (InputStream in = resp.body().byteStream()) {
                            byte[] buf = new byte[32768];
                            int read;
                            while ((read = in.read(buf)) != -1) {
                                fos.write(buf, 0, read);
                                chunkWritten += read;
                                offset += read;
                                if (totalLen > 0L) {
                                    int pct = (int) Math.min(96L, Math.max(8L, (offset * 88L) / totalLen + 8L));
                                    offlineDownloadProgress.put(videoId, pct);
                                } else {
                                    int pct = (int) Math.min(90L, 12L + (offset / 65536L));
                                    offlineDownloadProgress.put(videoId, pct);
                                }
                            }
                        }
                        if (isFullSingleResponse || chunkWritten == 0L) {
                            break;
                        }
                        if (totalLen > 0L && offset >= totalLen) {
                            break;
                        }
                        if (chunkWritten < CHUNK_SIZE && totalLen <= 0L) {
                            break;
                        }
                    }
                }
                fos.flush();
            }
            if (offset < 16384L) return -1L;
            if (totalLen > 0L && offset < (long) (totalLen * 0.90)) return -1L;
            return offset;
        }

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
                byte[] buf = new byte[32768];
                int read;
                while ((read = in.read(buf)) != -1) {
                    fos.write(buf, 0, read);
                    written += read;
                    if (totalLen > 0L) {
                        int pct = (int) Math.min(96L, Math.max(8L, (written * 90L) / totalLen + 6L));
                        offlineDownloadProgress.put(videoId, pct);
                    } else {
                        int pct = (int) Math.min(90L, 12L + (written / 65536L));
                        offlineDownloadProgress.put(videoId, pct);
                    }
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

    public JSONObject downloadTrackOfflineNative(String videoId, String quality, String title, String artist, String artUri) {
        JSONObject res = new JSONObject();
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

            offlineDownloadProgress.put(videoId, 5);

            String safeId = sanitizeOfflineId(videoId);
            File audioDir = new File(getFilesDir(), "offline_audio");
            if (!audioDir.exists()) audioDir.mkdirs();
            File finalAudio = new File(audioDir, safeId + ".m4a");
            File tmpAudio = new File(audioDir, safeId + ".m4a.tmp");

            OkHttpClient dlClient = new OkHttpClient.Builder()
                .connectionPool(new ConnectionPool(4, 30, TimeUnit.SECONDS))
                .connectTimeout(12, TimeUnit.SECONDS)
                .readTimeout(60, TimeUnit.SECONDS)
                .writeTimeout(30, TimeUnit.SECONDS)
                .callTimeout(180, TimeUnit.SECONDS)
                .followRedirects(true)
                .followSslRedirects(true)
                .build();

            List<ResolvedStream> candidates = new ArrayList<>();
            PreloadedStream pre = preloadedStreams.get(videoId);
            if (pre != null && (System.currentTimeMillis() - pre.resolvedAtMs) < 25 * 60 * 1000L && pre.stream != null) {
                candidates.add(pre.stream);
            }
            if (videoId.startsWith("jiosaavn:")) {
                String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
                if (cdnUrl != null && !cdnUrl.isEmpty()) {
                    candidates.add(new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)"));
                }
            } else {
                ResolvedStream primary = resolveStreamNative(videoId, quality, title, artist);
                if (primary != null) candidates.add(primary);
            }

            offlineDownloadProgress.put(videoId, 12);
            long written = -1L;
            for (ResolvedStream cand : candidates) {
                written = downloadResolvedStreamToFile(cand, tmpAudio, dlClient, videoId);
                if (written >= 16384L) break;
            }

            // Fallback through NewPipe and JioSaavn CDN if primary URL rejected flat GET (e.g. HTTP 403/incomplete)
            if (written < 16384L && !videoId.startsWith("jiosaavn:")) {
                ResolvedStream np = resolveNewPipeStreamNative(videoId, quality);
                if (np != null) {
                    written = downloadResolvedStreamToFile(np, tmpAudio, dlClient, videoId);
                }
            }
            if (written < 16384L) {
                String cdnUrl = resolveJioSaavnStreamNative(title, artist, quality);
                if (cdnUrl != null && !cdnUrl.isEmpty()) {
                    written = downloadResolvedStreamToFile(
                        new ResolvedStream(cdnUrl, CHROME_MOBILE_UA, "ExoPlayer(CDN)"),
                        tmpAudio, dlClient, videoId
                    );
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
            if (artUri != null && (artUri.startsWith("http://") || artUri.startsWith("https://"))) {
                try {
                    okhttp3.Request imgReq = new okhttp3.Request.Builder()
                        .url(artUri)
                        .get()
                        .header("User-Agent", CHROME_MOBILE_UA)
                        .build();
                    try (Response imgResp = dlClient.newCall(imgReq).execute()) {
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
                                artDataUrl = "data:" + mime + ";base64," + Base64.encodeToString(imgBytes, Base64.NO_WRAP);
                            }
                        }
                    }
                } catch (Throwable ignored) {}
            }

            offlineDownloadProgress.put(videoId, 100);
            res.put("ok", true);
            res.put("audioUri", Uri.fromFile(finalAudio).toString());
            res.put("sizeBytes", written);
            if (!artDataUrl.isEmpty()) res.put("artDataUrl", artDataUrl);
            return res;
        } catch (Throwable t) {
            offlineDownloadProgress.remove(videoId);
            try {
                res.put("ok", false);
                res.put("error", t.getMessage() != null ? t.getMessage() : "Offline download failed");
            } catch (Throwable ignored) {}
            return res;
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

    private synchronized void playTrackInternal(String url, String title, String artist, String artUri, boolean incrementSeq) {
        if (player == null || !isAllowedPlaybackUri(url)) return;

        try {
            if (incrementSeq) {
                playSeq.incrementAndGet(); // Cancel any older pending native resolution
            }
            this.userPausedOrStopped = false;
            this.currentTitle = title != null ? title : "SonicView";
            this.currentArtist = artist != null ? artist : "";
            this.currentArtUri = artUri != null ? artUri : "";

            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .setTitle(this.currentTitle)
                .setArtist(this.currentArtist);

            if (!this.currentArtUri.isEmpty()) {
                try {
                    metaBuilder.setArtworkUri(Uri.parse(this.currentArtUri));
                } catch (Exception ignored) {}
            }

            MediaItem mediaItem = new MediaItem.Builder()
                .setUri(Uri.parse(url))
                .setMediaMetadata(metaBuilder.build())
                .build();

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

            cachedIsPlaying = true;
            cachedPositionMs = 0;
            currentFadeVolume = crossfadeSec > 0.5 ? 0.08f : 1.0f;
            player.setVolume(currentFadeVolume);
            acquireLocks();
            promoteToForeground(true);
            player.setMediaItem(mediaItem);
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
            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .setTitle(title != null ? title : "SonicView")
                .setArtist(artist != null ? artist : "");

            if (artUri != null && !artUri.isEmpty()) {
                try {
                    metaBuilder.setArtworkUri(Uri.parse(artUri));
                } catch (Exception ignored) {}
            }

            MediaItem nextItem = new MediaItem.Builder()
                .setUri(Uri.parse(url))
                .setMediaMetadata(metaBuilder.build())
                .build();

            player.addMediaItem(nextItem);
        } catch (Throwable ignored) {}
    }

    public synchronized void resumeAudio() {
        if (player != null) {
            try {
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
                userPausedOrStopped = true;
                cachedIsPlaying = false;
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
                player.seekTo(msec);
                cachedPositionMs = Math.max(0, msec);
            } catch (Throwable ignored) {}
        }
    }

    public synchronized void stopAudio() {
        if (player != null) {
            try {
                playSeq.incrementAndGet();
                userPausedOrStopped = true;
                nextVideoId = "";
                currentVideoId = "";
                nativeQueue.clear();
                currentQueueIndex = -1;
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
        mainHandler.removeCallbacks(stateSyncRunnable);
        resolverExecutor.shutdownNow();
        prefetchExecutor.shutdownNow();
        releaseLocks();
        if (nativeEqualizer != null) {
            try { nativeEqualizer.release(); } catch (Exception ignored) {}
            nativeEqualizer = null;
        }
        if (nativeBassBoost != null) {
            try { nativeBassBoost.release(); } catch (Exception ignored) {}
            nativeBassBoost = null;
        }
        if (nativeVirtualizer != null) {
            try { nativeVirtualizer.release(); } catch (Exception ignored) {}
            nativeVirtualizer = null;
        }
        if (nativeLoudnessEnhancer != null) {
            try { nativeLoudnessEnhancer.release(); } catch (Exception ignored) {}
            nativeLoudnessEnhancer = null;
        }
        if (mediaSession != null) {
            try { mediaSession.release(); } catch (Exception ignored) {}
            mediaSession = null;
        }
        if (botGuardSession != null) {
            try { botGuardSession.shutdown(); } catch (Exception ignored) {}
            botGuardSession = null;
        }
        if (player != null) {
            try { player.release(); } catch (Exception ignored) {}
            player = null;
        }
        super.onDestroy();
    }
}
