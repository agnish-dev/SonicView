import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  extractSemver,
  compareSemver,
  startNativeApkUpdate,
} from '../src/utils/updater.js';
import {
  parseDurationToSec,
  isPodcastBrowseId,
  isPodcastOrNonMusic,
  filterMusicOnly,
} from '../src/utils/nonMusicFilter.js';
import {
  parseJwtPayload,
  getStoredDriveToken,
  verifyAndConsumeOAuthState,
  signOutGoogle,
} from '../src/utils/auth.js';
import {
  applyApiSecurityHeaders,
  guardGetMethod,
  sanitizeQueryParam,
} from '../api/_http.js';

function createMockRes() {
  const headers = new Map();
  let statusCode = 200;
  let body = undefined;
  let ended = false;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    get ended() { return ended; },
    setHeader(k, v) { headers.set(String(k).toLowerCase(), v); },
    status(code) { statusCode = code; return this; },
    json(payload) { body = payload; ended = true; return this; },
    end() { ended = true; return this; },
  };
}

describe('updater.js security & semver', () => {
  beforeEach(() => {
    globalThis.window = {
      dispatchEvent(evt) { this._lastEvent = evt; },
      AndroidAudio: {
        _called: null,
        downloadAndInstallUpdateWithHash(url, hash) { this._called = { type: 'hash', url, hash }; },
        downloadAndInstallUpdate(url) { this._called = { type: 'legacy', url }; },
      },
    };
    globalThis.CustomEvent = class CustomEvent {
      constructor(type, opts) { this.type = type; this.detail = opts?.detail; }
    };
  });

  it('extracts and compares semver correctly', () => {
    assert.equal(extractSemver('v1.2.10'), '1.2.10');
    assert.equal(compareSemver('1.2.10', '1.2.2'), 1);
    assert.equal(compareSemver('1.2.1', '1.2.1'), 0);
    assert.equal(compareSemver('1.1.9', '1.2.0'), -1);
  });

  it('blocks native APK updates without valid 64-char SHA-256 hash', () => {
    const ok = startNativeApkUpdate('https://github.com/agnish-dev/SonicView/releases/download/v1.2.2/SonicView.apk', '');
    assert.equal(ok, true);
    assert.equal(globalThis.window.AndroidAudio._called, null);
    assert.equal(globalThis.window._lastEvent?.detail?.state, 'error');
  });

  it('rejects short/malformed SHA-256 hashes without falling back to legacy method', () => {
    startNativeApkUpdate('https://github.com/agnish-dev/SonicView/releases/download/v1.2.2/SonicView.apk', 'deadbeef');
    assert.equal(globalThis.window.AndroidAudio._called, null);
  });

  it('invokes hash-verified installer when given a valid SHA-256 digest', () => {
    const digest = 'sha256:' + 'a'.repeat(64);
    startNativeApkUpdate('https://github.com/agnish-dev/SonicView/releases/download/v1.2.2/SonicView.apk', digest);
    assert.deepEqual(globalThis.window.AndroidAudio._called, {
      type: 'hash',
      url: 'https://github.com/agnish-dev/SonicView/releases/download/v1.2.2/SonicView.apk',
      hash: 'a'.repeat(64),
    });
  });
});

describe('nonMusicFilter.js', () => {
  it('parses MM:SS and HH:MM:SS durations', () => {
    assert.equal(parseDurationToSec('3:42'), 222);
    assert.equal(parseDurationToSec('1:02:03'), 3723);
    assert.equal(parseDurationToSec('bad'), 0);
  });

  it('detects podcast browse IDs', () => {
    assert.equal(isPodcastBrowseId('MPSP123'), true);
    assert.equal(isPodcastBrowseId('FEmusic_podcasts'), true);
    assert.equal(isPodcastBrowseId('VLPL12345'), false);
  });

  it('keeps real songs with ids and filters podcasts/episodes/long shows/missing ids', () => {
    const tracks = [
      { id: 'v1', title: 'The Next Episode', artist: 'Dr. Dre', duration: '2:41' },
      { id: 'v2', title: 'Tech Talk Podcast EP 12', artist: 'Host Name', duration: '45:00' },
      { id: 'v3', title: 'Deep Sleep Story', artist: 'Joe Rogan', duration: '12:00' },
      { id: 'v4', title: 'Midnight Horizon', artist: 'Aether Pulse', duration: '4:08' },
      { title: 'No ID Track', artist: 'Artist', duration: '3:00' },
    ];
    const filtered = filterMusicOnly(tracks);
    assert.equal(filtered.length, 2);
    assert.deepEqual(filtered.map((t) => t.title), ['The Next Episode', 'Midnight Horizon']);
    assert.equal(isPodcastOrNonMusic({ title: 'Episode 04', artist: 'Someone', duration: '5:00' }), true);
  });
});

describe('auth.js security helpers', () => {
  it('safely decodes valid JWT payloads and rejects malformed strings', () => {
    const payload = Buffer.from(JSON.stringify({ sub: '123', email: 'u@example.com' })).toString('base64url');
    assert.deepEqual(parseJwtPayload(`hdr.${payload}.sig`), { sub: '123', email: 'u@example.com' });
    assert.equal(parseJwtPayload('not-a-jwt'), null);
    assert.equal(parseJwtPayload(''), null);
  });

  it('never reads plaintext Drive OAuth tokens from web localStorage and wipes legacy copies', () => {
    const store = new Map([['sonicview_drive_access_token', JSON.stringify({ token: 'secret', expiresAt: Date.now() + 60000 })]]);
    globalThis.localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    };
    globalThis.window = {};
    const tok = getStoredDriveToken();
    assert.equal(tok, null);
    assert.equal(store.has('sonicview_drive_access_token'), false);
  });

  it('enforces single-use OAuth CSRF state validation and clears tokens on signOutGoogle', () => {
    const sessionMap = new Map([['sonicview_oauth_state', 'nonce_abc123']]);
    const localMap = new Map([
      ['sonicview_drive_access_token', JSON.stringify({ token: 'drv', expiresAt: Date.now() + 60000 })],
      ['sonicview_user_session', '{"id":"u1"}'],
      ['sonicview_google_access_token', '{"token":"t1"}'],
    ]);
    globalThis.sessionStorage = {
      getItem: (k) => sessionMap.get(k) ?? null,
      setItem: (k, v) => sessionMap.set(k, v),
      removeItem: (k) => sessionMap.delete(k),
    };
    globalThis.localStorage = {
      getItem: (k) => localMap.get(k) ?? null,
      setItem: (k, v) => localMap.set(k, v),
      removeItem: (k) => localMap.delete(k),
    };
    globalThis.window = { dispatchEvent() {} };
    globalThis.CustomEvent = class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } };

    assert.equal(verifyAndConsumeOAuthState('wrong_nonce'), false);
    assert.equal(sessionMap.has('sonicview_oauth_state'), false);

    sessionMap.set('sonicview_oauth_state', 'nonce_ok');
    assert.equal(verifyAndConsumeOAuthState('nonce_ok'), true);
    // Replay must fail because state is single-use
    assert.equal(verifyAndConsumeOAuthState('nonce_ok'), false);

    sessionMap.set('sonicview_oauth_state', 'nonce_signout');
    signOutGoogle();
    assert.equal(localMap.has('sonicview_drive_access_token'), false);
    assert.equal(localMap.has('sonicview_user_session'), false);
    assert.equal(localMap.has('sonicview_google_access_token'), false);
    assert.equal(sessionMap.has('sonicview_oauth_state'), false);
  });
});

describe('api/_http.js security guards', () => {
  it('allows trusted origins and omits Access-Control-Allow-Origin for untrusted origins', () => {
    const okRes = createMockRes();
    applyApiSecurityHeaders({ headers: { origin: 'https://sonic-view-gray.vercel.app' } }, okRes);
    assert.equal(okRes.headers.get('access-control-allow-origin'), 'https://sonic-view-gray.vercel.app');
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okRes.headers.get('referrer-policy'), 'no-referrer');

    const badRes = createMockRes();
    applyApiSecurityHeaders({ headers: { origin: 'https://evil.example' } }, badRes);
    assert.equal(badRes.headers.get('access-control-allow-origin'), undefined);
  });

  it('handles OPTIONS preflight with 204 and rejects POST with 405', () => {
    const optRes = createMockRes();
    assert.equal(guardGetMethod({ method: 'OPTIONS', headers: {} }, optRes), false);
    assert.equal(optRes.statusCode, 204);

    const postRes = createMockRes();
    assert.equal(guardGetMethod({ method: 'POST', headers: {} }, postRes), false);
    assert.equal(postRes.statusCode, 405);
  });

  it('enforces maximum query lengths and rejects array parameter pollution', () => {
    assert.equal(sanitizeQueryParam('hello', 10).ok, true);
    assert.equal(sanitizeQueryParam('a'.repeat(121), 120).ok, false);
    assert.equal(sanitizeQueryParam(['a', 'b'], 120).ok, false);
  });
});
