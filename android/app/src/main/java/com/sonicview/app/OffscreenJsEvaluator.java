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

import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Out-of-process Chromium V8 implementation of NewPipeExtractor's JavaScriptInterpreter.
 * Keeps multi-megabyte player scripts and AST parsing off the 256MB Android Dalvik Java heap,
 * with script reuse and a failed-script circuit breaker so broken extractors never stall or spike RAM.
 */
public final class OffscreenJsEvaluator implements JavaScriptInterpreter {
    private static final String BRIDGE_NAME = "SvJsEvalBridge";
    private static final String WEB_UA =
        "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    private final Context appContext;
    private final Handler mainHandler;
    private final Object evalLock = new Object();
    private final AtomicInteger seq = new AtomicInteger(0);
    private final ConcurrentHashMap<Integer, EvalWaiter> waiters = new ConcurrentHashMap<>();
    private final Set<String> failedScriptKeys = Collections.synchronizedSet(new HashSet<>());

    private volatile WebView jsWebView;
    private volatile String loadedScriptKey = "";
    private volatile boolean shuttingDown = false;

    private static final class EvalWaiter {
        final CountDownLatch latch = new CountDownLatch(1);
        volatile boolean ok = false;
        volatile String value = "";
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
        if (failedScriptKeys.contains(failKey)) {
            throw new IllegalStateException("Skipped previously failed player JS: " + failKey);
        }

        synchronized (evalLock) {
            if (shuttingDown) {
                throw new IllegalStateException("Offscreen JS evaluator shut down");
            }
            if (failedScriptKeys.contains(failKey)) {
                throw new IllegalStateException("Skipped previously failed player JS: " + failKey);
            }

            try {
                if (jsWebView == null || !scriptKey.equals(loadedScriptKey)) {
                    resetAndLoadBlank();
                    String initErr = evalGlobalScriptSync(code, 4000L);
                    if (!"OK".equals(initErr)) {
                        rememberFailure(failKey);
                        resetWebViewInternal();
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
                return evalExprSync(invokeJs, 3500L);
            } catch (Throwable t) {
                rememberFailure(failKey);
                loadedScriptKey = "";
                if (t instanceof RuntimeException) {
                    throw (RuntimeException) t;
                }
                throw new RuntimeException("Offscreen V8 execution failed: " + t.getMessage(), t);
            }
        }
    }

    private void rememberFailure(String failKey) {
        if (failedScriptKeys.size() > 16) {
            failedScriptKeys.clear();
        }
        failedScriptKeys.add(failKey);
    }

    private void resetAndLoadBlank() throws Exception {
        final CountDownLatch readyLatch = new CountDownLatch(1);
        mainHandler.post(() -> {
            try {
                if (jsWebView == null) {
                    jsWebView = createWebView();
                } else {
                    jsWebView.stopLoading();
                }
                jsWebView.loadDataWithBaseURL("https://www.youtube.com/", "<!doctype html><html><body></body></html>", "text/html", "UTF-8", null);
            } catch (Throwable ignored) {}
            // Schedule countDown on next frame so page context is active cleanly
            mainHandler.postDelayed(readyLatch::countDown, 120);
        });
        if (!readyLatch.await(3, TimeUnit.SECONDS)) {
            throw new RuntimeException("Timed out creating offscreen V8 context");
        }
        loadedScriptKey = "";
    }

    private String evalGlobalScriptSync(String scriptCode, long timeoutMs) throws Exception {
        String body =
            "(0, eval)(" + JSONObject.quote(scriptCode) + ");\n" +
            "window.__svExec = function(fn, args){\n" +
            "  var f = window[fn];\n" +
            "  if (typeof f !== 'function') throw new Error('Missing JS function: ' + fn);\n" +
            "  return f.apply(null, args || []);\n" +
            "};\n" +
            BRIDGE_NAME + ".onResult(%ID%,true,'OK');";
        return dispatchWrappedSync(body, timeoutMs);
    }

    private String evalExprSync(String expr, long timeoutMs) throws Exception {
        String body =
            "var __r = (" + expr + ");\n" +
            BRIDGE_NAME + ".onResult(%ID%,true,__r==null?'':String(__r));";
        return dispatchWrappedSync(body, timeoutMs);
    }

    private String dispatchWrappedSync(String bodyTemplateWithIdPlaceholder, long timeoutMs) throws Exception {
        final int callId = seq.incrementAndGet();
        final EvalWaiter waiter = new EvalWaiter();
        waiters.put(callId, waiter);

        final String wrapped =
            "(function(){try{\n" +
            bodyTemplateWithIdPlaceholder.replace("%ID%", String.valueOf(callId)) +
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
        wv.setWebViewClient(new WebViewClient());
        return wv;
    }

    private final class ResultBridge {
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
        for (EvalWaiter w : waiters.values()) {
            w.ok = false;
            w.value = "shutdown";
            w.latch.countDown();
        }
        waiters.clear();
        resetWebViewInternal();
    }
}
