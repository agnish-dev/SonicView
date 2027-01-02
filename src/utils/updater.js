import { nativeHttpFetch } from './nativeBridge.js';

const GITHUB_RELEASES_API = 'https://api.github.com/repos/agnish-dev/SonicView/releases/latest';
const RAW_UPDATE_MANIFEST_URL = 'https://raw.githubusercontent.com/agnish-dev/SonicView/main/public/update.json';
const UPDATE_CACHE_KEY = 'sonicview_update_cache';
const ROLLOUT_BUCKET_KEY = 'sonicview_rollout_bucket';
const UPDATE_CACHE_TTL_MS = 30 * 60 * 1000;
export const FALLBACK_APP_VERSION = '1.2.1';

export function getOrCreateRolloutBucket() {
  try {
    const raw = localStorage.getItem(ROLLOUT_BUCKET_KEY);
    if (raw !== null && raw !== '') {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 99) {
        return parsed;
      }
    }
    let bucket;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      bucket = buf[0] % 100;
    } else {
      bucket = Math.floor(Math.random() * 100);
    }
    localStorage.setItem(ROLLOUT_BUCKET_KEY, String(bucket));
    return bucket;
  } catch {
    return 0;
  }
}

export function isInRollout(rolloutPercent, bucket = getOrCreateRolloutBucket()) {
  if (rolloutPercent === undefined || rolloutPercent === null || rolloutPercent === '') {
    return true;
  }
  const pct = Number(rolloutPercent);
  if (!Number.isFinite(pct)) return true;
  const clamped = Math.max(0, Math.min(100, pct));
  if (clamped >= 100) return true;
  if (clamped <= 0) return false;
  return Number(bucket) < clamped;
}

export function extractSemver(raw) {
  if (!raw) return null;
  const match = String(raw).match(/v?(\d+(?:\.\d+){1,2})/i);
  return match ? match[1] : null;
}

export function compareSemver(a, b) {
  const pa = (extractSemver(a) || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = (extractSemver(b) || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function getInstalledAppInfo() {
  try {
    if (typeof window !== 'undefined' && window.AndroidAudio?.getAppVersionInfo) {
      const parsed = JSON.parse(window.AndroidAudio.getAppVersionInfo());
      return {
        versionName: parsed?.versionName || FALLBACK_APP_VERSION,
        versionCode: Number(parsed?.versionCode) || 4,
        canRequestInstall: Boolean(parsed?.canRequestInstall),
        isNative: true
      };
    }
  } catch {}
  return {
    versionName: FALLBACK_APP_VERSION,
    versionCode: 4,
    canRequestInstall: false,
    isNative: Boolean(typeof window !== 'undefined' && (window.AndroidAudio || window.Capacitor?.isNativePlatform?.()))
  };
}

function readCachedUpdate(currentVersion) {
  try {
    const raw = localStorage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.checkedAt !== 'number' || !parsed.result) return null;
    if (Date.now() - parsed.checkedAt >= UPDATE_CACHE_TTL_MS) return null;
    const latestVersion = parsed.result.latestVersion || currentVersion;
    const apkUrl = parsed.result.apkUrl || '';
    const hasUpdate = Boolean(apkUrl) && compareSemver(latestVersion, currentVersion) > 0;
    return {
      ...parsed.result,
      hasUpdate,
      currentVersion
    };
  } catch {
    return null;
  }
}

function writeCachedUpdate(result) {
  try {
    localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify({ checkedAt: Date.now(), result }));
  } catch {
    // Ignore storage quota errors
  }
}

function normalizeSha256(value) {
  const clean = String(value || '').replace(/^sha256:/i, '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(clean) ? clean : '';
}

async function fetchManifestUpdate(manifestUrl, currentVersion) {
  const res = await nativeHttpFetch(manifestUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000)
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || typeof data !== 'object') return null;
  const apkUrl = String(data.apkUrl || '').trim();
  const latestVersion = extractSemver(data.versionName || data.version || '');
  if (!apkUrl.startsWith('https://') || !latestVersion) return null;
  const isNewer = compareSemver(latestVersion, currentVersion) > 0;
  const rawRollout = data.rolloutPercent;
  const rolloutPercent = (rawRollout !== undefined && rawRollout !== null && rawRollout !== '' && Number.isFinite(Number(rawRollout)))
    ? Math.max(0, Math.min(100, Number(rawRollout)))
    : 100;
  const eligibleByRollout = isInRollout(rolloutPercent);
  const hasUpdate = isNewer && eligibleByRollout;
  const rawSize = data.apkSizeMb != null ? String(data.apkSizeMb).trim() : '';
  const apkSizeMb = rawSize ? (/mb$/i.test(rawSize) ? rawSize : `${rawSize} MB`) : null;
  return {
    hasUpdate,
    currentVersion,
    latestVersion,
    rolloutPercent,
    eligibleByRollout,
    releaseName: String(data.releaseName || `SonicView v${latestVersion}`),
    apkUrl,
    apkSizeMb,
    releaseUrl: String(data.releaseUrl || 'https://github.com/agnish-dev/SonicView/releases'),
    sha256: normalizeSha256(data.sha256)
  };
}

export async function checkOfficialUpdate(options = {}) {
  const installed = getInstalledAppInfo();
  const force = Boolean(options?.force);

  if (!force) {
    const cached = readCachedUpdate(installed.versionName);
    if (cached) return cached;
  }

  // 1. Scale-safe static CDN manifest first (zero GitHub REST API rate-limit pressure)
  const manifestUrls = [
    import.meta.env?.VITE_UPDATE_MANIFEST_URL,
    !installed.isNative ? '/update.json' : '',
    RAW_UPDATE_MANIFEST_URL
  ].filter(Boolean);

  for (const manifestUrl of manifestUrls) {
    try {
      const cdnResult = await fetchManifestUpdate(manifestUrl, installed.versionName);
      if (cdnResult) {
        writeCachedUpdate(cdnResult);
        return cdnResult;
      }
    } catch {
      // Fall through to next manifest or GitHub Releases fallback
    }
  }

  // 2. Fallback to GitHub Releases API when CDN manifest is unavailable
  const res = await nativeHttpFetch(GITHUB_RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    throw new Error(`Update check failed (HTTP ${res.status})`);
  }
  const payload = await res.json();
  const latest = Array.isArray(payload)
    ? (payload.find((r) => !r.draft) || payload[0])
    : payload;
  if (!latest || typeof latest !== 'object') {
    return { hasUpdate: false, currentVersion: installed.versionName };
  }

  const tagVer = extractSemver(latest.tag_name);
  const nameVer = extractSemver(latest.name);
  let latestVersion = tagVer || nameVer || installed.versionName;
  if (tagVer && nameVer && compareSemver(nameVer, tagVer) > 0) {
    latestVersion = nameVer;
  }

  const apkAsset = (latest.assets || []).find((a) =>
    a.name?.toLowerCase().endsWith('.apk')
  );
  const apkUrl = apkAsset?.browser_download_url || '';
  const hasUpdate = Boolean(apkUrl) && compareSemver(latestVersion, installed.versionName) > 0;
  const result = {
    hasUpdate,
    currentVersion: installed.versionName,
    latestVersion,
    releaseName: latest.name || `SonicView v${latestVersion}`,
    apkUrl,
    apkSizeMb: apkAsset?.size ? `${(apkAsset.size / (1024 * 1024)).toFixed(2)} MB` : null,
    releaseUrl: latest.html_url || 'https://github.com/agnish-dev/SonicView/releases',
    sha256: normalizeSha256(apkAsset?.digest)
  };
  writeCachedUpdate(result);
  return result;
}

export function startNativeApkUpdate(apkUrl, sha256 = '') {
  if (typeof window !== 'undefined' && window.AndroidAudio) {
    const cleanHash = normalizeSha256(sha256);
    if (!cleanHash) {
      window.dispatchEvent(new CustomEvent('sonicview_native_update', {
        detail: {
          state: 'error',
          progress: -1,
          message: 'Blocked update: missing valid SHA-256 checksum.'
        }
      }));
      return true;
    }
    if (typeof window.AndroidAudio.downloadAndInstallUpdateWithHash === 'function') {
      window.AndroidAudio.downloadAndInstallUpdateWithHash(apkUrl, cleanHash);
      return true;
    }
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.onNativeUpdateEvent = (payload) => {
    window.dispatchEvent(new CustomEvent('sonicview_native_update', { detail: payload || {} }));
  };
}
