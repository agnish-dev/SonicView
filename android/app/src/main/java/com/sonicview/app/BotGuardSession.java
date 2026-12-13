package com.sonicview.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * On-device Proof-of-Origin (PoToken) session manager for SonicView.
 * Runs the standard web integrity challenge inside an isolated offscreen WebView
 * so mobile playback remains 100% decentralized without external token servers.
 */
public final class BotGuardSession {
    public static final class TokenPair {
        public final String sessionToken;
        public final String mediaToken;

        public TokenPair(String sessionToken, String mediaToken) {
            this.sessionToken = sessionToken;
            this.mediaToken = mediaToken;
        }
    }

    private static final String CHALLENGE_CREATE_URL = "https://www.youtube.com/api/jnn/v1/Create";
    private static final String CHALLENGE_EXCHANGE_URL = "https://www.youtube.com/api/jnn/v1/GenerateIT";
    private static final String CHALLENGE_KEY = "AIzaSyDyT5W0Jh49F30Pqqtyfdf7pDLFKLJoAnw";
    private static final String CHALLENGE_CLIENT_ID = "O43z0dpjhgX20SCx4KAo";
    private static final String WEB_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final MediaType PROTO_JSON = MediaType.parse("application/json+protobuf");

    private static final String BRIDGE_NAME = "SonicGuardBridge";
    private static final String RUNNER_HTML =
        "<!DOCTYPE html><html><head><script>" +
        "var _svSignalOut = null;" +
        "var _svMinter = null;" +
        "function svRunChallenge(cfg) {" +
        "  var code = cfg.scriptText;" +
        "  if (!code) throw new Error('missing script');" +
        "  (new Function(code))();" +
        "  var vm = window[cfg.globalName];" +
        "  if (!vm || !vm.a) throw new Error('vm missing');" +
        "  var fns = null;" +
        "  vm.a(cfg.program, function(a,b,c,d){ fns = a; }, true, undefined, function(){}, [[],[]]);" +
        "  return new Promise(function(resolve, reject) {" +
        "    var n = 0;" +
        "    var t = setInterval(function() {" +
        "      if (fns) {" +
        "        clearInterval(t);" +
        "        _svSignalOut = [];" +
        "        try {" +
        "          fns(function(resp){ resolve(resp); }, [undefined, undefined, _svSignalOut, undefined]);" +
        "        } catch (err) { reject(err); }" +
        "      } else if (++n > 10000) {" +
        "        clearInterval(t);" +
        "        reject(new Error('vm timeout'));" +
        "      }" +
        "    }, 1);" +
        "  });" +
        "}" +
        "async function svInitMinter(integrityBytes) {" +
        "  if (!_svSignalOut || typeof _svSignalOut[0] !== 'function') throw new Error('minter factory missing');" +
        "  var m = _svSignalOut[0](integrityBytes);" +
        "  _svMinter = (m && typeof m.then === 'function') ? await m : m;" +
        "  if (typeof _svMinter !== 'function') throw new Error('minter invalid');" +
        "}" +
        "async function svMint(idBytes) {" +
        "  if (!_svMinter) throw new Error('minter not ready');" +
        "  var r = _svMinter(idBytes);" +
        "  var out = (r && typeof r.then === 'function') ? await r : r;" +
        "  return Array.prototype.join.call(out, ',');" +
        "}" +
        "</script></head><body></body></html>";

    private final Context appContext;
    private final OkHttpClient httpClient;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Object sessionLock = new Object();
    private final AtomicInteger seq = new AtomicInteger(0);
    private final ConcurrentHashMap<String, PendingMint> pendingMints = new ConcurrentHashMap<>();

    private WebView webView;
    private volatile boolean initialized = false;
    private volatile boolean dead = false;
    private volatile long expiresAtMs = 0L;
    private volatile String cachedVisitorId = "";
    private volatile String cachedSessionToken = "";

    private volatile AttemptState currentAttempt;

    private static final class AttemptState {
        final CountDownLatch pageReady = new CountDownLatch(1);
        final CountDownLatch challengeLatch = new CountDownLatch(1);
        final CountDownLatch minterLatch = new CountDownLatch(1);
        volatile String challengeResponse;
        volatile String errorMsg;
        volatile boolean dead = false;

        void abort() {
            dead = true;
            pageReady.countDown();
            challengeLatch.countDown();
            minterLatch.countDown();
        }
    }

    private static final class PendingMint {
        final CountDownLatch latch = new CountDownLatch(1);
        volatile String token;
        volatile String error;
    }

    public BotGuardSession(Context context, OkHttpClient httpClient) {
        this.appContext = context.getApplicationContext();
        this.httpClient = httpClient;
    }

    public void prewarmAsync(String visitorData) {
        if (visitorData == null || visitorData.isEmpty()) return;
        new Thread(() -> {
            try {
                ensureSessionReady(visitorData);
            } catch (Throwable ignored) {}
        }, "sv-guard-warm").start();
    }

    public TokenPair mintTokens(String videoId, String visitorData) {
        if (videoId == null || videoId.isEmpty() || visitorData == null || visitorData.isEmpty()) {
            return null;
        }
        try {
            if (!ensureSessionReady(visitorData)) {
                return null;
            }
            String mediaToken = mintSingle(videoId);
            if (mediaToken == null) {
                // Retry once with a fresh session if WebView became stale
                resetSession();
                if (!ensureSessionReady(visitorData)) return null;
                mediaToken = mintSingle(videoId);
            }
            if (mediaToken == null || cachedSessionToken.isEmpty()) {
                return null;
            }
            return new TokenPair(cachedSessionToken, mediaToken);
        } catch (Throwable ignored) {
            return null;
        }
    }

    public void shutdown() {
        resetSession();
    }

    private boolean ensureSessionReady(String visitorData) {
        synchronized (sessionLock) {
            long now = System.currentTimeMillis();
            if (initialized && !dead && now < expiresAtMs
                && visitorData.equals(cachedVisitorId) && !cachedSessionToken.isEmpty()) {
                return true;
            }
            resetSessionInternal();
            try {
                // 1. Fetch challenge payload from YouTube jnn/v1/Create
                String createRaw = postJnn(CHALLENGE_CREATE_URL, "[\"" + CHALLENGE_CLIENT_ID + "\"]");
                if (createRaw == null) return false;
                JSONObject challengeCfg = parseCreateResponse(createRaw, httpClient);
                if (challengeCfg == null) return false;

                // 2. Load offscreen WebView and run BotGuard challenge
                final AttemptState attempt = new AttemptState();
                currentAttempt = attempt;

                mainHandler.post(() -> {
                    try {
                        WebView wv = createOffscreenWebView(attempt);
                        webView = wv;
                        wakeOffscreenWebView(wv);
                        wv.loadDataWithBaseURL("https://www.youtube.com", RUNNER_HTML, "text/html", "UTF-8", null);
                    } catch (Throwable t) {
                        attempt.errorMsg = t.getMessage();
                        attempt.pageReady.countDown();
                    }
                });

                if (!attempt.pageReady.await(6, TimeUnit.SECONDS) || dead || attempt.dead || attempt.errorMsg != null) {
                    resetSessionInternal();
                    return false;
                }

                final String cfgJson = challengeCfg.toString();
                mainHandler.post(() -> {
                    if (webView == null || dead || attempt.dead) {
                        attempt.challengeLatch.countDown();
                        return;
                    }
                    wakeOffscreenWebView(webView);
                    String js = "(function(){try{svRunChallenge(" + cfgJson + ").then(function(r){" +
                        BRIDGE_NAME + ".onChallengeDone(String(r));}).catch(function(e){" +
                        BRIDGE_NAME + ".onInitFail(String(e));});}catch(e){" +
                        BRIDGE_NAME + ".onInitFail(String(e));}})();";
                    webView.evaluateJavascript(js, null);
                });

                if (!attempt.challengeLatch.await(8, TimeUnit.SECONDS) || attempt.challengeResponse == null || attempt.errorMsg != null) {
                    resetSessionInternal();
                    return false;
                }

                // 3. Exchange challenge result for integrity token via jnn/v1/GenerateIT
                String genBody = "[\"" + CHALLENGE_CLIENT_ID + "\",\"" + escapeJson(attempt.challengeResponse) + "\"]";
                String genRaw = postJnn(CHALLENGE_EXCHANGE_URL, genBody);
                if (genRaw == null) {
                    resetSessionInternal();
                    return false;
                }

                JSONArray genArr = new JSONArray(genRaw);
                String itB64 = genArr.getString(0);
                long ttlSec = genArr.optLong(1, 3600L);
                byte[] itBytes = decodeUrlBase64(itB64);

                final String u8Expr = toJsUint8Array(itBytes);
                mainHandler.post(() -> {
                    if (webView == null || dead || attempt.dead) {
                        attempt.minterLatch.countDown();
                        return;
                    }
                    wakeOffscreenWebView(webView);
                    String js = "(function(){try{svInitMinter(" + u8Expr + ").then(function(){" +
                        BRIDGE_NAME + ".onMinterReady();}).catch(function(e){" +
                        BRIDGE_NAME + ".onInitFail(String(e));});}catch(e){" +
                        BRIDGE_NAME + ".onInitFail(String(e));}})();";
                    webView.evaluateJavascript(js, null);
                });

                if (!attempt.minterLatch.await(6, TimeUnit.SECONDS) || attempt.errorMsg != null || dead || attempt.dead) {
                    resetSessionInternal();
                    return false;
                }

                initialized = true;
                long safeTtlMs = Math.max(60_000L, (ttlSec - 600L) * 1000L);
                expiresAtMs = System.currentTimeMillis() + safeTtlMs;

                String sessionPot = mintSingle(visitorData);
                if (sessionPot == null || sessionPot.isEmpty()) {
                    resetSessionInternal();
                    return false;
                }
                cachedVisitorId = visitorData;
                cachedSessionToken = sessionPot;
                return true;
            } catch (Throwable ignored) {
                resetSessionInternal();
                return false;
            }
        }
    }

    private String mintSingle(String identifier) {
        if (!initialized || dead || webView == null) return null;
        String key = identifier + "#" + seq.incrementAndGet();
        PendingMint pending = new PendingMint();
        pendingMints.put(key, pending);

        final String u8Expr = toJsUint8Array(identifier.getBytes(StandardCharsets.UTF_8));
        final String safeKey = escapeJson(key);
        mainHandler.post(() -> {
            if (webView == null || dead) {
                pending.error = "dead";
                pending.latch.countDown();
                return;
            }
            wakeOffscreenWebView(webView);
            String js = "(function(){try{svMint(" + u8Expr + ").then(function(res){" +
                BRIDGE_NAME + ".onMintDone(\"" + safeKey + "\", res);}).catch(function(e){" +
                BRIDGE_NAME + ".onMintFail(\"" + safeKey + "\", String(e));});}catch(e){" +
                BRIDGE_NAME + ".onMintFail(\"" + safeKey + "\", String(e));}})();";
            webView.evaluateJavascript(js, null);
        });

        try {
            if (!pending.latch.await(5, TimeUnit.SECONDS)) {
                pendingMints.remove(key);
                dead = true;
                return null;
            }
        } catch (InterruptedException e) {
            pendingMints.remove(key);
            Thread.currentThread().interrupt();
            return null;
        }
        pendingMints.remove(key);
        return pending.error == null ? pending.token : null;
    }

    private void resetSession() {
        synchronized (sessionLock) {
            resetSessionInternal();
        }
    }

    private void resetSessionInternal() {
        initialized = false;
        dead = false;
        expiresAtMs = 0L;
        cachedVisitorId = "";
        cachedSessionToken = "";
        AttemptState prevAttempt = currentAttempt;
        currentAttempt = null;
        if (prevAttempt != null) {
            prevAttempt.abort();
        }
        for (PendingMint pm : pendingMints.values()) {
            pm.error = "reset";
            pm.latch.countDown();
        }
        pendingMints.clear();

        final WebView old = webView;
        webView = null;
        if (old != null) {
            Runnable destroyTask = () -> {
                try {
                    old.stopLoading();
                    old.removeJavascriptInterface(BRIDGE_NAME);
                    old.setWebViewClient(new WebViewClient());
                    old.loadUrl("about:blank");
                    old.clearHistory();
                    old.destroy();
                } catch (Throwable ignored) {}
            };
            if (Looper.myLooper() == Looper.getMainLooper()) {
                destroyTask.run();
            } else {
                mainHandler.post(destroyTask);
            }
        }
    }

    private static void wakeOffscreenWebView(WebView wv) {
        if (wv == null) return;
        try {
            wv.onResume();
            wv.resumeTimers();
        } catch (Throwable ignored) {}
    }

    @SuppressLint("SetJavaScriptEnabled")
    private WebView createOffscreenWebView(final AttemptState attempt) {
        WebView wv = new WebView(appContext);
        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(false);
        }
        settings.setUserAgentString(WEB_UA);
        wv.addJavascriptInterface(new JsCallbackBridge(attempt), BRIDGE_NAME);
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                attempt.pageReady.countDown();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                dead = true;
                attempt.abort();
                return true;
            }
        });
        return wv;
    }

    private final class JsCallbackBridge {
        private final AttemptState attempt;

        JsCallbackBridge(AttemptState attempt) {
            this.attempt = attempt;
        }

        @JavascriptInterface
        public void onChallengeDone(String resp) {
            attempt.challengeResponse = resp;
            attempt.challengeLatch.countDown();
        }

        @JavascriptInterface
        public void onMinterReady() {
            attempt.minterLatch.countDown();
        }

        @JavascriptInterface
        public void onInitFail(String err) {
            attempt.errorMsg = err != null ? err : "init error";
            attempt.challengeLatch.countDown();
            attempt.minterLatch.countDown();
        }

        @JavascriptInterface
        public void onMintDone(String key, String csvBytes) {
            PendingMint pm = pendingMints.get(key);
            if (pm == null) return;
            try {
                String[] parts = csvBytes.split(",");
                byte[] bytes = new byte[parts.length];
                for (int i = 0; i < parts.length; i++) {
                    bytes[i] = (byte) (Integer.parseInt(parts[i].trim()) & 0xFF);
                }
                pm.token = Base64.encodeToString(bytes, Base64.URL_SAFE | Base64.NO_WRAP);
            } catch (Throwable t) {
                pm.error = t.getMessage();
            } finally {
                pm.latch.countDown();
            }
        }

        @JavascriptInterface
        public void onMintFail(String key, String err) {
            PendingMint pm = pendingMints.get(key);
            if (pm != null) {
                pm.error = err != null ? err : "mint failed";
                pm.latch.countDown();
            }
        }
    }

    private String postJnn(String url, String jsonBody) {
        Request req = new Request.Builder()
            .url(url)
            .post(RequestBody.create(jsonBody, PROTO_JSON))
            .header("User-Agent", WEB_UA)
            .header("Accept", "application/json")
            .header("x-goog-api-key", CHALLENGE_KEY)
            .header("x-user-agent", "grpc-web-javascript/0.1")
            .build();
        try (Response resp = httpClient.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return null;
            return resp.body().string();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static JSONObject parseCreateResponse(String raw, OkHttpClient client) {
        try {
            JSONArray outer = new JSONArray(raw);
            JSONArray data;
            if (outer.length() > 1 && outer.get(1) instanceof String) {
                byte[] rawBytes = decodeUrlBase64(outer.getString(1));
                for (int i = 0; i < rawBytes.length; i++) {
                    rawBytes[i] = (byte) (rawBytes[i] + 97);
                }
                data = new JSONArray(new String(rawBytes, StandardCharsets.UTF_8));
            } else {
                data = outer.getJSONArray(0);
            }

            String program = data.getString(4);
            String globalName = data.getString(5);
            String scriptText = null;
            if (!data.isNull(1)) {
                JSONArray scriptArr = data.optJSONArray(1);
                if (scriptArr != null) {
                    for (int i = 0; i < scriptArr.length(); i++) {
                        Object item = scriptArr.opt(i);
                        if (item instanceof String && !((String) item).isEmpty()) {
                            scriptText = (String) item;
                            break;
                        }
                    }
                }
            }
            if (scriptText == null && !data.isNull(2)) {
                JSONArray urlArr = data.optJSONArray(2);
                if (urlArr != null) {
                    for (int i = 0; i < urlArr.length(); i++) {
                        Object item = urlArr.opt(i);
                        if (item instanceof String && ((String) item).startsWith("https://")) {
                            Request scriptReq = new Request.Builder()
                                .url((String) item)
                                .header("User-Agent", WEB_UA)
                                .build();
                            try (Response sr = client.newCall(scriptReq).execute()) {
                                if (sr.isSuccessful() && sr.body() != null) {
                                    scriptText = sr.body().string();
                                    break;
                                }
                            }
                        }
                    }
                }
            }
            if (scriptText == null) return null;

            JSONObject out = new JSONObject();
            out.put("program", program);
            out.put("globalName", globalName);
            out.put("scriptText", scriptText);
            return out;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static byte[] decodeUrlBase64(String b64) {
        String normalized = b64.replace('-', '+').replace('_', '/').replace('.', '=');
        return Base64.decode(normalized, Base64.DEFAULT);
    }

    private static String toJsUint8Array(byte[] bytes) {
        StringBuilder sb = new StringBuilder("new Uint8Array([");
        for (int i = 0; i < bytes.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(bytes[i] & 0xFF);
        }
        sb.append("])");
        return sb.toString();
    }

    private static String escapeJson(String s) {
        return s.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
