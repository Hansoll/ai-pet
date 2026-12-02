// Gemini CLI 연결 시험: 기록 폴더 감시(watcher.js), 상태 판정(sessions.js의 applyGemini), 훅 등록(install-hooks.js).
// 기록 줄의 모양은 gemini-cli 소스(chatRecordingService.ts, chatRecordingTypes.ts)를 보고 줄여 썼다. 이 PC에는 Gemini CLI가 없어 실제 기록으로는 확인하지 못했다.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { GeminiWatcher } = require('../watcher.js');
const { SessionTracker, describeGeminiTool, setLanguage } = require('../sessions.js');
const hooks = require('../install-hooks.js');
const claudeApp = require('../claude-app.js');

const ID = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
const KEY = 'gemini:' + ID;
const HOOK_SCRIPT = path.join(__dirname, '..', 'hook-event.js');

// 시험마다 쓸 임시 폴더를 만든다
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-pet-gemini-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 정리 실패는 무시 */ } });
  return dir;
}

// 기록 한 줄
function line(record) {
  return JSON.stringify(record) + '\n';
}

// 시각 문자열
function at(now, d) {
  return new Date(now + d).toISOString();
}

test.beforeEach(() => setLanguage('ko'));

test('GeminiWatcher: 첫 줄의 sessionId로 세션을 찾고, 보조 에이전트 폴더와 다른 파일은 읽지 않는다', (t) => {
  const root = tempDir(t);
  const chats = path.join(root, 'my-project', 'chats');
  fs.mkdirSync(path.join(chats, ID), { recursive: true });
  const now = Date.now();
  const file = path.join(chats, 'session-2026-11-30T10-15-a1b2c3d4.jsonl');
  fs.writeFileSync(file, line({ sessionId: ID, projectHash: 'h', startTime: at(now, -2000), lastUpdated: at(now, -2000), kind: 'main' })
    + line({ id: 'm1', timestamp: at(now, -1000), type: 'user', content: [{ text: '로그인 고쳐 줘' }] }));
  fs.writeFileSync(path.join(chats, ID, 'sub.jsonl'), line({ sessionId: 'sub-agent-1', kind: 'subagent' }));
  fs.writeFileSync(path.join(chats, 'notes.json'), '{}');
  const watcher = new GeminiWatcher({ dir: root, prefix: 'gemini:' });
  const first = watcher.poll(now);
  assert.deepEqual(first.map((r) => r.sessionId), [KEY, KEY]);
  fs.appendFileSync(file, line({ id: 'm2', timestamp: at(now, 0), type: 'gemini', content: '' }));
  assert.equal(watcher.poll(now + 1000).length, 1);
});

test('GeminiWatcher: 첫 줄이 아직 다 쓰이지 않은 파일은 다음에 다시 본다', (t) => {
  const root = tempDir(t);
  const chats = path.join(root, 'p', 'chats');
  fs.mkdirSync(chats, { recursive: true });
  const file = path.join(chats, 'session-x.jsonl');
  fs.writeFileSync(file, '{"sessionId":"' + ID);
  const now = Date.now();
  const watcher = new GeminiWatcher({ dir: root, config: { FULL_SCAN_MS: 0 } });
  assert.deepEqual(watcher.poll(now), []);
  fs.appendFileSync(file, '"}\n' + line({ id: 'm1', timestamp: at(now, 0), type: 'user', content: 'hi' }));
  assert.ok(watcher.poll(now + 10).some((r) => r.sessionId === KEY));
});

test('applyGemini: 요청 → 도구 → 답을 Claude와 같은 상태로 바꾸고, 훅이 없어도 잠시 뒤 완료로 본다', () => {
  const tracker = new SessionTracker({ config: { END_GRACE_MS: 5000 } });
  const now = Date.now();
  tracker.applyGemini(KEY, { sessionId: ID, projectHash: 'h', startTime: at(now, -9000) }, { now });
  tracker.applyGemini(KEY, { id: 'm1', timestamp: at(now, -8000), type: 'user', content: [{ text: '로그인 버그 고쳐 줘' }] }, { now });
  tracker.applyGemini(KEY, {
    id: 'm2', timestamp: at(now, -7000), type: 'gemini', content: '',
    toolCalls: [{ id: 't1', name: 'run_shell_command', args: { command: 'npm test' }, status: 'executing', timestamp: at(now, -7000) }],
  }, { now });
  let view = tracker.summary(now).primary;
  assert.equal(view.source, 'gemini');
  assert.equal(view.state, 'working');
  assert.equal(view.detail, '실행: npm test');
  assert.equal(view.title, '로그인 버그 고쳐 줘');
  tracker.applyGemini(KEY, { $set: { summary: '로그인 버그 수정' } }, { now });
  tracker.applyGemini(KEY, { id: 'm3', timestamp: at(now, -6000), type: 'gemini', content: [{ text: '고쳤습니다.' }] }, { now });
  tracker.tick(now - 3000);
  assert.equal(tracker.summary(now).primary.state, 'working', '답 바로 뒤에는 아직 기다린다');
  tracker.tick(now);
  view = tracker.summary(now).primary;
  assert.equal(view.state, 'done');
  assert.equal(view.title, '로그인 버그 수정');
});

test('applyGemini: 훅의 승인 알림은 확인 필요가 되고, 도구 결과가 붙으면 작업 중으로, AfterAgent면 바로 완료가 된다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  tracker.applyGemini(KEY, { id: 'm1', timestamp: at(now, -5000), type: 'user', content: 'deploy' }, { now });
  tracker.applyHook({ ts: now - 4000, event: 'Notification', session_id: ID, source: 'gemini', notification_type: 'ToolPermission', message: 'Allow run_shell_command?' }, { now });
  let view = tracker.summary(now).primary;
  assert.equal(view.id, KEY);
  assert.equal(view.state, 'waiting');
  assert.equal(view.detail, 'Allow run_shell_command?');
  // 상태만 바뀐 고침 줄로는 풀리지 않고, 결과가 붙어야 풀린다
  tracker.applyGemini(KEY, { $patch: { id: 'm2', toolCalls: [{ id: 't1', status: 'awaiting_approval' }] } }, { now });
  assert.equal(tracker.summary(now).primary.state, 'waiting');
  tracker.applyGemini(KEY, { $patch: { id: 'm2', toolCalls: [{ id: 't1', status: 'success', result: [{ text: 'ok' }] }] } }, { now });
  assert.equal(tracker.summary(now).primary.state, 'working');
  tracker.applyHook({ ts: now - 1000, event: 'AfterAgent', session_id: ID, source: 'gemini' }, { now });
  view = tracker.summary(now).primary;
  assert.equal(view.state, 'done');
  assert.deepEqual(tracker.drainNotifications().map((n) => n.kind), ['waiting', 'done']);
  tracker.applyHook({ ts: now, event: 'SessionEnd', session_id: ID, source: 'gemini' }, { now });
  assert.equal(tracker.sessions.size, 0);
});

test('applyGemini: 오류 메시지는 오류로 끝내고, 진행 중인 턴이 없으면 답 줄로 상태를 바꾸지 않는다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  tracker.applyGemini(KEY, { id: 'm0', timestamp: at(now, -3000), type: 'gemini', content: '예전 답' }, { now });
  assert.equal(tracker.summary(now).primary, null);
  tracker.applyGemini(KEY, { id: 'm1', timestamp: at(now, -2000), type: 'user', content: 'go' }, { now });
  tracker.applyGemini(KEY, { id: 'm2', timestamp: at(now, -1000), type: 'error', content: 'Quota exceeded' }, { now });
  const view = tracker.summary(now).primary;
  assert.equal(view.state, 'failed');
  assert.equal(view.detail, 'Quota exceeded');
});

test('describeGeminiTool: Gemini CLI 도구 이름을 짧게 설명한다', () => {
  assert.equal(describeGeminiTool('replace', { file_path: '/src/app/login.ts' }), '편집: login.ts');
  assert.equal(describeGeminiTool('write_file', { file_path: 'C:\\work\\a.md' }), '작성: a.md');
  assert.equal(describeGeminiTool('read_file', { absolute_path: '/x/readme.md' }), '읽기: readme.md');
  assert.equal(describeGeminiTool('google_web_search', { query: 'electron tray' }), '웹 검색: electron tray');
  assert.equal(describeGeminiTool('mcp_github_create_issue', {}), '도구: create_issue');
});

test('Gemini 훅: Gemini CLI를 쓰는 PC에만 등록하고, 다른 훅과 설정은 그대로 두고, 끌 때 우리 것만 지운다', (t) => {
  const dir = tempDir(t);
  const geminiHome = path.join(dir, '.gemini');
  fs.mkdirSync(path.join(geminiHome, 'antigravity'), { recursive: true });
  const file = path.join(geminiHome, 'settings.json');
  const launcherFile = path.join(dir, '.claude-pet', process.platform === 'win32' ? 'gemini-hook.cmd' : 'gemini-hook.sh');
  const handler = hooks.buildHandler(process.execPath, HOOK_SCRIPT);
  handler.args.push('--gemini');
  const opts = { handler, file, launcherFile, geminiHome };
  // Antigravity만 쓰는 PC(설정 파일과 tmp가 없음)는 건드리지 않는다
  assert.equal(hooks.ensureGeminiHooks(opts).skipped, true);
  assert.ok(!fs.existsSync(file) && !fs.existsSync(launcherFile));
  const other = { name: 'policy', type: 'command', command: 'node policy.js', timeout: 5000 };
  fs.writeFileSync(file, JSON.stringify({ theme: 'Dracula', hooks: { BeforeTool: [{ matcher: 'write_file', hooks: [other] }] } }));
  const first = hooks.ensureGeminiHooks(opts);
  assert.equal(first.changed, true);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.theme, 'Dracula');
  assert.deepEqual(saved.hooks.BeforeTool, [{ matcher: 'write_file', hooks: [other] }]);
  assert.deepEqual(Object.keys(saved.hooks).sort(), ['AfterAgent', 'BeforeTool', 'Notification', 'SessionEnd']);
  const ours = saved.hooks.AfterAgent[0].hooks[0];
  assert.equal(ours.timeout, 10000, 'Gemini CLI의 시간 한도는 밀리초');
  assert.equal(ours.name, 'claude-pet');
  assert.equal(hooks.geminiInstalledCount(file), 3);
  assert.equal(hooks.ensureGeminiHooks(opts).changed, false);
  assert.equal(hooks.removeGeminiHooks(file), 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).hooks, { BeforeTool: [{ matcher: 'write_file', hooks: [other] }] });
});

test('Gemini 훅 명령: 윈도우는 PowerShell의 & 연산자로, 맥은 작은따옴표로 부르고, 실행 파일은 아무것도 출력하지 않는다', () => {
  assert.equal(hooks.geminiCommandFor(String.raw`C:\Users\O'Neil\.claude-pet\gemini-hook.cmd`, 'win32'), String.raw`& 'C:\Users\O''Neil\.claude-pet\gemini-hook.cmd'`);
  assert.equal(hooks.geminiCommandFor('/Users/a b/.claude-pet/gemini-hook.sh', 'darwin'), "'/Users/a b/.claude-pet/gemini-hook.sh'");
  const win = hooks.codexLauncherText({ command: String.raw`C:\Users\me\ClaudePet.exe`, args: ['--claude-pet-hook', '--gemini'] }, 'win32', String.raw`C:\Users\me`, true);
  assert.ok(win.includes('"%USERPROFILE%\\ClaudePet.exe" "--claude-pet-hook" "--gemini" >nul 2>&1'));
  assert.ok(hooks.isOurGeminiHandler(hooks.buildGeminiHandler(String.raw`C:\Users\me\.claude-pet\gemini-hook.cmd`, 'win32')));
  assert.ok(!hooks.isOurCodexHandler(hooks.buildGeminiHandler(String.raw`C:\Users\me\.claude-pet\gemini-hook.cmd`, 'win32')));
});

test('Gemini 훅 실행: Gemini CLI처럼 PowerShell -Command로 부르면 이벤트를 기록하고 출력은 비어 있다 (윈도우만)', { skip: process.platform !== 'win32' }, (t) => {
  const home = tempDir(t);
  const launcher = path.join(home, '.claude-pet', 'gemini-hook.cmd');
  const handler = hooks.buildHandler(process.execPath, HOOK_SCRIPT);
  handler.args.push('--gemini');
  fs.mkdirSync(path.dirname(launcher), { recursive: true });
  fs.writeFileSync(launcher, hooks.codexLauncherText(handler, 'win32', home, true));
  // gemini-cli의 hookRunner.ts와 같은 방식: 셸 없이 powershell을 띄우고 명령 뒤에 종료 코드 전달을 붙인다
  const command = hooks.geminiCommandFor(launcher, 'win32') + '; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }';
  const input = JSON.stringify({ session_id: ID, transcript_path: 'x', cwd: home, hook_event_name: 'AfterAgent', timestamp: new Date().toISOString(), prompt: 'p', prompt_response: 'r' });
  const env = Object.assign({}, process.env, { USERPROFILE: home, HOME: home });
  const run = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { input, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '', '출력이 있으면 Gemini CLI가 시스템 메시지로 띄운다');
  assert.equal(run.stderr, '');
  const ev = JSON.parse(fs.readFileSync(path.join(home, '.claude-pet', 'events.jsonl'), 'utf8').trim());
  assert.equal(ev.event, 'AfterAgent');
  assert.equal(ev.source, 'gemini');
});

test('claude-app: Gemini 세션은 Claude 세션이 아니고, 여는 링크가 없다', () => {
  assert.equal(claudeApp.isGeminiId(KEY), true);
  assert.equal(claudeApp.isExternalId(KEY), true);
  assert.equal(claudeApp.isExternalId('codex:' + ID), true);
  assert.equal(claudeApp.isExternalId(ID), false);
});

test('설정: GEMINI_CLI_HOME이 있으면 그 아래 .gemini를 쓰고, 없으면 홈 폴더 아래 .gemini를 쓴다', () => {
  const show = 'const c = require("./config.js"); console.log(JSON.stringify([c.GEMINI_HOME, c.GEMINI_TMP_DIR, c.GEMINI_SETTINGS_FILE]));';
  const run = (extra) => {
    const env = Object.assign({}, process.env, extra);
    if (!extra.GEMINI_CLI_HOME) delete env.GEMINI_CLI_HOME;
    const r = spawnSync(process.execPath, ['-e', show], { cwd: path.join(__dirname, '..'), env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const custom = path.join(os.tmpdir(), 'gemini-home-test');
  assert.deepEqual(run({ GEMINI_CLI_HOME: custom }), [
    path.join(custom, '.gemini'), path.join(custom, '.gemini', 'tmp'), path.join(custom, '.gemini', 'settings.json'),
  ]);
  assert.equal(run({})[0], path.join(os.homedir(), '.gemini'));
});

test('applyGemini: 완료 요약에 마지막 답의 마지막 줄을 싣는다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  tracker.applyGemini(KEY, { id: 'm1', timestamp: at(now, -5000), type: 'user', content: '고쳐 줘' }, { now });
  tracker.applyGemini(KEY, { id: 'm2', timestamp: at(now, -4000), type: 'gemini', content: [{ text: '고쳤습니다.\n\n배포할까요?' }] }, { now });
  tracker.applyHook({ ts: now - 3000, event: 'AfterAgent', session_id: ID, source: 'gemini' }, { now });
  const view = tracker.summary(now).primary;
  assert.equal(view.state, 'done');
  assert.equal(view.last, '배포할까요?');
});
