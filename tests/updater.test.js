// 업데이트(updater.js) 시험. 인터넷에는 연결하지 않고, 버전 비교, Release 정보 고르기, 검사, 풀기, 폴더 바꾸기를 본다.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const updater = require('../updater.js');
const zip = require('../zip.js');
const config = require('../config.js');

// 시험마다 쓸 임시 폴더를 만든다
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-pet-update-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 정리 실패는 무시 */ } });
  return dir;
}

// 업데이트 묶음을 흉내 낸다
function appZip(files) {
  const writer = zip.createWriter();
  for (const [name, text] of Object.entries(files)) writer.addFile(name, Buffer.from(text));
  return writer.toBuffer();
}

const GOOD_FILES = {
  'main.js': '// new',
  'package.json': '{"version":"1.2.0"}',
  'release.json': JSON.stringify({ channel: 'zip', version: '1.2.0', electron: '45.5.0' }),
  'pets/orange-pickle/pet.json': '{}',
};

test('버전: v가 붙어도 읽고, 숫자 크기로 비교한다', () => {
  assert.deepEqual(updater.parseVersion('v1.10.2'), [1, 10, 2]);
  assert.equal(updater.parseVersion('1.2'), null);
  assert.equal(updater.newerThan('1.10.0', '1.9.9'), true);
  assert.equal(updater.newerThan('v1.0.1', '1.0.1'), false);
  assert.equal(updater.newerThan('1.0.0', '1.0.1'), false);
  assert.equal(updater.newerThan('garbage', '1.0.0'), false);
});

test('Release 정보: 그 버전의 app.zip과 SHA256SUMS.txt만 고르고, GitHub 주소만 페이지로 받는다', () => {
  const rel = {
    tag_name: 'v1.2.0',
    html_url: 'https://github.com/Hansoll/ai-pet/releases/tag/v1.2.0',
    body: '바뀐 점',
    assets: [
      { name: 'AIPet-1.1.0-app.zip', browser_download_url: 'https://github.com/x/old.zip', size: 1 },
      { name: 'AIPet-1.2.0-app.zip', browser_download_url: 'https://github.com/x/app.zip', size: 2000 },
      { name: 'AIPet-1.2.0-win-x64.zip', browser_download_url: 'https://github.com/x/win.zip', size: 9 },
      { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/x/sums.txt', size: 3 },
    ],
  };
  const info = updater.releaseInfo(rel, '1.0.1');
  assert.equal(info.version, '1.2.0');
  assert.equal(info.newer, true);
  assert.equal(info.appAsset.url, 'https://github.com/x/app.zip');
  assert.equal(info.sumsAsset.name, 'SHA256SUMS.txt');
  assert.equal(info.pageUrl, rel.html_url);
  assert.equal(updater.releaseInfo(Object.assign({}, rel, { html_url: 'https://evil.example/x' }), '1.0.1').pageUrl, '');
  assert.throws(() => updater.releaseInfo({ tag_name: 'nightly' }, '1.0.0'), /버전/);
  assert.equal(updater.releasePageUrl('Hansoll/ai-pet', ''), 'https://github.com/Hansoll/ai-pet/releases/latest');
  assert.equal(updater.releasePageUrl('bad repo', 'https://evil.example/'), '');
});

test('주소 검사: https이고 허용한 호스트만 통과한다', () => {
  const hosts = config.UPDATE_ALLOWED_HOSTS;
  assert.ok(updater.checkUrl('https://api.github.com/repos/a/b/releases/latest', hosts));
  assert.ok(updater.checkUrl('https://objects.githubusercontent.com/x', hosts));
  for (const bad of ['http://github.com/x', 'https://github.com.evil.example/x', 'https://user:pw@github.com/x', 'https://github.com:8443/x', 'file:///c:/x']) {
    assert.throws(() => updater.checkUrl(bad, hosts), (e) => e.code === 'host', bad);
  }
});

test('SHA-256: 목록의 값과 같아야 하고, 목록에 없거나 다르면 막는다', () => {
  const data = Buffer.from('hello');
  const hash = crypto.createHash('sha256').update(data).digest('hex');
  const sums = `${hash}  ClaudePet-1.2.0-app.zip\n${'0'.repeat(64)} *ClaudePet-1.2.0-win-x64.zip\n`;
  assert.equal(updater.parseSums(sums)['ClaudePet-1.2.0-win-x64.zip'], '0'.repeat(64));
  updater.verifySha256(data, 'ClaudePet-1.2.0-app.zip', sums);
  assert.throws(() => updater.verifySha256(Buffer.from('other'), 'ClaudePet-1.2.0-app.zip', sums), (e) => e.code === 'checksum');
  assert.throws(() => updater.verifySha256(data, 'missing.zip', sums), (e) => e.code === 'checksum');
});

test('풀기: 필요한 파일이 있어야 하고, 폴더 밖이나 영어가 아닌 이름의 항목은 받지 않는다', (t) => {
  const dir = tempDir(t);
  const dest = path.join(dir, 'app-next');
  assert.equal(updater.extractApp(appZip(GOOD_FILES), dest), 4);
  assert.equal(fs.readFileSync(path.join(dest, 'pets', 'orange-pickle', 'pet.json'), 'utf8'), '{}');
  assert.throws(() => updater.extractApp(appZip({ 'main.js': '', 'package.json': '{}' }), dest), (e) => e.code === 'layout');
  assert.throws(() => updater.extractApp(appZip(Object.assign({ '../evil.js': 'x' }, GOOD_FILES)), dest), (e) => e.code === 'zip');
  assert.throws(() => updater.extractApp(appZip(Object.assign({ 'a/../../evil.js': 'x' }, GOOD_FILES)), dest), (e) => e.code === 'zip');
  assert.throws(() => updater.extractApp(appZip(Object.assign({ 'C:/evil.js': 'x' }, GOOD_FILES)), dest), (e) => e.code === 'zip');
});

test('스스로 바꾸기: release.json이 있는 배포판만 하고, 다시 시작할 때 폴더를 바꾸고 다음 시작 때 이전 판을 지운다', (t) => {
  const root = tempDir(t);
  const appDir = path.join(root, 'app');
  fs.mkdirSync(appDir);
  fs.writeFileSync(path.join(appDir, 'main.js'), '// old');
  assert.equal(updater.canSelfUpdate(appDir), false, '개발용 폴더(release.json 없음)는 스스로 바꾸지 않는다');
  fs.writeFileSync(path.join(appDir, 'release.json'), JSON.stringify({ channel: 'zip', version: '1.0.1' }));
  assert.equal(updater.canSelfUpdate(appDir), true);
  assert.equal(updater.hasPrepared(appDir), false);
  assert.throws(() => updater.swapAppDir(appDir), (e) => e.code === 'layout');
  updater.extractApp(appZip(GOOD_FILES), path.join(root, updater.NEXT_DIR));
  assert.equal(updater.hasPrepared(appDir), true);
  updater.swapAppDir(appDir);
  assert.equal(fs.readFileSync(path.join(appDir, 'main.js'), 'utf8'), '// new');
  assert.equal(fs.readFileSync(path.join(root, updater.OLD_DIR, 'main.js'), 'utf8'), '// old');
  assert.ok(!fs.existsSync(path.join(root, updater.NEXT_DIR)));
  assert.deepEqual(updater.cleanup(appDir), [updater.OLD_DIR]);
  assert.ok(!fs.existsSync(path.join(root, updater.OLD_DIR)));
  assert.equal(updater.readReleaseInfo(appDir).version, '1.2.0');
});

test('묶음 만들기 도구: 업데이트 묶음과 release.json을 만들고, updater.js를 배포판에 넣는다', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'tools', 'package.js'), 'utf8');
  assert.match(text, /'updater\.js'/);
  assert.match(text, /AIPet-\$\{app\.version\}-app\.zip/);
  assert.match(text, /config\.RELEASE_INFO_FILE/);
  assert.ok(updater.APP_ZIP_PATTERN.test('AIPet-1.2.0-app.zip'));
  assert.ok(updater.APP_ZIP_PATTERN.test('ClaudePet-1.2.0-app.zip'));   // 이름을 바꾸기 전 파일도 알아본다
});
