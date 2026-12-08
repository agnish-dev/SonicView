const GITHUB_RELEASES_API = 'https://api.github.com/repos/agnish-dev/SonicView/releases';
export const FALLBACK_APP_VERSION = '1.2.1';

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

export async function checkOfficialUpdate() {
  const installed = getInstalledAppInfo();
  const res = await fetch(GITHUB_RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(8000)
  });
  if (!res.ok) {
    throw new Error(`Update check failed (HTTP ${res.status})`);
  }
  const releases = await res.json();
  if (!Array.isArray(releases) || releases.length === 0) {
    return { hasUpdate: false, currentVersion: installed.versionName };
  }

  const latest = releases.find((r) => !r.draft) || releases[0];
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

  return {
    hasUpdate,
    currentVersion: installed.versionName,
    latestVersion,
    releaseName: latest.name || `SonicView v${latestVersion}`,
    apkUrl,
    apkSizeMb: apkAsset?.size ? `${(apkAsset.size / (1024 * 1024)).toFixed(2)} MB` : null,
    releaseUrl: latest.html_url || 'https://github.com/agnish-dev/SonicView/releases'
  };
}

export function startNativeApkUpdate(apkUrl) {
  if (typeof window !== 'undefined' && window.AndroidAudio?.downloadAndInstallUpdate) {
    window.AndroidAudio.downloadAndInstallUpdate(apkUrl);
    return true;
  }
  return false;
}

if (typeof window !== 'undefined') {
  window.onNativeUpdateEvent = (payload) => {
    window.dispatchEvent(new CustomEvent('sonicview_native_update', { detail: payload || {} }));
  };
}
