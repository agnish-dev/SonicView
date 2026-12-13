package com.sonicview.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;
import org.schabi.newpipe.extractor.utils.JavaScriptInterpreter;

import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Out-of-process Chromium V8 implementation of NewPipeExtractor's JavaScriptInterpreter.
 * Executes large player scripts inside Chromium V8 via one-shot script transfer,
 * with TTL-based strike tracking, event-driven readiness, and 45s idle disposal.
 */
public final class OffscreenJsEvaluator implements JavaScriptInterpreter {
    private static final String BRIDGE_NAME = "SvJsEvalBridge";
    private static final String WEB_UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final long IDLE_DISPOSE_MS = 45_000L;
    private static final int MAX_FAILED_ENTRIES = 16;

    private final Context appContext;
    private final Handler mainHandler;
    private final Object evalLock = new Object();
    private final Object pendingScriptLock = new Object();
    private final AtomicInteger seq = new AtomicInteger(0);
    private final AtomicInteger activeCalls = new AtomicInteger(0);
    private final ConcurrentHashMap<Integer, EvalWaiter> waiters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, FailedEntry> failedScriptEntries = new ConcurrentHashMap<>();

    private volatile WebView jsWebView;
    private volatile CountDownLatch pageReadyLatch;
    private volatile String loadedScriptKey = "";
    private volatile boolean shuttingDown = false;
    private volatile long lastUsedAtMs = 0L;
    private volatile int pendingScriptCallId = -1;
    private volatile String pendingScriptCode = null;

    private final Runnable idleDisposeRunnable = new Runnable() {
        @Override
        public void run() {
            if (shuttingDown || activeCalls.get() > 0 || !waiters.isEmpty()) return;
            long idleElapsed = System.currentTimeMillis() - lastUsedAtMs;
            if (idleElapsed >= IDLE_DISPOSE_MS - 500L) {
                resetWebViewInternal();
            }
        }
    };

    private static final class EvalWaiter {
        final CountDownLatch latch = new CountDownLatch(1);
        volatile boolean ok = false;
        volatile String value = "";
    }

    private static final class FailedEntry {
        final int strikes;
        final long disabledUntilMs;

        FailedEntry(int strikes, long disabledUntilMs) {
            this.strikes = strikes;
            this.disabledUntilMs = disabledUntilMs;
        }
    }

    public OffscreenJsEvaluator(Context context) {
        this.appContext = context.getApplicationContext();
        this.mainHandler = new Handler(Looper.getMainLooper());
    }

    @Override
    public String run(String code, String functionName, String... params) {
        if (shuttingDown || code == null || code.isEmpty() || functionName == null || functionName.isEmpty()) {
            throw new IllegalStateException("Offscreen JS evaluator unavailable");
        }

        final String scriptKey = code.length() + ":" + code.hashCode();
        final String failKey = scriptKey + ":" + functionName;
        if (isFailureDisabled(failKey)) {
            throw new IllegalStateException("Skipped cooling-down player JS: " + failKey);
        }

        activeCalls.incrementAndGet();
        mainHandler.removeCallbacks(idleDisposeRunnable);
        try {
            synchronized (evalLock) {
                if (shuttingDown) {
                    throw new IllegalStateException("Offscreen JS evaluator shut down");
                }
                if (isFailureDisabled(failKey)) {
                    throw new IllegalStateException("Skipped cooling-down player JS: " + failKey);
                }

                try {
                    if (jsWebView == null || !scriptKey.equals(loadedScriptKey)) {
                        resetAndLoadBlank();
                        String initErr = evalGlobalScriptSync(code, 4000L);
                        if (!"OK".equals(initErr)) {
                            throw new RuntimeException("Player script init failed: " + initErr);
                        }
                        loadedScriptKey = scriptKey;
                    }

                    JSONArray argsJson = new JSONArray();
                    if (params != null) {
                        for (String p : params) {
                            argsJson.put(p != null ? p : "");
                        }
                    }
                    String invokeJs =
                        "window.__svExec(" + JSONObject.quote(functionName) + ", " + argsJson.toString() + ")";
                    String result = evalExprSync(invokeJs, 3500L);
                    failedScriptEntries.remove(failKey);
                    return result;
                } catch (Throwable t) {
                    recordFailure(failKey, t);
                    loadedScriptKey = "";
                    if (isTimeoutError(t)) {
                        resetWebViewInternal();
                    }
                    if (t instanceof RuntimeException) {
                        throw (RuntimeException) t;
                    }
                    throw new RuntimeException("Offscreen V8 execution failed: " + t.getMessage(), t);
                }
            }
        } finally {
            lastUsedAtMs = System.currentTimeMillis();
            if (activeCalls.decrementAndGet() <= 0 && !shuttingDown && jsWebView != null) {
                mainHandler.postDelayed(idleDisposeRunnable, IDLE_DISPOSE_MS);
            }
        }
    }

    private boolean isFailureDisabled(String failKey) {
        FailedEntry entry = failedScriptEntries.get(failKey);
        if (entry == null) return false;
        long now = System.currentTimeMillis();
        if (now >= entry.disabledUntilMs) {
            failedScriptEntries.remove(failKey, entry);
            return false;
        }
        return true;
    }

    private static boolean isTimeoutError(Throwable t) {
        if (t == null) return false;
        String msg = String.valueOf(t.getMessage()).toLowerCase(Locale.US);
        return (t instanceof InterruptedException)
            || msg.contains("timed out")
            || msg.contains("timeout")
            || msg.contains("disposed");
    }

    private void recordFailure(String failKey, Throwable err) {
        long now = System.currentTimeMillis();
        Iterator<Map.Entry<String, FailedEntry>> it = failedScriptEntries.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, FailedEntry> next = it.next();
            if (now >= next.getValue().disabledUntilMs) {
                it.remove();
            }
        }
        if (failedScriptEntries.size() >= MAX_FAILED_ENTRIES) {
            failedScriptEntries.clear();
        }

        FailedEntry prev = failedScriptEntries.get(failKey);
        int strikes = prev != null ? prev.strikes + 1 : 1;
        long cooldownMs;
        if (isTimeoutError(err)) {
            if (strikes <= 1) {
                cooldownMs = 0L; // Allow an immediate retry after a single transient timeout
            } else if (strikes == 2) {
                cooldownMs = 2L * 60L * 1000L;
            } else {
                cooldownMs = 5L * 60L * 1000L;
            }
        } else {
            cooldownMs = strikes <= 1 ? (10L * 60L * 1000L) : (15L * 60L * 1000L);
        }

        if (cooldownMs > 0L) {
            failedScriptEntries.put(failKey, new FailedEntry(strikes, now + cooldownMs));
        } else {
            failedScriptEntries.put(failKey, new FailedEntry(strikes, now));
        }
    }

    private void resetAndLoadBlank() throws Exception {
        final CountDownLatch latch = new CountDownLatch(1);
        pageReadyLatch = latch;
        mainHandler.post(() -> {
            try {
                if (jsWebView == null) {
                    jsWebView = createWebView();
                } else {
                    jsWebView.stopLoading();
                }
                jsWebView.loadDataWithBaseURL(
                    "https://www.youtube.com/",
                    "<!doctype html><html><body></body></html>",
                    "text/html",
                    "UTF-8",
                    null
                );
            } catch (Throwable ignored) {
                latch.countDown();
            }
        });
        if (!latch.await(3, TimeUnit.SECONDS)) {
            pageReadyLatch = null;
            throw new RuntimeException("Timed out creating offscreen V8 context");
        }
        pageReadyLatch = null;
        loadedScriptKey = "";
    }

    private String evalGlobalScriptSync(String scriptCode, long timeoutMs) throws Exception {
        final int callId = seq.incrementAndGet();
        synchronized (pendingScriptLock) {
            pendingScriptCallId = callId;
            pendingScriptCode = scriptCode;
        }
        String body =
            "(0, eval)(" + BRIDGE_NAME + ".consumePendingScript(" + callId + "));\n" +
            "window.__svExec = function(fn, args){\n" +
            "  var f = window[fn];\n" +
            "  if (typeof f !== 'function') throw new Error('Missing JS function: ' + fn);\n" +
            "  return f.apply(null, args || []);\n" +
            "};\n" +
            BRIDGE_NAME + ".onResult(" + callId + ",true,'OK');";
        try {
            return dispatchWrappedCallSync(callId, body, timeoutMs);
        } finally {
            synchronized (pendingScriptLock) {
                if (pendingScriptCallId == callId) {
                    pendingScriptCode = null;
                    pendingScriptCallId = -1;
                }
            }
        }
    }

    private String evalExprSync(String expr, long timeoutMs) throws Exception {
        final int callId = seq.incrementAndGet();
        String body =
            "var __r = (" + expr + ");\n" +
            BRIDGE_NAME + ".onResult(" + callId + ",true,__r==null?'':String(__r));";
        return dispatchWrappedCallSync(callId, body, timeoutMs);
    }

    private String dispatchWrappedCallSync(int callId, String bodyJs, long timeoutMs) throws Exception {
        final EvalWaiter waiter = new EvalWaiter();
        waiters.put(callId, waiter);

        final String wrapped =
            "(function(){try{\n" +
            bodyJs +
            "\n}catch(e){" +
            BRIDGE_NAME + ".onResult(" + callId + ",false,String(e&&e.stack?e.stack:e));" +
            "}})();";

        mainHandler.post(() -> {
            WebView wv = jsWebView;
            if (wv == null || shuttingDown) {
                waiter.ok = false;
                waiter.value = "WebView disposed";
                waiter.latch.countDown();
                return;
            }
            try {
                wv.onResume();
                wv.resumeTimers();
                wv.evaluateJavascript(wrapped, null);
            } catch (Throwable t) {
                waiter.ok = false;
                waiter.value = String.valueOf(t.getMessage());
                waiter.latch.countDown();
            }
        });

        try {
            if (!waiter.latch.await(timeoutMs, TimeUnit.MILLISECONDS)) {
                throw new RuntimeException("Offscreen V8 eval timed out");
            }
            if (!waiter.ok) {
                throw new RuntimeException(waiter.value != null ? waiter.value : "V8 eval error");
            }
            return waiter.value;
        } finally {
            waiters.remove(callId);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView createWebView() {
        WebView wv = new WebView(appContext);
        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(false);
        }
        settings.setUserAgentString(WEB_UA);
        wv.addJavascriptInterface(new ResultBridge(), BRIDGE_NAME);
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                CountDownLatch latch = pageReadyLatch;
                if (latch != null) {
                    latch.countDown();
                }
            }
        });
        return wv;
    }

    private final class ResultBridge {
        @JavascriptInterface
        public String consumePendingScript(int callId) {
            synchronized (pendingScriptLock) {
                if (callId == pendingScriptCallId) {
                    String script = pendingScriptCode;
                    pendingScriptCode = null;
                    pendingScriptCallId = -1;
                    return script != null ? script : "";
                }
                return "";
            }
        }

        @JavascriptInterface
        public void onResult(int callId, boolean ok, String value) {
            EvalWaiter w = waiters.get(callId);
            if (w != null) {
                w.ok = ok;
                w.value = value != null ? value : "";
                w.latch.countDown();
            }
        }
    }

    private void resetWebViewInternal() {
        loadedScriptKey = "";
        final WebView old = jsWebView;
        jsWebView = null;
        if (old != null) {
            mainHandler.post(() -> {
                try {
                    old.stopLoading();
                    old.removeJavascriptInterface(BRIDGE_NAME);
                    old.setWebViewClient(new WebViewClient());
                    old.loadUrl("about:blank");
                    old.clearHistory();
                    old.destroy();
                } catch (Throwable ignored) {}
            });
        }
    }

    public void shutdown() {
        shuttingDown = true;
        mainHandler.removeCallbacks(idleDisposeRunnable);
        CountDownLatch latch = pageReadyLatch;
        pageReadyLatch = null;
        if (latch != null) {
            latch.countDown();
        }
        synchronized (pendingScriptLock) {
            pendingScriptCode = null;
            pendingScriptCallId = -1;
        }
        for (EvalWaiter w : waiters.values()) {
            w.ok = false;
            w.value = "shutdown";
            w.latch.countDown();
        }
        waiters.clear();
        resetWebViewInternal();
    }
}
