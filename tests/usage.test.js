// 사용량 읽기(usage.js) 시험. 로그인 정보 읽기, 요청, 토큰 새로 고침을 가짜로 바꿔 끼워 흐름만 확인한다 (인터넷에 연결하지 않는다).
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ClaudeUsage, GeminiUsage, parseUsage, parseGeminiQuota, parseCredentials, parseGeminiCredentials, claudeCandidates } = require('../usage.js');

const NOW = Date.parse('2026-12-02T03:00:00.000Z');
const HOUR = 3600 * 1000;
const TOKEN = 'sk-ant-oat01-SECRET-TOKEN-VALUE';

// 로그인 정보 글
function creds(token, expiresAt) {
  return JSON.stringify({ claudeAiOauth: { accessToken: token, refreshToken: 'sk-ant-ort01-REFRESH', expiresAt, scopes: ['user:profile'] } });
}
const body = (percent) => ({ five_hour: { utilization: percent, resets_at: new Date(NOW + 2 * HOUR).toISOString() }, seven_day: { utilization: 10, resets_at: new Date(NOW + 72 * HOUR).toISOString() } });

// 가짜를 끼운 ClaudeUsage. files: 차례로 돌려줄 로그인 정보 글, responses: 차례로 돌려줄 응답
function make(o) {
  const calls = { requests: [], cli: 0, logs: [] };
  const files = (o.files || []).slice();
  const responses = (o.responses || []).slice();
  let clock = o.now || NOW;
  const usage = new ClaudeUsage({
    allowedHosts: ['api.anthropic.com'], timeoutMs: 1000, refreshMinMs: 30 * 60 * 1000, cliTimeoutMs: 1000, backoffMs: 15 * 60 * 1000,
    claudeDir: '/nowhere', log: (m) => calls.logs.push(m), now: () => clock,
    readText: async () => (files.length > 1 ? files.shift() : files[0]),
    request: async (token) => { calls.requests.push(token); return responses.length > 1 ? responses.shift() : responses[0]; },
    runCli: async () => { calls.cli++; return o.cliOk !== false; },
  });
  return { usage, calls, tick: (ms) => { clock += ms; } };
}

test('parseUsage: 5시간·1주일 창의 사용률과 초기화 시각을 꺼내고, 둘 다 없으면 null', () => {
  assert.deepEqual(parseUsage(body(41.5)), { fiveHour: { percent: 41.5, resetsAt: NOW + 2 * HOUR }, weekly: { percent: 10, resetsAt: NOW + 72 * HOUR } });
  assert.equal(parseUsage({ five_hour: null }), null);
  assert.equal(parseUsage({ five_hour: { utilization: null } }), null);
  assert.equal(parseUsage(null), null);
  assert.deepEqual(parseUsage({ seven_day: { utilization: 5, resets_at: null } }), { fiveHour: null, weekly: { percent: 5, resetsAt: null } });
  assert.equal(parseUsage({ five_hour: { utilization: 130, resets_at: 'x' } }).fiveHour.percent, 100, '100을 넘지 않는다');
});

test('parseCredentials: 정상, 만료(1분 여유), 로그아웃, 깨진 글을 구분한다', () => {
  assert.equal(parseCredentials(creds(TOKEN, NOW + HOUR), NOW).status, 'ok');
  assert.equal(parseCredentials(creds(TOKEN, NOW + 30 * 1000), NOW).status, 'expired');
  assert.equal(parseCredentials(JSON.stringify({ mcpOAuth: {} }), NOW).status, 'signedOut');
  assert.equal(parseCredentials('{깨짐', NOW).status, 'unreadable');
});

test('ClaudeUsage: 정상 토큰이면 한 번 묻고 값을 돌려주며, 토큰을 로그에 남기지 않는다', async () => {
  const { usage, calls } = make({ files: [creds(TOKEN, NOW + HOUR)], responses: [{ status: 200, body: body(82) }] });
  const v = await usage.poll();
  assert.deepEqual(v, { fetchedAt: NOW, stale: false, fiveHour: { percent: 82, resetsAt: NOW + 2 * HOUR }, weekly: { percent: 10, resetsAt: NOW + 72 * HOUR } });
  assert.deepEqual(calls.requests, [TOKEN]);
  assert.equal(calls.cli, 0);
  assert.ok(calls.logs.every((m) => !m.includes('SECRET') && !m.includes('REFRESH')), '로그에 토큰이 들어감');
});

test('ClaudeUsage: 토큰이 만료됐으면 Claude Code에 새로 고치게 하고 새 토큰으로 묻는다', async () => {
  const { usage, calls } = make({ files: [creds('old', NOW - HOUR), creds('new', NOW + 8 * HOUR)], responses: [{ status: 200, body: body(50) }] });
  const v = await usage.poll();
  assert.equal(calls.cli, 1);
  assert.deepEqual(calls.requests, ['new']);
  assert.equal(v.fiveHour.percent, 50);
  assert.equal(usage.status, 'ok');
});

test('ClaudeUsage: 새로 고쳐도 그대로면 마지막 값을 흐린 값(stale)으로 두고, 30분 안에는 다시 돌리지 않는다', async () => {
  const m = make({ files: [creds(TOKEN, NOW + HOUR)], responses: [{ status: 200, body: body(60) }] });
  await m.usage.poll();
  // 이제 파일의 토큰이 만료됐다
  m.usage.o.readText = async () => creds(TOKEN, NOW - 1);
  m.tick(10 * 60 * 1000);
  let v = await m.usage.poll();
  assert.equal(m.calls.cli, 1);
  assert.equal(v.fiveHour.percent, 60);
  assert.equal(v.stale, true);
  assert.equal(m.usage.status, 'expired');
  m.tick(10 * 60 * 1000);
  await m.usage.poll();
  assert.equal(m.calls.cli, 1, '30분 안에 다시 돌림');
  m.tick(25 * 60 * 1000);
  await m.usage.poll();
  assert.equal(m.calls.cli, 2);
  // 초기화 시각이 지난 창은 버리고, 모두 지나면 null
  m.tick(2 * HOUR);
  assert.equal(m.usage.view().fiveHour, null);
  assert.equal(m.usage.view().weekly.percent, 10);
  m.tick(72 * HOUR);
  assert.equal(m.usage.view(), null);
});

test('ClaudeUsage: 401이면 한 번 새로 고쳐 다시 묻고, 429면 정해 둔 시간 동안 묻지 않는다', async () => {
  const a = make({ files: [creds('a', NOW + HOUR), creds('b', NOW + 8 * HOUR)], responses: [{ status: 401 }, { status: 200, body: body(20) }] });
  const v = await a.usage.poll();
  assert.deepEqual(a.calls.requests, ['a', 'b']);
  assert.equal(v.fiveHour.percent, 20);

  const b = make({ files: [creds(TOKEN, NOW + HOUR)], responses: [{ status: 429, retryAfterMs: 0 }] });
  await b.usage.poll();
  assert.equal(b.usage.status, 'limited');
  b.tick(5 * 60 * 1000);
  await b.usage.poll();
  assert.equal(b.calls.requests.length, 1, '쉬는 동안 다시 물음');
  b.tick(11 * 60 * 1000);
  await b.usage.poll();
  assert.equal(b.calls.requests.length, 2);
});

test('ClaudeUsage: 로그인 정보가 없으면 묻지 않고 signedOut', async () => {
  const { usage, calls } = make({ files: [''], responses: [{ status: 200, body: body(1) }] });
  assert.equal(await usage.poll(), null);
  assert.equal(usage.status, 'signedOut');
  assert.equal(calls.requests.length, 0);
});

test('claudeCandidates: 윈도우는 .exe만, 맥은 흔한 설치 위치를 본다 (셸을 거치지 않게)', () => {
  const win = claudeCandidates('win32', 'C:\\Users\\u', { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' });
  assert.ok(win.length >= 2 && win.every((p) => p.endsWith('claude.exe')));
  const mac = claudeCandidates('darwin', '/Users/u', {});
  assert.ok(mac.includes('/opt/homebrew/bin/claude'));
});

// ── Gemini CLI ──────────────────────────────────────────────
const gcreds = (token, expiry) => JSON.stringify({ access_token: token, refresh_token: '1//REFRESH', token_type: 'Bearer', expiry_date: expiry });
const quota = { buckets: [
  { modelId: 'gemini-2.5-pro', remainingFraction: 0.25, resetTime: new Date(NOW + 5 * HOUR).toISOString(), tokenType: 'REQUESTS' },
  { modelId: 'gemini-3-pro-preview', remainingFraction: 0.9, resetTime: new Date(NOW + 5 * HOUR).toISOString() },
  { modelId: 'gemini-2.5-flash', remainingFraction: 0.6, resetTime: new Date(NOW + 6 * HOUR).toISOString() },
  { modelId: 'text-embedding', remainingFraction: 0 },
  { modelId: 'gemini-2.5-flash-lite' },
] };

function makeGemini(o) {
  const calls = { requests: [], logs: [] };
  const responses = (o.responses || []).slice();
  let clock = NOW;
  const usage = new GeminiUsage({
    allowedHosts: ['cloudcode-pa.googleapis.com'], timeoutMs: 1000, backoffMs: 15 * 60 * 1000, geminiDir: '/nowhere',
    env: o.env || {}, log: (m) => calls.logs.push(m), now: () => clock,
    readText: async () => o.file,
    request: async (token, opt) => { calls.requests.push({ token, path: opt.path, body: opt.body }); return responses.length > 1 ? responses.shift() : responses[0]; },
  });
  return { usage, calls, tick: (ms) => { clock += ms; } };
}

test('parseGeminiQuota: Pro와 Flash 묶음마다 가장 많이 쓴 모델의 값을 꺼낸다', () => {
  const q = parseGeminiQuota(quota);
  assert.deepEqual(q.pro, { percent: 75, resetsAt: NOW + 5 * HOUR });
  assert.equal(Math.round(q.flash.percent), 40);
  assert.equal(parseGeminiQuota({ buckets: [] }), null);
  assert.equal(parseGeminiQuota(null), null);
});

test('parseGeminiCredentials: 정상, 만료, 로그아웃, 깨진 글', () => {
  assert.equal(parseGeminiCredentials(gcreds('ya29.X', NOW + HOUR), NOW).status, 'ok');
  assert.equal(parseGeminiCredentials(gcreds('ya29.X', NOW - 1), NOW).status, 'expired');
  assert.equal(parseGeminiCredentials('{}', NOW).status, 'signedOut');
  assert.equal(parseGeminiCredentials('{깨짐', NOW).status, 'unreadable');
});

test('GeminiUsage: 프로젝트를 한 번 알아낸 뒤 남은 비율을 묻고, 토큰을 로그에 남기지 않는다', async () => {
  const m = makeGemini({ file: gcreds('ya29.SECRET', NOW + HOUR), responses: [{ status: 200, body: { cloudaicompanionProject: 'proj-1' } }, { status: 200, body: quota }] });
  const v = await m.usage.poll();
  assert.equal(v.pro.percent, 75);
  assert.deepEqual(m.calls.requests.map((r) => r.path), ['/v1internal:loadCodeAssist', '/v1internal:retrieveUserQuota']);
  assert.deepEqual(m.calls.requests[1].body, { project: 'proj-1' });
  await m.usage.poll();
  assert.equal(m.calls.requests.length, 3, '두 번째부터는 프로젝트를 다시 묻지 않음');
  assert.ok(m.calls.logs.every((x) => !x.includes('SECRET')));
});

test('GeminiUsage: 만료된 토큰이면 묻지 않고 expired, 프로젝트가 없으면 noProject, 환경 변수 프로젝트를 쓴다', async () => {
  const a = makeGemini({ file: gcreds('t', NOW - HOUR), responses: [{ status: 200, body: quota }] });
  assert.equal(await a.usage.poll(), null);
  assert.equal(a.usage.status, 'expired');
  assert.equal(a.calls.requests.length, 0);

  const b = makeGemini({ file: gcreds('t', NOW + HOUR), responses: [{ status: 200, body: { currentTier: { id: 'free-tier' } } }] });
  await b.usage.poll();
  assert.equal(b.usage.status, 'noProject');

  const c = makeGemini({ file: gcreds('t', NOW + HOUR), env: { GOOGLE_CLOUD_PROJECT: 'my-proj' }, responses: [{ status: 200, body: {} }, { status: 200, body: quota }] });
  await c.usage.poll();
  assert.equal(c.calls.requests[0].body.cloudaicompanionProject, 'my-proj');
  assert.deepEqual(c.calls.requests[1].body, { project: 'my-proj' });
  assert.equal(c.usage.status, 'ok');

  const d = makeGemini({ file: '', responses: [{ status: 200, body: quota }] });
  await d.usage.poll();
  assert.equal(d.usage.status, 'signedOut');
});
