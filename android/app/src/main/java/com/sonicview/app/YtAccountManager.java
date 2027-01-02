package com.sonicview.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.webkit.CookieManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import okhttp3.ConnectionPool;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

/**
 * Manages on-device YouTube Music session cookies and SAPISIDHASH signing
 * so user profile, library playlists, and private/liked playlists sync
 * directly via InnerTube without shared Google Cloud API quotas.
 */
public final class YtAccountManager {
    private static final String PREFS_NAME = "sonicview_yt_account";
    private static final String KEY_COOKIE = "yt_cookie";
    private static final String KEY_PROFILE_JSON = "yt_profile_json";
    private static final String SECURE_KEY_COOKIE = "sonicview_yt_cookie";
    private static final String SECURE_KEY_PROFILE_JSON = "sonicview_yt_profile_json";

    private static final String MUSIC_ORIGIN = "https://music.youtube.com";
    private static final String INNERTUBE_BASE = "https://music.youtube.com/youtubei/v1";
    private static final String WEB_REMIX_VERSION = "1.20250212.01.00";
    private static final String WEB_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final MediaType JSON_MEDIA = MediaType.parse("application/json; charset=utf-8");

    private static volatile YtAccountManager instance;
    private final Context appContext;
    private final OkHttpClient httpClient;

    private YtAccountManager(Context context) {
        this.appContext = context.getApplicationContext();
        this.httpClient = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(4, 60, TimeUnit.SECONDS))
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(12, TimeUnit.SECONDS)
            .callTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .build();
    }

    public static YtAccountManager getInstance(Context context) {
        if (instance == null) {
            synchronized (YtAccountManager.class) {
                if (instance == null) {
                    instance = new YtAccountManager(context);
                }
            }
        }
        return instance;
    }

    public static boolean hasValidSapisid(String cookieHeader) {
        return extractSapisid(cookieHeader) != null;
    }

    public static String extractSapisid(String cookieHeader) {
        if (cookieHeader == null || cookieHeader.trim().isEmpty()) return null;
        Map<String, String> jar = new HashMap<>();
        String[] parts = cookieHeader.split(";");
        for (String part : parts) {
            int eq = part.indexOf('=');
            if (eq > 0) {
                String k = part.substring(0, eq).trim();
                String v = part.substring(eq + 1).trim();
                if (!v.isEmpty()) {
                    jar.put(k, v);
                }
            }
        }
        if (jar.containsKey("SAPISID")) return jar.get("SAPISID");
        if (jar.containsKey("__Secure-3PAPISID")) return jar.get("__Secure-3PAPISID");
        if (jar.containsKey("__Secure-1PAPISID")) return jar.get("__Secure-1PAPISID");
        return null;
    }

    public static String computeSapisidHash(String cookieHeader, String origin) {
        String sapisid = extractSapisid(cookieHeader);
        if (sapisid == null || sapisid.isEmpty()) return null;
        try {
            long ts = System.currentTimeMillis() / 1000L;
            String input = ts + " " + sapisid + " " + origin;
            MessageDigest md = MessageDigest.getInstance("SHA-1");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                hex.append(String.format("%02x", b & 0xFF));
            }
            return "SAPISIDHASH " + ts + "_" + hex;
        } catch (Throwable ignored) {
            return null;
        }
    }

    public String getStoredCookie() {
        String encrypted = SecurePrefs.getString(appContext, SECURE_KEY_COOKIE);
        if (hasValidSapisid(encrypted)) return encrypted;
        // Seamless one-time migration from legacy plaintext SharedPreferences
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String legacy = prefs.getString(KEY_COOKIE, "");
        if (hasValidSapisid(legacy)) {
            if (SecurePrefs.putString(appContext, SECURE_KEY_COOKIE, legacy)) {
                prefs.edit().remove(KEY_COOKIE).apply();
            }
            return legacy;
        }
        return null;
    }

    public String getStoredProfileJson() {
        if (getStoredCookie() == null) return "";
        String encrypted = SecurePrefs.getString(appContext, SECURE_KEY_PROFILE_JSON);
        if (encrypted != null && !encrypted.isEmpty()) return encrypted;
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String legacy = prefs.getString(KEY_PROFILE_JSON, "");
        if (legacy != null && !legacy.isEmpty()) {
            if (SecurePrefs.putString(appContext, SECURE_KEY_PROFILE_JSON, legacy)) {
                prefs.edit().remove(KEY_PROFILE_JSON).apply();
            }
            return legacy;
        }
        return "";
    }

    public boolean isSignedIn() {
        return getStoredCookie() != null;
    }

    public void signOut() {
        SecurePrefs.remove(appContext, SECURE_KEY_COOKIE);
        SecurePrefs.remove(appContext, SECURE_KEY_PROFILE_JSON);
        SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().remove(KEY_COOKIE).remove(KEY_PROFILE_JSON).apply();
        try {
            CookieManager cm = CookieManager.getInstance();
            cm.removeAllCookies(null);
            cm.flush();
        } catch (Throwable ignored) {}
    }

    public JSONObject completeLoginWithCookies(String cookieHeader) {
        if (!hasValidSapisid(cookieHeader)) return null;
        try {
            JSONObject body = buildContextBody();
            String resp = postInnerTube("/account/account_menu", body.toString(), cookieHeader);
            String name = "YouTube Music User";
            String email = "";
            String avatar = "";
            String id = "ytm_" + Math.abs(cookieHeader.hashCode());

            if (resp != null && !resp.isEmpty()) {
                JSONObject root = new JSONObject(resp);
                JSONObject header = findFirstObjectByKey(root, "activeAccountHeaderRenderer");
                if (header != null) {
                    String parsedName = readRunsText(header.optJSONObject("accountName"));
                    if (!parsedName.isEmpty()) name = parsedName;

                    String handle = readRunsText(header.optJSONObject("channelHandle"));
                    String mail = readRunsText(header.optJSONObject("email"));
                    email = !mail.isEmpty() ? mail : handle;

                    JSONObject photo = header.optJSONObject("accountPhoto");
                    if (photo != null) {
                        avatar = pickBestThumb(photo.optJSONArray("thumbnails"));
                    }
                    if (!email.isEmpty()) {
                        id = "ytm_" + Math.abs(email.toLowerCase().hashCode());
                    }
                }
            }

            JSONObject profile = new JSONObject();
            profile.put("id", id);
            profile.put("name", name);
            profile.put("email", !email.isEmpty() ? email : "YouTube Music Account");
            if (!avatar.isEmpty()) profile.put("avatar", avatar);
            profile.put("authProvider", "ytmusic_native");
            profile.put("hasYouTubeScope", true);
            profile.put("signedInAt", System.currentTimeMillis());
            profile.put("verified", true);

            boolean savedCookie = SecurePrefs.putString(appContext, SECURE_KEY_COOKIE, cookieHeader);
            boolean savedProfile = SecurePrefs.putString(appContext, SECURE_KEY_PROFILE_JSON, profile.toString());
            SharedPreferences prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (savedCookie && savedProfile) {
                // Remove any legacy plaintext copies immediately
                prefs.edit().remove(KEY_COOKIE).remove(KEY_PROFILE_JSON).apply();
            } else {
                // Fail closed: never persist raw session cookies in plaintext
                SecurePrefs.remove(appContext, SECURE_KEY_COOKIE);
                SecurePrefs.remove(appContext, SECURE_KEY_PROFILE_JSON);
                return null;
            }
            return profile;
        } catch (Throwable ignored) {
            return null;
        }
    }

    public JSONArray fetchUserPlaylists() throws Exception {
        String cookie = getStoredCookie();
        if (cookie == null) {
            throw new IllegalStateException("NO_NATIVE_YT_SESSION");
        }
        JSONObject body = buildContextBody();
        body.put("browseId", "FEmusic_liked_playlists");

        String resp = postInnerTube("/browse", body.toString(), cookie);
        if (resp == null || resp.isEmpty()) {
            throw new IllegalStateException("Session expired or failed to load playlists. Please reconnect.");
        }

        JSONObject root = new JSONObject(resp);
        List<JSONObject> cards = new ArrayList<>();
        collectObjectsByKey(root, "musicTwoRowItemRenderer", cards);

        JSONArray out = new JSONArray();
        Set<String> seenIds = new HashSet<>();
        for (JSONObject card : cards) {
            JSONObject nav = card.optJSONObject("navigationEndpoint");
            JSONObject browse = nav != null ? nav.optJSONObject("browseEndpoint") : null;
            String browseId = browse != null ? browse.optString("browseId", "") : "";
            if (browseId.isEmpty() || !browseId.startsWith("VL")) continue;

            String playlistId = browseId.substring(2);
            if (playlistId.isEmpty() || "SE".equals(playlistId) || seenIds.contains(playlistId)) {
                continue;
            }
            seenIds.add(playlistId);

            String title = readRunsText(card.optJSONObject("title"));
            if (title.isEmpty()) title = "YouTube Playlist";
            String subtitle = readRunsText(card.optJSONObject("subtitle"));

            JSONObject thumbObj = card.optJSONObject("thumbnailRenderer");
            JSONObject mThumb = thumbObj != null ? thumbObj.optJSONObject("musicThumbnailRenderer") : null;
            JSONObject tRoot = mThumb != null ? mThumb.optJSONObject("thumbnail") : null;
            String art = tRoot != null ? pickBestThumb(tRoot.optJSONArray("thumbnails")) : "";

            JSONObject pl = new JSONObject();
            pl.put("id", playlistId);
            pl.put("title", title);
            pl.put("description", subtitle);
            pl.put("art", art);
            pl.put("itemCount", parseCountFromText(subtitle));
            pl.put("author", "My YouTube Music");
            out.put(pl);
        }
        return out;
    }

    public JSONArray fetchPlaylistTracks(String rawPlaylistId) throws Exception {
        String cookie = getStoredCookie();
        if (cookie == null) {
            throw new IllegalStateException("NO_NATIVE_YT_SESSION");
        }
        String browseId = (rawPlaylistId.startsWith("VL") || rawPlaylistId.startsWith("FE"))
            ? rawPlaylistId
            : ("VL" + rawPlaylistId);
        JSONArray tracks = new JSONArray();
        Set<String> seenVideoIds = new HashSet<>();

        String continuation = null;
        for (int page = 0; page < 5; page++) {
            JSONObject body = buildContextBody();
            if (continuation == null) {
                body.put("browseId", browseId);
            } else {
                body.put("continuation", continuation);
            }
            String resp = postInnerTube("/browse", body.toString(), cookie);
            if (resp == null || resp.isEmpty()) break;

            JSONObject root = new JSONObject(resp);
            List<JSONObject> items = new ArrayList<>();
            collectObjectsByKey(root, "musicResponsiveListItemRenderer", items);
            for (JSONObject item : items) {
                JSONObject track = parseMusicListItem(item);
                if (track != null) {
                    String vid = track.optString("id", "");
                    if (!vid.isEmpty() && !seenVideoIds.contains(vid)) {
                        seenVideoIds.add(vid);
                        tracks.put(track);
                    }
                }
            }

            if (items.isEmpty()) {
                List<JSONObject> fallbackItems = new ArrayList<>();
                collectObjectsByKey(root, "playlistVideoRenderer", fallbackItems);
                for (JSONObject item : fallbackItems) {
                    String vid = item.optString("videoId", "");
                    if (vid.isEmpty() || seenVideoIds.contains(vid)) continue;
                    String title = readRunsText(item.optJSONObject("title"));
                    String artist = readRunsText(item.optJSONObject("shortBylineText"));
                    if (artist.isEmpty()) artist = "YouTube Artist";
                    JSONObject thumbObj = item.optJSONObject("thumbnail");
                    String art = thumbObj != null ? pickBestThumb(thumbObj.optJSONArray("thumbnails")) : "";
                    if (art.isEmpty()) art = "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg";
                    String dur = readRunsText(item.optJSONObject("lengthText"));
                    if (dur.isEmpty()) dur = "3:30";

                    seenVideoIds.add(vid);
                    JSONObject t = new JSONObject();
                    t.put("id", vid);
                    t.put("title", title.isEmpty() ? "Unknown Title" : title);
                    t.put("artist", artist);
                    t.put("art", art);
                    t.put("duration", dur);
                    t.put("genre", "Curated");
                    tracks.put(t);
                }
            }

            continuation = findNextContinuation(root);
            if (continuation == null || continuation.isEmpty()) break;
        }
        return tracks;
    }

    private JSONObject parseMusicListItem(JSONObject item) {
        try {
            String videoId = "";
            JSONObject pData = item.optJSONObject("playlistItemData");
            if (pData != null) videoId = pData.optString("videoId", "");
            if (videoId.isEmpty()) {
                JSONObject overlay = item.optJSONObject("overlay");
                JSONObject content = overlay != null ? overlay.optJSONObject("musicItemThumbnailOverlayRenderer") : null;
                JSONObject cInner = content != null ? content.optJSONObject("content") : null;
                JSONObject playBtn = cInner != null ? cInner.optJSONObject("musicPlayButtonRenderer") : null;
                JSONObject nav = playBtn != null ? playBtn.optJSONObject("playNavigationEndpoint") : null;
                JSONObject watch = nav != null ? nav.optJSONObject("watchEndpoint") : null;
                if (watch != null) videoId = watch.optString("videoId", "");
            }
            if (videoId.isEmpty()) return null;

            JSONArray flexCols = item.optJSONArray("flexColumns");
            String title = "";
            String artist = "";
            if (flexCols != null && flexCols.length() > 0) {
                JSONObject col0 = flexCols.optJSONObject(0);
                JSONObject r0 = col0 != null ? col0.optJSONObject("musicResponsiveListItemFlexColumnRenderer") : null;
                title = readRunsText(r0 != null ? r0.optJSONObject("text") : null);
            }
            if (flexCols != null && flexCols.length() > 1) {
                JSONObject col1 = flexCols.optJSONObject(1);
                JSONObject r1 = col1 != null ? col1.optJSONObject("musicResponsiveListItemFlexColumnRenderer") : null;
                JSONObject txt1 = r1 != null ? r1.optJSONObject("text") : null;
                JSONArray runs = txt1 != null ? txt1.optJSONArray("runs") : null;
                if (runs != null) {
                    List<String> artists = new ArrayList<>();
                    for (int i = 0; i < runs.length(); i++) {
                        JSONObject run = runs.optJSONObject(i);
                        if (run == null) continue;
                        String t = run.optString("text", "").trim();
                        if (t.isEmpty() || " • ".equals(run.optString("text", "")) || "•".equals(t) || ",".equals(t) || "&".equals(t)) {
                            continue;
                        }
                        JSONObject nav = run.optJSONObject("navigationEndpoint");
                        JSONObject browse = nav != null ? nav.optJSONObject("browseEndpoint") : null;
                        String pageType = "";
                        if (browse != null) {
                            JSONObject cfg = browse.optJSONObject("browseEndpointContextSupportedConfigs");
                            JSONObject mc = cfg != null ? cfg.optJSONObject("browseEndpointContextMusicConfig") : null;
                            if (mc != null) pageType = mc.optString("pageType", "");
                        }
                        if (pageType.contains("ARTIST") || artists.isEmpty()) {
                            artists.add(t);
                        }
                        if (t.matches("\\d+:\\d{2}") || pageType.contains("ALBUM")) {
                            if (artists.size() > 1) artists.remove(artists.size() - 1);
                            break;
                        }
                    }
                    if (!artists.isEmpty()) {
                        artist = String.join(", ", artists);
                    }
                }
            }
            if (artist.isEmpty()) artist = "YouTube Artist";

            String duration = "3:30";
            JSONArray fixedCols = item.optJSONArray("fixedColumns");
            if (fixedCols != null && fixedCols.length() > 0) {
                JSONObject fc0 = fixedCols.optJSONObject(0);
                JSONObject fcr = fc0 != null ? fc0.optJSONObject("musicResponsiveListItemFixedColumnRenderer") : null;
                String d = readRunsText(fcr != null ? fcr.optJSONObject("text") : null);
                if (d.matches("\\d+:\\d{2}(:\\d{2})?")) duration = d;
            }

            String art = "";
            JSONObject thumb = item.optJSONObject("thumbnail");
            JSONObject mThumb = thumb != null ? thumb.optJSONObject("musicThumbnailRenderer") : null;
            JSONObject tRoot = mThumb != null ? mThumb.optJSONObject("thumbnail") : null;
            if (tRoot != null) art = pickBestThumb(tRoot.optJSONArray("thumbnails"));
            if (art.isEmpty()) art = "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg";

            JSONObject out = new JSONObject();
            out.put("id", videoId);
            out.put("title", title.isEmpty() ? "Unknown Title" : title);
            out.put("artist", artist);
            out.put("art", art);
            out.put("duration", duration);
            out.put("genre", "Curated");
            return out;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private String postInnerTube(String path, String bodyJson, String cookieHeader) {
        String auth = computeSapisidHash(cookieHeader, MUSIC_ORIGIN);
        if (auth == null) return null;
        Request req = new Request.Builder()
            .url(INNERTUBE_BASE + path + "?prettyPrint=false")
            .post(RequestBody.create(bodyJson, JSON_MEDIA))
            .header("Content-Type", "application/json")
            .header("User-Agent", WEB_UA)
            .header("Cookie", cookieHeader)
            .header("Authorization", auth)
            .header("Origin", MUSIC_ORIGIN)
            .header("Referer", MUSIC_ORIGIN + "/")
            .header("X-Origin", MUSIC_ORIGIN)
            .build();
        try (Response resp = httpClient.newCall(req).execute()) {
            if (!resp.isSuccessful() || resp.body() == null) return null;
            return resp.body().string();
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static JSONObject buildContextBody() throws Exception {
        JSONObject client = new JSONObject()
            .put("clientName", "WEB_REMIX")
            .put("clientVersion", WEB_REMIX_VERSION)
            .put("hl", "en")
            .put("gl", "IN");
        return new JSONObject().put("context", new JSONObject().put("client", client));
    }

    private static String readRunsText(JSONObject obj) {
        if (obj == null) return "";
        String simple = obj.optString("simpleText", "");
        if (!simple.isEmpty()) return simple.trim();
        JSONArray runs = obj.optJSONArray("runs");
        if (runs == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < runs.length(); i++) {
            JSONObject r = runs.optJSONObject(i);
            if (r != null) sb.append(r.optString("text", ""));
        }
        return sb.toString().trim();
    }

    private static String pickBestThumb(JSONArray thumbs) {
        if (thumbs == null || thumbs.length() == 0) return "";
        JSONObject last = thumbs.optJSONObject(thumbs.length() - 1);
        String url = last != null ? last.optString("url", "") : "";
        if (url.contains("googleusercontent.com") && url.contains("=")) {
            url = url.substring(0, url.indexOf('=')) + "=w544-h544-l90-rj";
        }
        return url;
    }

    private static int parseCountFromText(String text) {
        if (text == null || text.isEmpty()) return 0;
        String digits = text.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return 0;
        try {
            return Integer.parseInt(digits);
        } catch (Throwable ignored) {
            return 0;
        }
    }

    private static JSONObject findFirstObjectByKey(Object node, String targetKey) {
        if (node instanceof JSONObject) {
            JSONObject obj = (JSONObject) node;
            if (obj.has(targetKey)) {
                JSONObject found = obj.optJSONObject(targetKey);
                if (found != null) return found;
            }
            JSONArray names = obj.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    JSONObject found = findFirstObjectByKey(obj.opt(names.optString(i)), targetKey);
                    if (found != null) return found;
                }
            }
        } else if (node instanceof JSONArray) {
            JSONArray arr = (JSONArray) node;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject found = findFirstObjectByKey(arr.opt(i), targetKey);
                if (found != null) return found;
            }
        }
        return null;
    }

    private static void collectObjectsByKey(Object node, String targetKey, List<JSONObject> out) {
        if (node instanceof JSONObject) {
            JSONObject obj = (JSONObject) node;
            if (obj.has(targetKey)) {
                JSONObject match = obj.optJSONObject(targetKey);
                if (match != null) out.add(match);
            }
            JSONArray names = obj.names();
            if (names != null) {
                for (int i = 0; i < names.length(); i++) {
                    collectObjectsByKey(obj.opt(names.optString(i)), targetKey, out);
                }
            }
        } else if (node instanceof JSONArray) {
            JSONArray arr = (JSONArray) node;
            for (int i = 0; i < arr.length(); i++) {
                collectObjectsByKey(arr.opt(i), targetKey, out);
            }
        }
    }

    private static String findNextContinuation(JSONObject root) {
        JSONObject nextCont = findFirstObjectByKey(root, "nextContinuationData");
        if (nextCont != null) {
            String token = nextCont.optString("continuation", "");
            if (!token.isEmpty()) return token;
        }
        JSONObject contCmd = findFirstObjectByKey(root, "continuationCommand");
        if (contCmd != null) {
            String token = contCmd.optString("token", "");
            if (!token.isEmpty()) return token;
        }
        return null;
    }
}
