// 사용량 읽기. Claude(5시간·1주일)와 Gemini CLI(모델별 하루)를 각 도구가 남긴 로그인 토큰으로 묻는다.
// 토큰은 저장·출력·기록하지 않고 부를 때마다 각 도구의 파일(맥 Claude는 키체인)에서 읽는다.
// 토큰을 펫이 직접 새로 받지 않는다. Claude는 "claude auth status"를 돌려 Claude Code가 고치게 하고,
// Gemini CLI는 만료되면 사용자가 Gemini CLI를 한 번 실행할 때까지 기다린다.
// 이 파일과 updater.js만 인터넷에 연결한다. 연결하는 곳은 config.USAGE_ALLOWED_HOSTS뿐이다.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { execFile } = require('child_process');

// ── 상수 ────────────────────────────────────────────────────
const CLAUDE_HOST = 'api.anthropic.com';
const CLAUDE_USAGE_PATH = '/api/oauth/usage';
const BETA_HEADER = 'oauth-2025-04-20';            // 사용량 API가 요구하는 베타 표시 (Claude Code와 같은 값)
const CLAUDE_CREDENTIALS_FILE = '.credentials.json';  // 윈도우·리눅스에서 Claude Code가 토큰을 두는 파일 (Claude 설정 폴더 안)
const KEYCHAIN_SERVICE = 'Claude Code-credentials';   // 맥에서 Claude Code가 토큰을 두는 키체인 항목
const CLAUDE_WINDOWS = { fiveHour: 'five_hour', weekly: 'seven_day' };   // 화면 이름 → 응답의 창 이름

// Gemini CLI (gemini-cli의 packages/core/src/code_assist/server.ts, setup.ts에서 확인. 공개 문서가 아니다)
const GEMINI_HOST = 'cloudcode-pa.googleapis.com';
const GEMINI_LOAD_PATH = '/v1internal:loadCodeAssist';      // 쓰는 프로젝트를 알아낸다
const GEMINI_QUOTA_PATH = '/v1internal:retrieveUserQuota';  // 모델별 남은 비율
const GEMINI_CREDENTIALS_FILE = 'oauth_creds.json';         // Gemini CLI가 로그인 토큰을 두는 파일 (.gemini 폴더 안)
const GEMINI_METADATA = { ideType: 'IDE_UNSPECIFIED', platform: 'PLATFORM_UNSPECIFIED', pluginType: 'GEMINI' };
const GEMINI_PROJECT_ENVS = ['GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT_ID'];

const ALL_HOSTS = [CLAUDE_HOST, GEMINI_HOST];
const MAX_BODY_BYTES = 256 * 1024;
const EXPIRY_MARGIN_MS = 60 * 1000;                 // 만료 1분 전부터 만료로 본다

// 0~100으로 자른 사용률. 숫자가 아니면 null
function clampPercent(value) {
  const n = Number(value);
  if (value == null || !Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

// ISO 글이나 초 단위 숫자를 ms로. 모르면 null
function toMs(value) {
  if (value == null || value === '') return null;
  const ms = typeof value === 'string' ? Date.parse(value) : Number(value) * 1000;
  return Number.isFinite(ms) ? ms : null;
}

// Claude 사용량 API 응답에서 5시간·1주일 창의 값을 꺼낸다. 둘 다 없으면 null
function parseUsage(body) {
  if (!body || typeof body !== 'object') return null;
  const out = {};
  for (const [name, key] of Object.entries(CLAUDE_WINDOWS)) {
    const w = body[key];
    const percent = w && typeof w === 'object' ? clampPercent(w.utilization) : null;
    out[name] = percent == null ? null : { percent, resetsAt: toMs(w.resets_at) };
  }
  return out.fiveHour || out.weekly ? out : null;
}

// Gemini 남은 비율 응답에서 모델 묶음(Pro, Flash)별로 가장 많이 쓴 값을 꺼낸다. 없으면 null
function parseGeminiQuota(body) {
  const buckets = body && Array.isArray(body.buckets) ? body.buckets : [];
  const out = { pro: null, flash: null };
  for (const b of buckets) {
    if (!b || typeof b !== 'object' || typeof b.modelId !== 'string') continue;
    const remaining = Number(b.remainingFraction);
    if (b.remainingFraction == null || !Number.isFinite(remaining)) continue;
    const id = b.modelId.toLowerCase();
    const group = id.includes('pro') ? 'pro' : id.includes('flash') ? 'flash' : null;
    if (!group) continue;
    const percent = clampPercent((1 - remaining) * 100);
    if (out[group] && out[group].percent >= percent) continue;
    out[group] = { percent, resetsAt: toMs(b.resetTime) };
  }
  return out.pro || out.flash ? out : null;
}

// Claude 로그인 정보(JSON 글)에서 토큰 상태를 뽑는다. 토큰 값은 이 결과 밖으로 나가지 않게 부르는 쪽이 바로 쓴다
function parseCredentials(text, now) {
  let o;
  try { o = JSON.parse(text).claudeAiOauth; } catch (_) { return { status: 'unreadable' }; }
  if (!o || typeof o.accessToken !== 'string' || !o.accessToken) return { status: 'signedOut' };
  const expiresAt = Number(o.expiresAt);
  if (Number.isFinite(expiresAt) && expiresAt <= now + EXPIRY_MARGIN_MS) return { status: 'expired', expiresAt };
  return { status: 'ok', token: o.accessToken, expiresAt: Number.isFinite(expiresAt) ? expiresAt : null };
}

// Gemini CLI 로그인 정보(oauth_creds.json)에서 토큰 상태를 뽑는다 (expiry_date는 ms)
function parseGeminiCredentials(text, now) {
  let o;
  try { o = JSON.parse(text); } catch (_) { return { status: 'unreadable' }; }
  if (!o || typeof o.access_token !== 'string' || !o.access_token) return { status: 'signedOut' };
  const expiresAt = Number(o.expiry_date);
  if (Number.isFinite(expiresAt) && expiresAt <= now + EXPIRY_MARGIN_MS) return { status: 'expired', expiresAt };
  return { status: 'ok', token: o.access_token, expiresAt: Number.isFinite(expiresAt) ? expiresAt : null };
}

// 프로그램을 돌려 표준 출력을 받는다 (셸을 거치지 않는다)
function run(file, args, timeoutMs) {
  return new Promise((resolve) => {
    try {
      execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout) => {
        resolve({ ok: !err, code: err ? (err.code || err.signal || 'error') : 0, stdout: String(stdout || '') });
      });
    } catch (e) {
      resolve({ ok: false, code: e.code || 'spawn', stdout: '' });
    }
  });
}

// 이 PC에서 claude 실행 파일 후보 (자동 실행처럼 PATH가 짧을 때를 대비해 흔한 설치 위치를 먼저 본다)
function claudeCandidates(platform, home, env) {
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
    return [
      path.join(home, '.local', 'bin', 'claude.exe'),                                            // 기본 설치
      path.join(appData, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'),   // npm 설치
    ];
  }
  return [
    path.join(home, '.local', 'bin', 'claude'),
    path.join(home, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude',
    '/usr/local/bin/claude',
  ];
}

// https로 JSON을 주고받는다. 허용 목록에 없는 호스트는 연결하지 않는다
// 결과: { status: 200 | 401 | 429 | 0 ..., body, retryAfterMs, error }
function requestJson(allowedHosts, opt) {
  return new Promise((resolve) => {
    if (!ALL_HOSTS.includes(opt.host) || !(allowedHosts || []).includes(opt.host)) { resolve({ status: 0, error: '허용하지 않는 호스트' }); return; }
    const payload = opt.body == null ? null : Buffer.from(JSON.stringify(opt.body), 'utf8');
    const headers = Object.assign({ Accept: 'application/json' }, opt.headers);
    if (payload) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = payload.length; }
    let req;
    try {
      req = https.request({ host: opt.host, path: opt.path, method: opt.method, timeout: opt.timeoutMs, headers }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => { size += c.length; if (size > MAX_BODY_BYTES) { req.destroy(new Error('응답이 너무 큼')); return; } chunks.push(c); });
        res.on('end', () => {
          let body = null;
          try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { body = null; }
          const retry = Number(res.headers['retry-after']);
          resolve({ status: res.statusCode || 0, body, retryAfterMs: Number.isFinite(retry) ? retry * 1000 : 0 });
        });
        res.on('error', (e) => resolve({ status: 0, error: e.message }));
      });
    } catch (e) {
      resolve({ status: 0, error: e.message });
      return;
    }
    req.on('timeout', () => req.destroy(new Error('응답 시간이 지남')));
    req.on('error', (e) => resolve({ status: 0, error: e.message }));
    req.end(payload || undefined);
  });
}

// 두 도구가 함께 쓰는 틀: 한 번에 하나만 묻기, 429 쉬기, 상태 기록, 지난 값 버리기
class UsageSource {
  // o: { name, windows, allowedHosts, timeoutMs, backoffMs, cliTimeoutMs, userAgent, log, platform?, home?, env?, now?, request?, readText? }
  constructor(o) {
    this.o = Object.assign({
      platform: process.platform, home: os.homedir(), env: process.env, now: () => Date.now(), log: () => {},
    }, o || {});
    this.last = null;           // 마지막으로 받은 값: { <창>: { percent, resetsAt } | null, fetchedAt }
    this.status = 'idle';       // idle | ok | expired | signedOut | unreadable | noCli | noProject | error | limited
    this.busy = false;
    this.blockedUntil = 0;      // 너무 잦은 요청(429)으로 쉬는 끝 시각
  }

  // 화면에 보낼 값. 창마다 초기화 시각이 지났으면 null, 모두 없으면 null
  view(now) {
    const t = Number.isFinite(now) ? now : this.o.now();
    const u = this.last;
    if (!u) return null;
    const out = { fetchedAt: u.fetchedAt, stale: this.status !== 'ok' };
    let any = false;
    for (const name of this.o.windows) {
      const w = u[name];
      out[name] = w && !(w.resetsAt != null && w.resetsAt <= t) ? { percent: w.percent, resetsAt: w.resetsAt } : null;
      if (out[name]) any = true;
    }
    return any ? out : null;
  }

  // 요청 한 번 (시험에서는 o.request로 바꿔 끼운다)
  _request(token, opt) {
    if (this.o.request) return this.o.request(token, opt);
    const headers = Object.assign({ Authorization: `Bearer ${token}`, 'User-Agent': this.o.userAgent || 'ai-pet' }, opt.headers);
    return requestJson(this.o.allowedHosts, Object.assign({ timeoutMs: this.o.timeoutMs }, opt, { headers }));
  }

  // 한 번 확인한다. 이미 확인 중이면 건너뛴다. 결과는 view()
  async poll() {
    if (this.busy) return this.view();
    this.busy = true;
    try {
      if (this.o.now() >= this.blockedUntil) await this._poll();
    } catch (e) {
      this._setStatus('error', e.message);
    } finally {
      this.busy = false;
    }
    return this.view();
  }

  // 429: 정해 둔 시간 동안 묻지 않는다
  _limited(r) {
    this.blockedUntil = this.o.now() + Math.max(r.retryAfterMs || 0, this.o.backoffMs);
    this._setStatus('limited');
  }

  // 받은 값을 기억한다
  _store(value) {
    this.last = Object.assign({}, value, { fetchedAt: this.o.now() });
    this._setStatus('ok');
  }

  // 상태가 바뀔 때만 로그를 남긴다 (토큰이나 응답 내용은 남기지 않는다)
  _setStatus(status, reason) {
    if (status !== this.status) this.o.log(`${this.o.name} 사용량 상태: ${status}${reason ? ` (${reason})` : ''}`);
    this.status = status;
  }
}

// Claude 5시간·1주일 사용량
class ClaudeUsage extends UsageSource {
  // o: UsageSource 값 + { refreshMinMs, claudeDir, runCli? }
  constructor(o) {
    super(Object.assign({ name: 'Claude', windows: Object.keys(CLAUDE_WINDOWS) }, o || {}));
    this.lastRefreshAt = 0;     // 마지막으로 claude auth status를 돌린 시각
  }

  // 로그인 정보 글을 읽는다. 윈도우·리눅스는 파일, 맥은 파일이 없으면 키체인
  async _readText() {
    if (this.o.readText) return this.o.readText();
    const file = path.join(this.o.claudeDir, CLAUDE_CREDENTIALS_FILE);
    try {
      return fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') { this.o.log(`Claude 로그인 파일 읽기 실패 (${e.code || '알 수 없음'})`); return null; }
    }
    if (this.o.platform !== 'darwin') return '';
    const r = await run('/usr/bin/security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], this.o.cliTimeoutMs);
    if (!r.ok) { this.o.log(`Claude 키체인 항목 읽기 실패 (${r.code})`); return ''; }
    return r.stdout.trim();
  }

  // 토큰 상태를 읽는다
  async _token() {
    const text = await this._readText();
    if (text == null) return { status: 'unreadable' };
    if (!text) return { status: 'signedOut' };
    return parseCredentials(text, this.o.now());
  }

  // Claude Code에 토큰을 새로 고치게 한다 (claude auth status). 너무 자주 돌리지 않는다
  async _refreshViaCli() {
    const now = this.o.now();
    if (now - this.lastRefreshAt < this.o.refreshMinMs) return false;
    this.lastRefreshAt = now;
    if (this.o.runCli) return this.o.runCli();
    const file = claudeCandidates(this.o.platform, this.o.home, this.o.env).find((p) => {
      try { return fs.statSync(p).isFile(); } catch (_) { return false; }
    });
    if (!file) { this.o.log('Claude Code 실행 파일을 찾지 못해 토큰을 새로 고치지 못함'); this._setStatus('noCli'); return false; }
    const r = await run(file, ['auth', 'status', '--json'], this.o.cliTimeoutMs);
    this.o.log(`claude auth status 실행 ${r.ok ? '끝' : `실패 (${r.code})`}`);
    return r.ok;
  }

  _ask(token) {
    return this._request(token, { host: CLAUDE_HOST, path: CLAUDE_USAGE_PATH, method: 'GET', headers: { 'anthropic-beta': BETA_HEADER } });
  }

  async _poll() {
    let t = await this._token();
    // 만료됐으면 Claude Code에 새로 고치게 하고 다시 읽는다
    if (t.status === 'expired' && await this._refreshViaCli()) t = await this._token();
    if (t.status !== 'ok') { if (this.status !== 'noCli' || t.status !== 'expired') this._setStatus(t.status); return; }
    let r = await this._ask(t.token);
    if (r.status === 401) {
      // 파일의 만료 시각보다 먼저 풀린 토큰: 한 번만 새로 고쳐 다시 부른다
      if (await this._refreshViaCli()) {
        const again = await this._token();
        if (again.status === 'ok' && again.token !== t.token) r = await this._ask(again.token);
      }
      if (r.status === 401) { this._setStatus('expired'); return; }
    }
    if (r.status === 429) { this._limited(r); return; }
    if (r.status !== 200) { this._setStatus('error', r.error ? r.error : `HTTP ${r.status}`); return; }
    const value = parseUsage(r.body);
    if (!value) { this._setStatus('error', '응답에 사용량이 없음'); return; }
    this._store(value);
  }
}

// Gemini CLI 모델별 하루 사용량 (Pro, Flash)
class GeminiUsage extends UsageSource {
  // o: UsageSource 값 + { geminiDir }
  constructor(o) {
    super(Object.assign({ name: 'Gemini', windows: ['pro', 'flash'] }, o || {}));
    this.project = null;        // loadCodeAssist로 알아낸 프로젝트 (토큰이 바뀌어도 같은 계정이면 같다. 401·403이면 다시 묻는다)
  }

  // 로그인 정보 글을 읽는다. 파일이 없으면 '' (Gemini CLI가 키체인에 두는 설정이면 여기서는 못 읽는다)
  async _readText() {
    if (this.o.readText) return this.o.readText();
    try {
      return fs.readFileSync(path.join(this.o.geminiDir, GEMINI_CREDENTIALS_FILE), 'utf8');
    } catch (e) {
      if (e.code === 'ENOENT') return '';
      this.o.log(`Gemini 로그인 파일 읽기 실패 (${e.code || '알 수 없음'})`);
      return null;
    }
  }

  // 환경 변수에 적힌 프로젝트 (Gemini CLI와 같은 순서)
  _envProject() {
    for (const key of GEMINI_PROJECT_ENVS) {
      const v = this.o.env[key];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return undefined;
  }

  async _poll() {
    const text = await this._readText();
    const t = text == null ? { status: 'unreadable' } : !text ? { status: 'signedOut' } : parseGeminiCredentials(text, this.o.now());
    if (t.status !== 'ok') { this._setStatus(t.status); return; }
    if (!this.project) {
      const envProject = this._envProject();
      const r = await this._request(t.token, {
        host: GEMINI_HOST, path: GEMINI_LOAD_PATH, method: 'POST',
        body: { cloudaicompanionProject: envProject, metadata: Object.assign({ duetProject: envProject }, GEMINI_METADATA) },
      });
      if (r.status === 401) { this._setStatus('expired'); return; }
      if (r.status === 429) { this._limited(r); return; }
      if (r.status !== 200) { this._setStatus('error', r.error ? r.error : `HTTP ${r.status} (loadCodeAssist)`); return; }
      const found = r.body && typeof r.body.cloudaicompanionProject === 'string' && r.body.cloudaicompanionProject ? r.body.cloudaicompanionProject : envProject;
      if (!found) { this._setStatus('noProject'); return; }
      this.project = found;
    }
    const r = await this._request(t.token, { host: GEMINI_HOST, path: GEMINI_QUOTA_PATH, method: 'POST', body: { project: this.project } });
    if (r.status === 401 || r.status === 403) { this.project = null; this._setStatus(r.status === 401 ? 'expired' : 'error', `HTTP ${r.status}`); return; }
    if (r.status === 429) { this._limited(r); return; }
    if (r.status !== 200) { this._setStatus('error', r.error ? r.error : `HTTP ${r.status}`); return; }
    const value = parseGeminiQuota(r.body);
    if (!value) { this._setStatus('error', '응답에 모델별 사용량이 없음'); return; }
    this._store(value);
  }
}

module.exports = {
  ClaudeUsage, GeminiUsage, parseUsage, parseGeminiQuota, parseCredentials, parseGeminiCredentials, claudeCandidates,
  CLAUDE_HOST, GEMINI_HOST,
};
