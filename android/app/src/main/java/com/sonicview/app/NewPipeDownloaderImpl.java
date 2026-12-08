package com.sonicview.app;

import androidx.annotation.NonNull;

import org.schabi.newpipe.extractor.downloader.Downloader;
import org.schabi.newpipe.extractor.downloader.Request;
import org.schabi.newpipe.extractor.downloader.Response;
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException;

import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.ConnectionPool;
import okhttp3.Headers;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.RequestBody;
import okhttp3.ResponseBody;

/**
 * OkHttp-backed Downloader for NewPipeExtractor on-device YouTube stream resolution.
 */
public final class NewPipeDownloaderImpl extends Downloader {
    private static final String USER_AGENT =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0";
    private static final String EMPTY_NEXT_ENVELOPE =
        "{\"responseContext\":{},\"contents\":{},\"currentVideoEndpoint\":{},\"trackingParams\":\"\"}";

    private static volatile NewPipeDownloaderImpl instance;
    private final OkHttpClient client;

    private NewPipeDownloaderImpl() {
        this.client = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(4, 30, TimeUnit.SECONDS))
            .pingInterval(5, TimeUnit.SECONDS)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .writeTimeout(12, TimeUnit.SECONDS)
            .callTimeout(12, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build();
    }

    public static NewPipeDownloaderImpl getInstance() {
        if (instance == null) {
            synchronized (NewPipeDownloaderImpl.class) {
                if (instance == null) {
                    instance = new NewPipeDownloaderImpl();
                }
            }
        }
        return instance;
    }

    public OkHttpClient getHttpClient() {
        return client;
    }

    @Override
    public Response execute(@NonNull Request request) throws IOException, ReCaptchaException {
        String httpMethod = request.httpMethod();
        String url = request.url();

        // Skip unused /youtubei/v1/next calls triggered internally by stream page extraction
        if (url != null && url.contains("/youtubei/v1/next")) {
            return new Response(200, "OK", Collections.emptyMap(), EMPTY_NEXT_ENVELOPE, url);
        }
        Map<String, List<String>> headers = request.headers();
        byte[] dataToSend = request.dataToSend();

        RequestBody body = null;
        if (dataToSend != null) {
            String contentType = "application/json; charset=utf-8";
            if (headers.containsKey("Content-Type") && !headers.get("Content-Type").isEmpty()) {
                contentType = headers.get("Content-Type").get(0);
            }
            body = RequestBody.create(dataToSend, MediaType.parse(contentType));
        } else if ("POST".equalsIgnoreCase(httpMethod) || "PUT".equalsIgnoreCase(httpMethod)) {
            body = RequestBody.create(new byte[0], null);
        }

        okhttp3.Request.Builder builder = new okhttp3.Request.Builder()
            .url(url)
            .method(httpMethod, body)
            .addHeader("User-Agent", USER_AGENT);

        for (Map.Entry<String, List<String>> entry : headers.entrySet()) {
            String key = entry.getKey();
            if ("User-Agent".equalsIgnoreCase(key)) {
                builder.removeHeader("User-Agent");
            }
            for (String val : entry.getValue()) {
                builder.addHeader(key, val);
            }
        }

        try (okhttp3.Response okResp = client.newCall(builder.build()).execute()) {
            int code = okResp.code();
            if (code == 429) {
                throw new ReCaptchaException("reCaptcha Challenge requested", url);
            }
            String message = okResp.message();
            String latestUrl = okResp.request().url().toString();
            ResponseBody respBodyObj = okResp.body();
            String respBody = respBodyObj != null ? respBodyObj.string() : "";

            Map<String, List<String>> respHeaders = new HashMap<>();
            Headers okHeaders = okResp.headers();
            for (String name : okHeaders.names()) {
                respHeaders.put(name, okHeaders.values(name));
            }

            return new Response(code, message, respHeaders, respBody, latestUrl);
        }
    }
}
