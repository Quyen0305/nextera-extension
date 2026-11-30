import test from 'node:test';
import assert from 'node:assert/strict';
import {REPO_SLUG, parseVersion, compareVersions, isTrustedUpdateUrl, checkForUpdate, shouldAutoCheck} from '../updater.js';

test('REPO_SLUG points to Quyen0305/nextera-extension and trusted URL validator rejects external origins', () => {
  assert.equal(REPO_SLUG, 'Quyen0305/nextera-extension');
  assert.equal(isTrustedUpdateUrl('https://github.com/Quyen0305/nextera-extension/archive/refs/heads/main.zip'), true);
  assert.equal(isTrustedUpdateUrl('https://github.com/Quyen0305/nextera-extension/releases/tag/v1.4.0'), true);
  assert.equal(isTrustedUpdateUrl('https://github.com/other/repo/archive/main.zip'), false);
  assert.equal(isTrustedUpdateUrl('https://evil.test/Quyen0305/nextera-extension/main.zip'), false);
  assert.equal(isTrustedUpdateUrl('javascript:alert(1)'), false);
});

test('parseVersion and compareVersions handle Chrome 1-to-4 part versions and v prefixes', () => {
  assert.deepEqual(parseVersion('1.3.0'), [1, 3, 0]);
  assert.deepEqual(parseVersion('v1.4.2.1'), [1, 4, 2, 1]);
  assert.equal(parseVersion('1.3.0-beta'), null);
  assert.equal(parseVersion(''), null);
  assert.equal(compareVersions('1.4.0', '1.3.0'), 1);
  assert.equal(compareVersions('1.3.10', '1.3.2'), 1);
  assert.equal(compareVersions('1.3.0', '1.3'), 0);
  assert.equal(compareVersions('1.2.9', '1.3.0'), -1);
});

test('checkForUpdate detects no update from main/manifest.json without hitting GitHub REST API', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return {ok:true, status:200, json:async()=>({version:'1.3.0'}), text:async()=>JSON.stringify({version:'1.3.0'})};
  };
  const info = await checkForUpdate({currentVersion:'1.3.0', fetchImpl, now:()=>1000});
  assert.equal(info.hasUpdate, false);
  assert.equal(info.latestVersion, '1.3.0');
  assert.equal(info.checkedAt, 1000);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /raw\.githubusercontent\.com\/Quyen0305\/nextera-extension\/main\/manifest\.json$/);
});

test('checkForUpdate detects newer version on main/manifest.json even when releases/latest is 404', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('raw.githubusercontent.com')) {
      return {ok:true, status:200, text:async()=>JSON.stringify({version:'1.4.0'})};
    }
    return {ok:false, status:404, text:async()=>'{"message":"Not Found"}'};
  };
  const info = await checkForUpdate({currentVersion:'1.3.0', fetchImpl, now:()=>2000});
  assert.equal(info.hasUpdate, true);
  assert.equal(info.latestVersion, '1.4.0');
  assert.equal(info.downloadUrl, 'https://github.com/Quyen0305/nextera-extension/archive/refs/heads/main.zip');
  assert.equal(info.releaseUrl, 'https://github.com/Quyen0305/nextera-extension');
});

test('checkForUpdate enriches release notes and zip asset from GitHub Release when available', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('raw.githubusercontent.com')) {
      return {ok:true, status:200, text:async()=>JSON.stringify({version:'1.4.0'})};
    }
    return {
      ok:true, status:200,
      text:async()=>JSON.stringify({
        tag_name:'v1.5.0',
        html_url:'https://github.com/Quyen0305/nextera-extension/releases/tag/v1.5.0',
        body:'Added 10/10 mode and peer review support.',
        assets:[{name:'nextera-extension-1.5.0.zip', browser_download_url:'https://github.com/Quyen0305/nextera-extension/releases/download/v1.5.0/nextera-extension-1.5.0.zip'}]
      })
    };
  };
  const info = await checkForUpdate({currentVersion:'1.3.0', fetchImpl, now:()=>3000});
  assert.equal(info.hasUpdate, true);
  assert.equal(info.latestVersion, '1.5.0');
  assert.equal(info.downloadUrl, 'https://github.com/Quyen0305/nextera-extension/releases/download/v1.5.0/nextera-extension-1.5.0.zip');
  assert.equal(info.releaseUrl, 'https://github.com/Quyen0305/nextera-extension/releases/tag/v1.5.0');
  assert.match(info.notes, /10\/10 mode/);
});

test('shouldAutoCheck throttles background checks to every 6 hours unless version changed', () => {
  const now = 10_000_000;
  assert.equal(shouldAutoCheck(null, '1.3.0', now), true);
  assert.equal(shouldAutoCheck({checkedAt:now - 60_000, currentVersion:'1.3.0'}, '1.3.0', now), false);
  assert.equal(shouldAutoCheck({checkedAt:now - 60_000, currentVersion:'1.3.0'}, '1.4.0', now), true);
  assert.equal(shouldAutoCheck({checkedAt:now - 6 * 60 * 60 * 1000 - 1, currentVersion:'1.3.0'}, '1.3.0', now), true);
});

test('checkForUpdate falls back to GitHub Contents API when raw.githubusercontent.com returns 503', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('raw.githubusercontent.com')) return {ok:false, status:503, text:async()=>'Backend.max_conn reached'};
    if (url.includes('/contents/manifest.json')) return {ok:true, status:200, text:async()=>JSON.stringify({version:'1.5.0'})};
    if (url.includes('/commits/main')) return {ok:true, status:200, text:async()=>JSON.stringify({commit:{message:'Add auto-updater and 10/10 quiz mode\n\nIncludes checkbox locking.', committer:{date:'2026-11-30T11:00:00Z'}}})};
    return {ok:false, status:404, text:async()=>'{"message":"Not Found"}'};
  };
  const info = await checkForUpdate({currentVersion:'1.4.0', fetchImpl, now:()=>4000});
  assert.equal(info.hasUpdate, true);
  assert.equal(info.latestVersion, '1.5.0');
  assert.match(info.notes, /Add auto-updater and 10\/10 quiz mode/);
  assert.equal(info.publishedAt, '2026-11-30T11:00:00Z');
  assert.equal(info.title, 'Phiên bản v1.5.0');
});
