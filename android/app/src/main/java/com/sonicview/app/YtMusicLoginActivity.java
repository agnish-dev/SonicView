package com.sonicview.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

import java.util.concurrent.atomic.AtomicBoolean;

/**
 * In-app WebView login flow for YouTube Music session authentication.
 * Captures the user's own session cookies locally without Google Cloud OAuth quotas.
 */
public class YtMusicLoginActivity extends AppCompatActivity {
    public static final String EXTRA_ACCOUNT_JSON = "account_json";

    private static final String LOGIN_URL =
        "https://accounts.google.com/ServiceLogin?service=youtube&uilel=3&passive=true&continue=https%3A%2F%2Fmusic.youtube.com%2F&hl=en";
    private static final String YTM_URL = "https://music.youtube.com";

    private final AtomicBoolean completed = new AtomicBoolean(false);
    private WebView webView;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0D0B14"));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        int padH = dp(16);
        int padV = dp(12);
        header.setPadding(padH, padV, padH, padV);
        header.setBackgroundColor(Color.parseColor("#161322"));

        TextView title = new TextView(this);
        title.setText("Connect YouTube Music");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f
        );
        header.addView(title, titleParams);

        Button cancelBtn = new Button(this);
        cancelBtn.setText("Cancel");
        cancelBtn.setAllCaps(false);
        cancelBtn.setTextColor(Color.WHITE);
        cancelBtn.setBackgroundColor(Color.TRANSPARENT);
        cancelBtn.setOnClickListener(v -> {
            setResult(RESULT_CANCELED);
            finish();
        });
        header.addView(cancelBtn);

        root.addView(header, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);

        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(webView, true);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                checkAndCompleteLogin(url);
            }
        });

        root.addView(webView, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f
        ));

        setContentView(root);
        webView.loadUrl(LOGIN_URL);
    }

    private void checkAndCompleteLogin(String url) {
        if (completed.get() || url == null) return;
        if (!url.startsWith(YTM_URL) && !url.startsWith("https://www.youtube.com")) {
            return;
        }
        CookieManager cm = CookieManager.getInstance();
        String cookies = cm.getCookie(YTM_URL);
        if (!YtAccountManager.hasValidSapisid(cookies)) {
            return;
        }
        if (!completed.compareAndSet(false, true)) return;

        try {
            cm.flush();
        } catch (Throwable ignored) {}

        new Thread(() -> {
            JSONObject profile = YtAccountManager.getInstance(getApplicationContext())
                .completeLoginWithCookies(cookies);
            runOnUiThread(() -> {
                if (profile != null) {
                    Intent data = new Intent();
                    data.putExtra(EXTRA_ACCOUNT_JSON, profile.toString());
                    setResult(RESULT_OK, data);
                } else {
                    setResult(RESULT_CANCELED);
                }
                finish();
            });
        }, "sv-yt-auth-finish").start();
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()
        ));
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            try {
                webView.loadUrl("about:blank");
                webView.destroy();
            } catch (Throwable ignored) {}
            webView = null;
        }
        super.onDestroy();
    }
}
