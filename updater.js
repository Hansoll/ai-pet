// 새 버전 확인과 업데이트. 프로그램에서 인터넷에 연결하는 곳은 이 파일뿐이다 (tests/wiring.test.js가 확인한다).
// 연결하는 곳: GitHub API(최신 Release 정보)와 Release 첨부 파일 받기. 보내는 것은 요청 주소와 버전이 든 User-Agent뿐이다.
// 바꾸는 방식: Release의 AIPet-<버전>-app.zip(프로그램 파일만)을 받아 SHA256SUMS.txt의 값과 맞춰 보고,
// 프로그램 폴더(app) 옆의 app-next에 푼다. 다시 시작할 때 app → app-old, app-next → app으로 이름을 바꾼다.
// Electron 실행 파일은 바꾸지 않는다. 새 판이 다른 Electron을 요구하면 받기 페이지를 열게 한다.
'use strict';

const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const zip = require('./zip.js');

// ── 설정 상수 ───────────────────────────────────────────────
const API_HOST = 'api.github.com';
const PAGE_PREFIX = 'https://github.com/';            // Release 페이지로 받아들이는 주소의 시작
const SUMS_NAME = 'SHA256SUMS.txt';
const APP_ZIP_PATTERN = /^(?:AIPet|ClaudePet)-(\d+\.\d+\.\d+)-app\.zip$/;   // ClaudePet은 이름을 바꾸기 전의 파일 이름
const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)$/;
const MAX_REDIRECTS = 5;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_SUMS_BYTES = 64 * 1024;
const NEXT_DIR = 'app-next';                           // 받은 새 판을 풀어 두는 폴더 (프로그램 폴더 옆)
const OLD_DIR = 'app-old';                             // 바꾸기 전 판 (다음 시작 때 지운다)
const DOWNLOAD_DIR = 'app-download';                   // 받는 중인 파일을 두는 폴더
const REQUIRED_FILES = ['main.js', 'package.json', 'release.json'];
const ENTRY_NAME_PATTERN = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;   // 받아들이는 항목 이름 (영문 경로만, 위로 올라가기 없음)
const RENAME_RETRIES = 20;
const RENAME_RETRY_MS = 150;
const INSTALL_README_DIR = 'install-readme';           // 프로그램 폴더 안의 설치 폴더용 안내문 (win.txt, mac.txt. tools/package.js가 넣는다)
const INSTALL_README_NAME = 'README.txt';              // 설치 폴더(프로그램 폴더 바깥)의 안내문 이름
const INSTALL_MARKERS = { win: ['AIPet.exe', 'ClaudePet.exe'], mac: ['Electron.app'] };   // 설치 폴더로 보는 표시 (이것이 있어야 안내문을 쓴다)

// 업데이트 단계의 실패 (code로 사유를 구분한다: network, host, http, size, checksum, zip, layout, rename)
class UpdateError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// "1.2.3" 또는 "v1.2.3"을 [1, 2, 3]으로 바꾼다. 형식이 아니면 null
function parseVersion(text) {
  const m = VERSION_PATTERN.exec(String(text || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

// a가 b보다 새 버전이면 true
function newerThan(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) return x[i] > y[i];
  }
  return false;
}

// 연결해도 되는 주소인지 확인한다 (https이고, 허용한 호스트)
function checkUrl(url, allowedHosts) {
  let u;
  try { u = new URL(url); } catch (_) { throw new UpdateError('host', `주소 형식이 아님: ${String(url).slice(0, 80)}`); }
  if (u.protocol !== 'https:' || !allowedHosts.includes(u.hostname) || u.username || u.password || u.port) {
    throw new UpdateError('host', `허용하지 않는 주소: ${u.protocol}//${u.hostname}`);
  }
  return u;
}

// GET 요청 하나. 넘겨주기(3xx)는 허용한 호스트로만 따라간다. 응답 내용을 Buffer로 돌려주거나 파일에 쓴다
// opts: { allowedHosts, timeoutMs, maxBytes, userAgent, accept, file, onProgress }
function get(url, opts, redirects) {
  const o = opts || {};
  const hops = redirects || 0;
  return new Promise((resolve, reject) => {
    let u;
    try { u = checkUrl(url, o.allowedHosts || []); } catch (e) { reject(e); return; }
    const req = https.get({
      host: u.hostname,
      path: u.pathname + u.search,
      headers: { 'User-Agent': o.userAgent || 'ai-pet', Accept: o.accept || '*/*' },
      timeout: o.timeoutMs || 15000,
    }, (res) => {
      const status = res.statusCode || 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (hops >= MAX_REDIRECTS) { reject(new UpdateError('http', '넘겨주기가 너무 많음')); return; }
        const next = new URL(res.headers.location, u).toString();
        get(next, o, hops + 1).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        res.resume();
        reject(new UpdateError('http', `응답 ${status} (${u.hostname}${u.pathname})`));
        return;
      }
      const max = o.maxBytes || MAX_JSON_BYTES;
      const total = Number(res.headers['content-length']) || 0;
      if (total > max) { res.resume(); reject(new UpdateError('size', `받을 파일이 너무 큼 (${total} 바이트)`)); return; }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > max) { req.destroy(new UpdateError('size', `받는 내용이 한도(${max} 바이트)를 넘음`)); return; }
        chunks.push(chunk);
        if (typeof o.onProgress === 'function') o.onProgress(size, total);
      });
      res.on('end', () => {
        const data = Buffer.concat(chunks);
        if (!o.file) { resolve(data); return; }
        try {
          fs.mkdirSync(path.dirname(o.file), { recursive: true });
          fs.writeFileSync(o.file, data);
          resolve(data);
        } catch (e) {
          reject(new UpdateError('network', `받은 파일 저장 실패: ${e.message}`));
        }
      });
      res.on('error', (e) => reject(e instanceof UpdateError ? e : new UpdateError('network', e.message)));
    });
    req.on('timeout', () => req.destroy(new UpdateError('network', '응답 시간이 지남')));
    req.on('error', (e) => reject(e instanceof UpdateError ? e : new UpdateError('network', e.message)));
  });
}

// 최신 Release 정보를 묻는다.
// opts: { repo, current, allowedHosts, timeoutMs }
// 결과: { version, newer, pageUrl, notes, appAsset: { name, url, size } | null, sumsAsset: { name, url } | null }
async function checkLatest(opts) {
  const o = opts || {};
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(o.repo || ''))) throw new UpdateError('host', `저장소 이름이 이상함: ${o.repo}`);
  const url = `https://${API_HOST}/repos/${o.repo}/releases/latest`;
  const body = await get(url, {
    allowedHosts: o.allowedHosts, timeoutMs: o.timeoutMs, maxBytes: MAX_JSON_BYTES,
    userAgent: `ai-pet/${o.current || '0.0.0'}`, accept: 'application/vnd.github+json',
  });
  let rel;
  try { rel = JSON.parse(body.toString('utf8')); } catch (e) { throw new UpdateError('http', `Release 정보를 읽지 못함: ${e.message}`); }
  return releaseInfo(rel, o.current);
}

// GitHub Release 응답에서 쓸 값만 고른다 (시험에서도 쓴다)
function releaseInfo(rel, current) {
  const r = rel && typeof rel === 'object' ? rel : {};
  const version = parseVersion(r.tag_name) ? String(r.tag_name).replace(/^v/, '') : '';
  if (!version) throw new UpdateError('http', `버전 표시가 이상함: ${String(r.tag_name).slice(0, 40)}`);
  const assets = Array.isArray(r.assets) ? r.assets : [];
  const find = (test) => assets.find((a) => a && typeof a.name === 'string' && typeof a.browser_download_url === 'string' && test(a.name));
  const app = find((name) => { const m = APP_ZIP_PATTERN.exec(name); return !!m && m[1] === version; });
  const sums = find((name) => name === SUMS_NAME);
  const page = typeof r.html_url === 'string' && r.html_url.startsWith(PAGE_PREFIX) ? r.html_url : '';
  return {
    version,
    newer: newerThan(version, current),
    pageUrl: page,
    notes: typeof r.body === 'string' ? r.body.slice(0, 2000) : '',
    appAsset: app ? { name: app.name, url: app.browser_download_url, size: Number(app.size) || 0 } : null,
    sumsAsset: sums ? { name: sums.name, url: sums.browser_download_url } : null,
  };
}

// 브라우저로 열 Release 페이지 주소. Release 정보의 주소가 GitHub이면 그것을, 아니면 저장소의 최신 Release 페이지를 쓴다
function releasePageUrl(repo, pageUrl) {
  if (typeof pageUrl === 'string' && pageUrl.startsWith(PAGE_PREFIX)) return pageUrl;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo || ''))) return '';
  return `${PAGE_PREFIX}${repo}/releases/latest`;
}

// SHA256SUMS.txt를 { 파일 이름: 값 }으로 읽는다
function parseSums(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(\S.*)$/i.exec(line.trim());
    if (m) out[m[2].trim()] = m[1].toLowerCase();
  }
  return out;
}

// 받은 파일의 SHA-256이 목록의 값과 같은지 확인한다. 다르면 예외
function verifySha256(data, name, sumsText) {
  const want = parseSums(sumsText)[name];
  if (!want) throw new UpdateError('checksum', `${SUMS_NAME}에 ${name}이 없음`);
  const got = crypto.createHash('sha256').update(data).digest('hex');
  if (got !== want) throw new UpdateError('checksum', `SHA-256이 다름 (${got.slice(0, 12)}…, 기대 ${want.slice(0, 12)}…)`);
}

// 프로그램 폴더의 release.json을 읽는다. 없거나 깨졌으면 null
function readReleaseInfo(appDir) {
  try {
    const info = JSON.parse(fs.readFileSync(path.join(appDir, 'release.json'), 'utf8'));
    return info && typeof info === 'object' ? info : null;
  } catch (_) {
    return null;
  }
}

// 이 실행이 스스로 바꿀 수 있는 배포판인지: release.json이 있고(개발용 폴더에는 없다), 프로그램 폴더 옆에 쓸 수 있어야 한다
function canSelfUpdate(appDir) {
  const info = readReleaseInfo(appDir);
  if (!info || info.channel !== 'zip') return false;
  try {
    fs.accessSync(path.dirname(appDir), fs.constants.W_OK);
    return true;
  } catch (_) {
    return false;
  }
}

// 받은 zip을 dest 폴더에 푼다. 영문 경로의 일반 파일만 받고, 필요한 파일이 있는지 확인한다
function extractApp(buffer, dest, limits) {
  const l = limits || {};
  const entries = zip.listEntries(buffer, { maxEntries: l.maxEntries || 300 });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory) continue;
    if (entry.isSymlink || !ENTRY_NAME_PATTERN.test(entry.name) || entry.name.split('/').some((p) => p === '.' || p === '..')) {
      throw new UpdateError('zip', `받아들일 수 없는 항목 이름: ${entry.name.slice(0, 80)}`);
    }
    files.push(entry);
  }
  for (const need of REQUIRED_FILES) {
    if (!files.some((e) => e.name === need)) throw new UpdateError('layout', `새 판에 ${need}이 없음`);
  }
  fs.rmSync(dest, { recursive: true, force: true });
  for (const entry of files) {
    let data;
    try {
      data = zip.extractEntry(buffer, entry, l.maxEntryBytes || 30 * 1024 * 1024);
    } catch (e) {
      throw new UpdateError('zip', e.message);
    }
    const target = path.join(dest, ...entry.name.split('/'));
    if (!target.startsWith(dest + path.sep)) throw new UpdateError('zip', `폴더 밖을 가리키는 항목: ${entry.name}`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  return files.length;
}

// 새 판을 받아 app-next에 풀어 둔다.
// opts: { info(checkLatest 결과), appDir, electronVersion, allowedHosts, timeoutMs, maxBytes, maxEntries, onProgress, userAgent }
// 결과: { ok: true, version } 또는 { ok: false, full: true, needElectron } (Electron이 달라 이 방법으로는 바꿀 수 없음)
async function prepareUpdate(opts) {
  const o = opts || {};
  const info = o.info || {};
  if (!info.appAsset || !info.sumsAsset) throw new UpdateError('layout', 'Release에 프로그램 묶음이나 SHA256SUMS.txt가 없음');
  const root = path.dirname(o.appDir);
  const common = { allowedHosts: o.allowedHosts, timeoutMs: o.timeoutMs, userAgent: o.userAgent };
  const sums = await get(info.sumsAsset.url, Object.assign({}, common, { maxBytes: MAX_SUMS_BYTES }));
  const data = await get(info.appAsset.url, Object.assign({}, common, {
    maxBytes: o.maxBytes, onProgress: o.onProgress, file: path.join(root, DOWNLOAD_DIR, info.appAsset.name),
  }));
  verifySha256(data, info.appAsset.name, sums.toString('utf8'));
  const next = path.join(root, NEXT_DIR);
  extractApp(data, next, { maxEntries: o.maxEntries });
  fs.rmSync(path.join(root, DOWNLOAD_DIR), { recursive: true, force: true });
  const release = readReleaseInfo(next) || {};
  if (release.electron && o.electronVersion && release.electron !== o.electronVersion) {
    fs.rmSync(next, { recursive: true, force: true });
    return { ok: false, full: true, needElectron: String(release.electron) };
  }
  return { ok: true, version: info.version };
}

// 받아 둔 새 판이 있는지
function hasPrepared(appDir) {
  return fs.existsSync(path.join(path.dirname(appDir), NEXT_DIR, 'main.js'));
}

// 잠깐 멈춘다 (이름 바꾸기를 다시 해 볼 때. 끝나는 중이라 비동기를 쓰지 않는다)
function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// 이름을 바꾼다. 윈도우에서 방금 끝난 화면 프로세스가 파일을 잡고 있을 수 있어 몇 번 다시 해 본다
function renameRetry(from, to) {
  let last = null;
  for (let i = 0; i < RENAME_RETRIES; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (e) {
      last = e;
      pause(RENAME_RETRY_MS);
    }
  }
  throw new UpdateError('rename', `${path.basename(from)} → ${path.basename(to)} 이름 바꾸기 실패: ${last && last.message}`);
}

// 프로그램이 끝날 때 부른다: app → app-old, app-next → app. 실패하면 되돌리고 예외
function swapAppDir(appDir) {
  const root = path.dirname(appDir);
  const next = path.join(root, NEXT_DIR);
  const old = path.join(root, OLD_DIR);
  if (!hasPrepared(appDir)) throw new UpdateError('layout', '받아 둔 새 판이 없음');
  fs.rmSync(old, { recursive: true, force: true });
  renameRetry(appDir, old);
  try {
    renameRetry(next, appDir);
  } catch (e) {
    try { renameRetry(old, appDir); } catch (_) { /* 되돌리기도 실패하면 아래 예외에 원래 사유를 남긴다 */ }
    throw e;
  }
}

// 설치 폴더의 README.txt를 이 판의 안내문으로 맞춘다. 앱 안 업데이트는 프로그램 폴더만 바꾸기 때문이다.
// 윈도우: AIPet/resources/app → AIPet/README.txt, 맥: AI Pet/app → AI Pet/README.txt
// 결과: 'updated'(바꿈), 'same'(이미 같음), 'skip'(배포판이 아니거나 안내문·설치 폴더 표시가 없음). 쓰기 실패는 예외
function refreshInstallReadme(appDir, platform) {
  const key = platform === 'win32' ? 'win' : platform === 'darwin' ? 'mac' : null;
  if (!key || !readReleaseInfo(appDir)) return 'skip';
  let data;
  try {
    data = fs.readFileSync(path.join(appDir, INSTALL_README_DIR, `${key}.txt`));
  } catch (_) {
    return 'skip';
  }
  const root = key === 'win' ? path.dirname(path.dirname(appDir)) : path.dirname(appDir);
  if (!INSTALL_MARKERS[key].some((name) => fs.existsSync(path.join(root, name)))) return 'skip';
  const target = path.join(root, INSTALL_README_NAME);
  try {
    if (fs.readFileSync(target).equals(data)) return 'same';
  } catch (_) { /* 없으면 새로 쓴다 */ }
  fs.writeFileSync(target, data);
  return 'updated';
}

// 시작할 때 부른다: 지난 업데이트의 흔적(app-old, 받다 만 파일)을 지운다. 지운 폴더 이름 목록을 돌려준다
function cleanup(appDir) {
  const root = path.dirname(appDir);
  const removed = [];
  for (const name of [OLD_DIR, DOWNLOAD_DIR]) {
    const dir = path.join(root, name);
    if (!fs.existsSync(dir)) continue;
    try { fs.rmSync(dir, { recursive: true, force: true }); removed.push(name); } catch (_) { /* 다음 시작 때 다시 해 본다 */ }
  }
  return removed;
}

module.exports = {
  UpdateError, parseVersion, newerThan, checkUrl, checkLatest, releaseInfo, releasePageUrl, parseSums, verifySha256,
  readReleaseInfo, canSelfUpdate, extractApp, prepareUpdate, hasPrepared, swapAppDir, cleanup, refreshInstallReadme,
  NEXT_DIR, OLD_DIR, SUMS_NAME, APP_ZIP_PATTERN, INSTALL_README_DIR,
};
