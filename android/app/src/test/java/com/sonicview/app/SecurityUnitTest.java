package com.sonicview.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class SecurityUnitTest {
    @Test
    public void extractsSapisidVariantsCorrectly() {
        assertNull(YtAccountManager.extractSapisid(""));
        assertNull(YtAccountManager.extractSapisid("SID=abc; HSID=def"));
        assertEquals("token123", YtAccountManager.extractSapisid("SID=x; SAPISID=token123; HSID=y"));
        assertEquals("p3", YtAccountManager.extractSapisid("__Secure-3PAPISID=p3"));
        assertEquals("p1", YtAccountManager.extractSapisid("__Secure-1PAPISID=p1"));
    }

    @Test
    public void validatesSapisidAndGeneratesSapisidHash() {
        assertFalse(YtAccountManager.hasValidSapisid(null));
        assertFalse(YtAccountManager.hasValidSapisid("PREF=f1=50000000"));
        assertTrue(YtAccountManager.hasValidSapisid("SAPISID=abc123"));

        String hash = YtAccountManager.computeSapisidHash("SAPISID=abc123", "https://music.youtube.com");
        assertNotNull(hash);
        assertTrue(hash.startsWith("SAPISIDHASH "));
        assertTrue(hash.matches("^SAPISIDHASH \\d+_[0-9a-f]{40}$"));
    }
}
