export const REPO_SLUG = 'Quyen0305/nextera-extension';
export const REPO_URL = `https://github.com/${REPO_SLUG}`;
export const RAW_MANIFEST_URL = `https://raw.githubusercontent.com/${REPO_SLUG}/main/manifest.json`;
export const API_MANIFEST_URL = `https://api.github.com/repos/${REPO_SLUG}/contents/manifest.json?ref=main`;
export const RELEASE_API_URL = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
export const COMMIT_API_URL = `https://api.github.com/repos/${REPO_SLUG}/commits/main`;
export const MAIN_ZIP_URL = `${REPO_URL}/archive/refs/heads/main.zip`;
export const NATIVE_HOST_NAME = 'com.nextera.updater';
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  if (!/^\d+(?:\.\d+){0,3}$/.test(cleaned)) return null;
  return cleaned.split('.').map(n => Number.parseInt(n, 10));
}

export function compareVersions(a, b) {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 4; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function isTrustedUpdateUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:') return false;
    const prefix = `/${REPO_SLUG}`;
    if (url.hostname === 'github.com' || url.hostname === 'codeload.github.com') {
      return url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
    }
    return false;
  } catch {
    return false;
  }
}

export function shouldAutoCheck(cached, currentVersion, now = Date.now()) {
  if (!cached || typeof cached !== 'object') return true;
  if (cached.currentVersion !== currentVersion) return true;
  if (!Number.isFinite(cached.checkedAt)) return true;
  return now - cached.checkedAt >= CHECK_INTERVAL_MS;
}

async function fetchJson(url, fetchImpl, timeoutMs, accept = 'application/json') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {cache:'no-store', signal:controller.signal, headers:{accept}});
    if (!res.ok) return null;
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function checkForUpdate({currentVersion, fetchImpl = fetch, now = () => Date.now(), timeoutMs = 10000}) {
  if (!parseVersion(currentVersion)) throw new Error('Phiên bản extension hiện tại không hợp lệ.');

  let latestVersion = null;
  let downloadUrl = MAIN_ZIP_URL;
  let releaseUrl = REPO_URL;
  let title = '';
  let notes = '';
  let publishedAt = '';

  let manifest = await fetchJson(RAW_MANIFEST_URL, fetchImpl, timeoutMs);
  if (!manifest || !parseVersion(manifest.version)) {
    manifest = await fetchJson(API_MANIFEST_URL, fetchImpl, timeoutMs, 'application/vnd.github.raw+json');
  }
  if (manifest && parseVersion(manifest.version)) {
    latestVersion = manifest.version.trim().replace(/^v/i, '');
  }

  const needsReleaseCheck = !latestVersion || compareVersions(latestVersion, currentVersion) > 0;
  if (needsReleaseCheck) {
    const release = await fetchJson(RELEASE_API_URL, fetchImpl, timeoutMs);
    const relVersion = release?.tag_name ? release.tag_name.trim().replace(/^v/i, '') : '';
    if (parseVersion(relVersion) && (!latestVersion || compareVersions(relVersion, latestVersion) >= 0)) {
      latestVersion = relVersion;
      if (isTrustedUpdateUrl(release.html_url)) releaseUrl = release.html_url;
      const zipAsset = (release.assets || []).find(a => /\.zip$/i.test(a?.name || '') && isTrustedUpdateUrl(a?.browser_download_url));
      if (zipAsset) downloadUrl = zipAsset.browser_download_url;
      if (typeof release.name === 'string' && release.name.trim()) title = release.name.trim().slice(0, 120);
      if (typeof release.body === 'string' && release.body.trim()) {
        notes = release.body.replace(/\r\n/g, '\n').trim().slice(0, 500);
      }
      if (typeof release.published_at === 'string') publishedAt = release.published_at;
    }
    if (!notes && latestVersion && compareVersions(latestVersion, currentVersion) > 0) {
      const commit = await fetchJson(COMMIT_API_URL, fetchImpl, timeoutMs, 'application/vnd.github+json');
      const msg = commit?.commit?.message;
      if (typeof msg === 'string' && msg.trim()) {
        notes = msg.replace(/\r\n/g, '\n').trim().slice(0, 350);
      }
      if (!publishedAt && typeof commit?.commit?.committer?.date === 'string') {
        publishedAt = commit.commit.committer.date;
      }
    }
  }

  if (!latestVersion) {
    throw new Error('Không kiểm tra được bản cập nhật từ GitHub.');
  }

  return {
    currentVersion,
    latestVersion,
    hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    title: title || `Phiên bản v${latestVersion}`,
    downloadUrl: isTrustedUpdateUrl(downloadUrl) ? downloadUrl : MAIN_ZIP_URL,
    releaseUrl: isTrustedUpdateUrl(releaseUrl) ? releaseUrl : REPO_URL,
    notes,
    publishedAt,
    checkedAt: now()
  };
}
