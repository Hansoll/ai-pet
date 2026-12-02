// 코덱스 세션 읽기 시험: 기록 폴더 감시(watcher.js), 상태 판정(sessions.js의 applyCodex), 세션 링크(claude-app.js).
// 기록 줄의 모양은 실제 코덱스(26.1120) 기록에서 본 것을 줄여 썼다.
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CodexWatcher, CodexIndexReader } = require('../watcher.js');
const { SessionTracker, describeCodexTool, setLanguage } = require('../sessions.js');
const claudeApp = require('../claude-app.js');

const ID = '01a22854-d474-7f20-ab13-cc749f8eb4bb';
const KEY = 'codex:' + ID;

// 시험마다 쓸 임시 폴더를 만든다
function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-pet-codex-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 정리 실패는 무시 */ } });
  return dir;
}

// 지금 날짜의 기록 폴더 (지역 시각 기준)
function todayDir(root) {
  const d = new Date();
  const p = (v) => String(v).padStart(2, '0');
  return path.join(root, String(d.getFullYear()), p(d.getMonth() + 1), p(d.getDate()));
}

// 기록 한 줄
function line(type, payload, at) {
  return JSON.stringify({ timestamp: new Date(at).toISOString(), type, payload }) + '\n';
}

test.beforeEach(() => setLanguage('ko'));

test('CodexWatcher: 오늘 폴더의 rollout 기록을 찾고, 세션 ID 앞에 codex:를 붙인다. 압축된 기록은 읽지 않는다', (t) => {
  const root = tempDir(t);
  const day = todayDir(root);
  fs.mkdirSync(day, { recursive: true });
  const file = path.join(day, `rollout-2026-11-30T10-00-00-${ID}.jsonl`);
  const now = Date.now();
  fs.writeFileSync(file, line('event_msg', { type: 'task_started' }, now - 1000));
  fs.writeFileSync(path.join(day, `rollout-2026-11-01T10-00-00-${ID.replace('01a2', '02b3')}.jsonl.zst`), 'zst');
  fs.writeFileSync(path.join(day, 'notes.jsonl'), '{}\n');
  const watcher = new CodexWatcher({ dir: root, prefix: 'codex:' });
  const first = watcher.poll(now);
  assert.deepEqual(first.map((r) => r.sessionId), [KEY]);
  assert.equal(first[0].replay, true, '방금 쓰인 기록은 끝부분을 되짚는다');
  fs.appendFileSync(file, line('event_msg', { type: 'task_complete' }, now));
  const next = watcher.poll(now + 1000);
  assert.deepEqual(next.map((r) => r.rec.payload.type), ['task_complete']);
});

test('CodexWatcher: 오래된 날짜 폴더의 기록도 주기적으로 훑어 찾는다 (예전 대화를 이어 쓴 경우)', (t) => {
  const root = tempDir(t);
  const old = path.join(root, '2025', '01', '02');
  fs.mkdirSync(old, { recursive: true });
  const file = path.join(old, `rollout-2025-01-02T10-00-00-${ID}.jsonl`);
  fs.writeFileSync(file, '');
  const now = Date.now();
  const watcher = new CodexWatcher({ dir: root, config: { CODEX_DEEP_SCAN_MS: 60000 } });
  assert.deepEqual(watcher.poll(now), []);
  fs.appendFileSync(file, line('event_msg', { type: 'task_started' }, now));
  assert.equal(watcher.poll(now + 1000).length, 1, '처음 훑을 때 찾은 파일은 계속 읽는다');
});

test('CodexIndexReader: 세션 제목 파일의 id와 thread_name을 읽는다', (t) => {
  const file = path.join(tempDir(t), 'session_index.jsonl');
  fs.writeFileSync(file, JSON.stringify({ id: ID.toUpperCase(), thread_name: '서버 점검', updated_at: 'x' }) + '\n{"id":"a"}\n');
  const reader = new CodexIndexReader({ file });
  assert.deepEqual(reader.poll(), [{ id: ID, name: '서버 점검' }]);
  fs.appendFileSync(file, JSON.stringify({ id: ID, thread_name: '이름 바꿈' }) + '\n');
  assert.deepEqual(reader.poll(), [{ id: ID, name: '이름 바꿈' }]);
});

test('applyCodex: 턴 시작 → 도구 → 완료를 Claude와 같은 상태로 바꾸고, 출처를 codex로 적는다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  tracker.applyCodex(KEY, { timestamp: new Date(now - 3000).toISOString(), type: 'session_meta', payload: { cwd: 'C:\\work\\shop' } }, { now });
  tracker.applyCodex(KEY, { timestamp: new Date(now - 2000).toISOString(), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, {
    timestamp: new Date(now - 1500).toISOString(), type: 'response_item',
    payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'npm test' }) },
  }, { now });
  let view = tracker.summary(now).primary;
  assert.equal(view.state, 'working');
  assert.equal(view.source, 'codex');
  assert.equal(view.detail, '실행: npm test');
  assert.equal(view.title, 'shop', '제목이 없으면 작업 폴더 이름');
  assert.ok(tracker.setTitle(KEY, '가게 점검'));
  tracker.applyCodex(KEY, { timestamp: new Date(now - 1000).toISOString(), type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1' } }, { now });
  tracker.applyCodex(KEY, { timestamp: new Date(now).toISOString(), type: 'event_msg', payload: { type: 'task_complete' } }, { now });
  view = tracker.summary(now).primary;
  assert.equal(view.state, 'done');
  assert.equal(view.title, '가게 점검');
  assert.deepEqual(tracker.drainNotifications().map((n) => n.kind), ['done']);
});

test('applyCodex: 답에 질문이 남은 채 턴이 끝나면 완료가 아니라 확인 필요다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  const at = (d) => new Date(now + d).toISOString();
  tracker.applyCodex(KEY, { timestamp: at(-3000), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, {
    timestamp: at(-2000), type: 'event_msg',
    payload: { type: 'item_completed', item: { type: 'AgentMessage', phase: 'final_answer', questions: [{ title: '어느 쪽?', options: ['A', 'B'] }] } },
  }, { now });
  tracker.applyCodex(KEY, { timestamp: at(-1000), type: 'event_msg', payload: { type: 'task_complete' } }, { now });
  const view = tracker.summary(now).primary;
  assert.equal(view.state, 'waiting');
  assert.equal(view.detail, '질문에 답해 주세요');
  // 사용자가 답하면 새 턴이 시작된다
  tracker.applyCodex(KEY, { timestamp: at(0), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  assert.equal(tracker.summary(now).primary.state, 'working');
});

test('applyCodex: 중단은 대기로, 오류는 오류로 끝낸다. 진행 중인 턴이 없으면 도구 줄로 상태를 바꾸지 않는다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  const at = (d) => new Date(now + d).toISOString();
  tracker.applyCodex(KEY, { timestamp: at(-5000), type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{}' } }, { now });
  assert.equal(tracker.summary(now).primary, null);
  tracker.applyCodex(KEY, { timestamp: at(-4000), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, { timestamp: at(-3000), type: 'event_msg', payload: { type: 'turn_aborted' } }, { now });
  assert.equal(tracker.summary(now).primary, null);
  tracker.applyCodex(KEY, { timestamp: at(-2000), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, { timestamp: at(-1000), type: 'event_msg', payload: { type: 'error', message: 'stream disconnected' } }, { now });
  const view = tracker.summary(now).primary;
  assert.equal(view.state, 'failed');
  assert.equal(view.detail, 'stream disconnected');
});

test('applyHook: 코덱스 훅의 승인 요청은 codex: 세션의 확인 필요가 되고, 도구 결과가 오면 작업 중으로 돌아간다', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  tracker.applyCodex(KEY, { timestamp: new Date(now - 3000).toISOString(), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyHook({ ts: now - 2000, event: 'PermissionRequest', session_id: ID.toUpperCase(), source: 'codex', tool_name: 'exec_command', tool_input: { cmd: 'rm -rf build' } }, { now });
  const view = tracker.summary(now).primary;
  assert.equal(view.id, KEY);
  assert.equal(view.state, 'waiting');
  assert.equal(view.detail, '승인 필요: 실행: rm -rf build');
  assert.equal(tracker.sessions.size, 1, 'Claude 세션을 따로 만들지 않는다');
  tracker.applyCodex(KEY, { timestamp: new Date(now - 1000).toISOString(), type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1' } }, { now });
  assert.equal(tracker.summary(now).primary.state, 'working');
});

test('describeCodexTool: 명령, 패치, 검색, MCP 도구를 짧게 설명한다', () => {
  assert.equal(describeCodexTool('exec_command', JSON.stringify({ cmd: ['pwsh', '-Command', 'npm run build'] })), '실행: npm run build');
  assert.equal(describeCodexTool('apply_patch', '*** Begin Patch\n*** Update File: src/app/main.ts\n@@'), '편집: main.ts');
  assert.equal(describeCodexTool('web_search', { query: 'electron tray' }), '웹 검색: electron tray');
  assert.equal(describeCodexTool('mcp__github__create_issue', '{}'), '도구: create_issue');
  assert.equal(describeCodexTool('exec', 'text(ALL_TOOLS)'), '실행: 명령');
});

test('claude-app: 코덱스 세션은 codex://threads/<ID> 링크로 열고, 형식이 이상하면 앱만 연다', () => {
  assert.equal(claudeApp.isCodexId(KEY), true);
  assert.equal(claudeApp.isCodexId(ID), false);
  assert.equal(claudeApp.codexLink(KEY), `codex://threads/${ID}`);
  assert.equal(claudeApp.codexLink('codex:../../x'), claudeApp.CODEX_APP_LINK);
});

// ── 사용량 (레딧 피드백 2026-12-02: 5시간 한도에 가까우면 미리 알림) ──
test('applyCodex: token_count의 5시간·1주일 창 사용량을 기억하고, 초기화 시각이 지나면 버린다', () => {
  const tracker = new SessionTracker();
  const now = Date.parse('2026-11-30T05:00:00.000Z');
  const resets = Math.floor(now / 1000) + 3600;
  const line = (ms, percent, windowMinutes) => ({
    timestamp: new Date(ms).toISOString(), type: 'event_msg',
    payload: { type: 'token_count', rate_limits: { limit_id: 'codex',
      primary: { used_percent: percent, window_minutes: windowMinutes, resets_at: resets },
      secondary: { used_percent: 3, window_minutes: 10080, resets_at: resets + 86400 } } },
  });
  assert.equal(tracker.codexUsageAt(now), null, '받기 전에는 null');
  tracker.applyCodex(KEY, line(now - 2000, 72.5, 300), { now });
  assert.deepEqual(tracker.codexUsageAt(now), { fiveHour: { percent: 72.5, resetsAt: resets * 1000 }, weekly: { percent: 3, resetsAt: (resets + 86400) * 1000 } });
  // 더 이른 기록(다른 세션의 옛 줄)은 덮어쓰지 않는다
  tracker.applyCodex(KEY, line(now - 5000, 10, 300), { now });
  assert.equal(tracker.codexUsageAt(now).fiveHour.percent, 72.5);
  // 5시간 창이 없는 기록은 무시한다
  tracker.applyCodex(KEY, line(now - 1000, 99, 60), { now });
  assert.equal(tracker.codexUsageAt(now).fiveHour.percent, 72.5);
  assert.equal(tracker.codexUsageAt(resets * 1000 + 1).fiveHour, null, '5시간 창의 초기화 시각이 지나면 그 창만 null');
  assert.equal(tracker.codexUsageAt(resets * 1000 + 1).weekly.percent, 3);
  assert.equal(tracker.codexUsageAt((resets + 86400) * 1000 + 1), null, '둘 다 지나면 null');
});

test('applyCodex: 완료 요약에 마지막 답의 마지막 줄을 싣는다 (답 줄 또는 task_complete의 last_agent_message)', () => {
  const tracker = new SessionTracker();
  const now = Date.now();
  const at = (d) => new Date(now + d).toISOString();
  tracker.applyCodex(KEY, { timestamp: at(-3000), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, { timestamp: at(-2000), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '고쳤습니다.\n시험은 돌리지 않았어요.' }] } }, { now });
  tracker.applyCodex(KEY, { timestamp: at(-1000), type: 'event_msg', payload: { type: 'task_complete' } }, { now });
  assert.equal(tracker.summary(now).primary.last, '시험은 돌리지 않았어요.');
  tracker.applyCodex(KEY, { timestamp: at(0), type: 'event_msg', payload: { type: 'task_started' } }, { now });
  tracker.applyCodex(KEY, { timestamp: at(500), type: 'event_msg', payload: { type: 'task_complete', last_agent_message: '끝났습니다.' } }, { now: now + 500 });
  assert.equal(tracker.summary(now + 500).primary.last, '끝났습니다.');
});
