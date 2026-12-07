package com.sonicview.app;

import android.Manifest;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static MainActivity instance;
    private boolean isServiceBound = false;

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
        bindPlaybackService();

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
            runOnUiThread(() -> {
                try {
                    SonicViewPlaybackService service = SonicViewPlaybackService.getInstance();
                    if (service != null) {
                        service.setQueue(queueJson, startIndex);
                    } else {
                        startPlaybackService();
                        if (bridge != null && bridge.getWebView() != null) {
                            bridge.getWebView().postDelayed(() -> {
                                SonicViewPlaybackService s = SonicViewPlaybackService.getInstance();
                                if (s != null) s.setQueue(queueJson, startIndex);
                            }, 250);
                        }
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
