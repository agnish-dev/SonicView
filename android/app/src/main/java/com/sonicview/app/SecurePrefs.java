package com.sonicview.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Shared hardware-backed AndroidKeyStore AES-256-GCM encrypted preferences helper.
 * Reuses the existing keystore alias ("sonicview_auth_aes_key") and prefs name
 * ("sonicview_secure_auth") so previously migrated user tokens remain intact.
 */
public final class SecurePrefs {
    private static final String KEYSTORE_PROVIDER = "AndroidKeyStore";
    private static final String KEY_ALIAS = "sonicview_auth_aes_key";
    private static final String PREFS_NAME = "sonicview_secure_auth";
    private static final String TRANSFORMATION = "AES/GCM/NoPadding";
    private static final int GCM_TAG_BITS = 128;

    private SecurePrefs() {}

    public static boolean putString(Context context, String key, String value) {
        if (context == null || key == null || key.isEmpty() || value == null) return false;
        try {
            SecretKey secretKey = getOrCreateKey();
            if (secretKey == null) return false;
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.ENCRYPT_MODE, secretKey);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            String payload = Base64.encodeToString(iv, Base64.NO_WRAP)
                + ":" + Base64.encodeToString(ct, Base64.NO_WRAP);
            SharedPreferences sp = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            sp.edit().putString(key, payload).apply();
            return true;
        } catch (Throwable t) {
            return false;
        }
    }

    public static String getString(Context context, String key) {
        if (context == null || key == null || key.isEmpty()) return "";
        try {
            SharedPreferences sp = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String payload = sp.getString(key, "");
            if (payload == null || payload.isEmpty()) return "";
            int sep = payload.indexOf(':');
            if (sep <= 0 || sep >= payload.length() - 1) {
                sp.edit().remove(key).apply();
                return "";
            }
            byte[] iv = Base64.decode(payload.substring(0, sep), Base64.NO_WRAP);
            byte[] ct = Base64.decode(payload.substring(sep + 1), Base64.NO_WRAP);
            SecretKey secretKey = getOrCreateKey();
            if (secretKey == null) return "";
            Cipher cipher = Cipher.getInstance(TRANSFORMATION);
            cipher.init(Cipher.DECRYPT_MODE, secretKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] pt = cipher.doFinal(ct);
            return new String(pt, StandardCharsets.UTF_8);
        } catch (Throwable t) {
            remove(context, key);
            return "";
        }
    }

    public static void remove(Context context, String key) {
        if (context == null || key == null || key.isEmpty()) return;
        try {
            context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().remove(key).apply();
        } catch (Throwable ignored) {}
    }

    private static synchronized SecretKey getOrCreateKey() {
        try {
            KeyStore ks = KeyStore.getInstance(KEYSTORE_PROVIDER);
            ks.load(null);
            if (ks.containsAlias(KEY_ALIAS)) {
                KeyStore.Entry entry = ks.getEntry(KEY_ALIAS, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                }
            }
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER);
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEY_ALIAS,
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
}
