// 세션 기록 파일(jsonl)과 훅 이벤트 파일을 "새로 추가된 줄만" 이어 읽는 모듈.
'use strict';

const fs = require('fs');
const path = require('path');

// ── 기본값 (config.js 값으로 덮어쓸 수 있다) ────────────────
const DEFAULTS = {
  FULL_SCAN_MS: 5000,
  ACTIVE_FILE_WINDOW_MS: 6 * 60 * 60 * 1000,
  STARTUP_REPLAY_WINDOW_MS: 15 * 60 * 1000,
  STARTUP_TAIL_BYTES: 512 * 1024,
  MAX_READ_BYTES_PER_POLL: 8 * 1024 * 1024,
  MAX_LINE_BYTES: 16 * 1024 * 1024,
  CODEX_RECENT_DAYS: 3,
  CODEX_DEEP_SCAN_MS: 60 * 1000,
  CODEX_INDEX_TAIL_BYTES: 256 * 1024,
};
// 코덱스 기록 파일 이름: rollout-<시각>-<세션 ID>.jsonl (오래된 기록은 .jsonl.zst로 압축되므로 읽지 않는다)
const CODEX_FILE_PATTERN = /^rollout-.+-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;
const DAY_MS = 24 * 60 * 60 * 1000;
// Gemini CLI 기록 파일 이름: session-<시각>-<짧은 ID>.jsonl (보조 에이전트 기록은 chats 아래 하위 폴더라 보지 않는다)
const GEMINI_FILE_PATTERN = /^session-.+\.jsonl$/;
const GEMINI_HEAD_BYTES = 64 * 1024;          // 첫 줄(세션 정보)을 찾을 때 읽는 앞부분 크기
const SESSION_ID_PATTERN = /^[0-9A-Za-z][0-9A-Za-z_-]{5,99}$/;
const TRANSCRIPT_EXT = '.jsonl';
const MAX_LOGGED_PARSE_FAILURES = 5;
const NEWLINE = 0x0a;

// 파일 하나를 끝에서부터 이어 읽는다
class TailReader {
  // opts: { offset, skipPartial, maxReadBytes, maxLineBytes }
  constructor(file, opts) {
    const o = opts || {};
    this.file = file;
    this.offset = Number.isFinite(o.offset) ? o.offset : 0;
    this.skipPartial = !!o.skipPartial;      // 중간부터 읽기 시작했으면 첫 조각 줄은 버린다
    this.maxReadBytes = o.maxReadBytes || DEFAULTS.MAX_READ_BYTES_PER_POLL;
    this.maxLineBytes = o.maxLineBytes || DEFAULTS.MAX_LINE_BYTES;
    this.leftover = Buffer.alloc(0);         // 줄바꿈이 아직 오지 않은 끝 조각
    this.dropping = false;                   // 너무 긴 줄을 버리는 중인지
    this.droppedLines = 0;
    this.missing = false;
    this.mtimeMs = 0;
  }

  // 새로 완성된 줄들을 문자열 배열로 돌려준다
  readLines() {
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch (e) {
      if (e.code === 'ENOENT') { this.missing = true; return []; }
      throw new Error(`파일 상태 확인 실패 (${this.file}): ${e.message}`);
    }
    this.missing = false;
    this.mtimeMs = stat.mtimeMs;
    if (stat.size < this.offset) {
      // 파일이 다시 쓰여 짧아졌다. 처음부터 다시 읽는다
      this.offset = 0;
      this.leftover = Buffer.alloc(0);
      this.skipPartial = false;
      this.dropping = false;
    }
    if (stat.size === this.offset) return [];

    const want = Math.min(stat.size - this.offset, this.maxReadBytes);
    const buf = Buffer.allocUnsafe(want);
    let fd = null;
    let got = 0;
    try {
      fd = fs.openSync(this.file, 'r');
      got = fs.readSync(fd, buf, 0, want, this.offset);
    } catch (e) {
      throw new Error(`파일 읽기 실패 (${this.file}, 위치 ${this.offset}): ${e.message}`);
    } finally {
      if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* 닫기 실패는 무시 */ } }
    }
    if (got <= 0) return [];
    this.offset += got;

    const chunk = buf.subarray(0, got);
    const data = this.leftover.length ? Buffer.concat([this.leftover, chunk]) : chunk;
    const lines = [];
    let start = 0;
    for (;;) {
      const nl = data.indexOf(NEWLINE, start);
      if (nl === -1) break;
      if (this.skipPartial || this.dropping) {
        this.skipPartial = false;
        this.dropping = false;
      } else if (nl > start) {
        lines.push(data.toString('utf8', start, nl));
      }
      start = nl + 1;
    }
    let rest = data.subarray(start);
    if (this.skipPartial || this.dropping) {
      rest = Buffer.alloc(0);                // 버리는 줄의 끝(줄바꿈)이 아직 안 왔다
    } else if (rest.length > this.maxLineBytes) {
      rest = Buffer.alloc(0);
      this.dropping = true;
      this.droppedLines++;
    }
    this.leftover = Buffer.from(rest);       // 큰 버퍼를 붙잡지 않도록 복사
    return lines;
  }
}

// Claude 세션 기록 폴더를 감시한다
class TranscriptWatcher {
  // opts: { dir, config, log }
  constructor(opts) {
    const o = opts || {};
    this.dir = o.dir;
    this.cfg = Object.assign({}, DEFAULTS, o.config || {});
    this.log = typeof o.log === 'function' ? o.log : () => {};
    this.files = new Map();
    this.started = false;
    this.lastFullScan = 0;
    this.parseFailures = 0;
  }

  // 새 기록을 모아 돌려준다: [{ sessionId, rec, replay }]
  poll(now) {
    if (!this.started || now - this.lastFullScan >= this.cfg.FULL_SCAN_MS) {
      this._fullScan(now);
      this.lastFullScan = now;
    }
    const out = [];
    for (const [file, info] of Array.from(this.files.entries())) {
      let lines;
      try {
        lines = info.reader.readLines();
      } catch (e) {
        this.log(e.message);
        continue;
      }
      if (info.reader.missing) { this.files.delete(file); continue; }
      const replay = info.replaying;
      info.replaying = false;                // 되짚기는 첫 읽기 한 번뿐
      for (const line of lines) {
        let rec;
        try {
          rec = JSON.parse(line);
        } catch (e) {
          this.parseFailures++;
          if (this.parseFailures <= MAX_LOGGED_PARSE_FAILURES) {
            this.log(`기록 줄 해석 실패 (${path.basename(file)}, 길이 ${line.length}): ${e.message}`);
          }
          continue;
        }
        out.push({ sessionId: info.sessionId, rec, replay });
      }
    }
    this.started = true;
    return out;
  }

  // 기록 폴더 전체를 훑어 새 파일을 추적 목록에 넣고, 오래된 파일은 뺀다
  _fullScan(now) {
    for (const [file, info] of Array.from(this.files.entries())) {
      if (info.reader.mtimeMs && now - info.reader.mtimeMs > this.cfg.ACTIVE_FILE_WINDOW_MS) this.files.delete(file);
    }
    let projectDirs;
    try {
      projectDirs = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch (e) {
      if (e.code !== 'ENOENT') this.log(`기록 폴더 읽기 실패 (${this.dir}): ${e.message}`);
      return;
    }
    for (const d of projectDirs) {
      if (!d.isDirectory()) continue;
      this._scanDir(path.join(this.dir, d.name), now, (name) => name.endsWith(TRANSCRIPT_EXT));
    }
  }

  // 파일 하나를 추적 목록에 넣는다
  _track(file, stat, now) {
    const sessionId = this._sessionIdFor(file);
    if (!sessionId) return;                  // 세션 ID를 아직 알 수 없는 파일은 다음에 훑을 때 다시 본다
    let offset;
    let replaying;
    if (!this.started) {
      if (now - stat.mtimeMs <= this.cfg.STARTUP_REPLAY_WINDOW_MS) {
        // 방금까지 쓰이던 기록: 끝부분을 되짚어 현재 상태를 복원한다
        offset = Math.max(0, stat.size - this.cfg.STARTUP_TAIL_BYTES);
        replaying = true;
      } else {
        // 한동안 조용했던 기록: 앞으로 추가되는 줄만 본다
        offset = stat.size;
        replaying = false;
      }
    } else {
      // 실행 중에 새로 보인 기록: 끝부분부터 읽되, 지난 사건은 상태 판정 쪽에서 알림을 거른다
      offset = Math.max(0, stat.size - this.cfg.STARTUP_TAIL_BYTES);
      replaying = false;
    }
    const reader = new TailReader(file, {
      offset,
      skipPartial: offset > 0 && offset < stat.size,
      maxReadBytes: this.cfg.MAX_READ_BYTES_PER_POLL,
      maxLineBytes: this.cfg.MAX_LINE_BYTES,
    });
    reader.mtimeMs = stat.mtimeMs;
    this.files.set(file, { reader, sessionId, replaying });
  }

  // 기록 파일의 세션 ID (Claude는 파일 이름 그대로)
  _sessionIdFor(file) {
    return path.basename(file, TRANSCRIPT_EXT);
  }

  // 폴더 하나의 기록 파일을 추적 목록에 넣는다. accept(이름)이 거짓인 파일은 건너뛴다
  _scanDir(dir, now, accept) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      if (e.code !== 'ENOENT') this.log(`기록 폴더 읽기 실패 (${dir}): ${e.message}`);
      return;
    }
    for (const f of entries) {
      if (!f.isFile() || !accept(f.name)) continue;
      const file = path.join(dir, f.name);
      if (this.files.has(file)) continue;
      let stat;
      try { stat = fs.statSync(file); } catch (_) { continue; }   // 훑는 사이 지워진 파일
      if (now - stat.mtimeMs > this.cfg.ACTIVE_FILE_WINDOW_MS) continue;
      this._track(file, stat, now);
    }
  }
}

// 날짜를 코덱스 기록 폴더의 "연/월/일" 조각으로 바꾼다 (지역 시각 기준과 세계 표준시 기준)
function dayParts(time) {
  const d = new Date(time);
  const p = (v) => String(v).padStart(2, '0');
  return [
    [String(d.getFullYear()), p(d.getMonth() + 1), p(d.getDate())],
    [String(d.getUTCFullYear()), p(d.getUTCMonth() + 1), p(d.getUTCDate())],
  ];
}

// 폴더 안의 하위 폴더 이름 (숫자로 된 것만)
function numberDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d+$/.test(d.name)).map((d) => d.name);
  } catch (_) {
    return [];
  }
}

// 코덱스 세션 기록 폴더(<CODEX_HOME>/sessions/연/월/일/)를 감시한다. 세션 ID 앞에 prefix를 붙여 Claude 세션과 구분한다
class CodexWatcher extends TranscriptWatcher {
  // opts: { dir, config, log, prefix }
  constructor(opts) {
    super(opts);
    this.prefix = (opts && opts.prefix) || 'codex:';
    this.lastDeepScan = 0;
  }

  _sessionIdFor(file) {
    const m = CODEX_FILE_PATTERN.exec(path.basename(file));
    return m ? this.prefix + m[1].toLowerCase() : null;
  }

  // 평소에는 최근 며칠 폴더만 훑고, 가끔 모든 날짜 폴더를 훑는다 (예전 대화를 이어 쓰면 옛 날짜 폴더의 파일이 다시 쓰인다)
  _fullScan(now) {
    for (const [file, info] of Array.from(this.files.entries())) {
      if (info.reader.mtimeMs && now - info.reader.mtimeMs > this.cfg.ACTIVE_FILE_WINDOW_MS) this.files.delete(file);
    }
    const accept = (name) => CODEX_FILE_PATTERN.test(name);
    const deep = !this.started || now - this.lastDeepScan >= this.cfg.CODEX_DEEP_SCAN_MS;
    if (deep) {
      this.lastDeepScan = now;
      for (const y of numberDirs(this.dir)) {
        for (const m of numberDirs(path.join(this.dir, y))) {
          for (const d of numberDirs(path.join(this.dir, y, m))) this._scanDir(path.join(this.dir, y, m, d), now, accept);
        }
      }
      return;
    }
    const seen = new Set();
    for (let k = 0; k < this.cfg.CODEX_RECENT_DAYS; k++) {
      for (const parts of dayParts(now - k * DAY_MS)) {
        const dir = path.join(this.dir, ...parts);
        if (seen.has(dir)) continue;
        seen.add(dir);
        this._scanDir(dir, now, accept);
      }
    }
  }
}

// 파일 첫 줄을 JSON으로 읽는다. 아직 줄바꿈이 없거나 깨졌으면 null
function readFirstLine(file, maxBytes) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(maxBytes);
    const got = fs.readSync(fd, buf, 0, maxBytes, 0);
    const nl = buf.subarray(0, got).indexOf(NEWLINE);
    if (nl <= 0) return null;
    return JSON.parse(buf.toString('utf8', 0, nl));
  } catch (_) {
    return null;
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch (_) { /* 닫기 실패는 무시 */ } }
  }
}

// Gemini CLI 세션 기록 폴더(~/.gemini/tmp/<프로젝트>/chats/)를 감시한다.
// 파일 이름에는 세션 ID의 앞 8글자만 있어서, 첫 줄(세션 정보)의 sessionId를 읽어 prefix를 붙인다
class GeminiWatcher extends TranscriptWatcher {
  // opts: { dir, config, log, prefix }
  constructor(opts) {
    super(opts);
    this.prefix = (opts && opts.prefix) || 'gemini:';
    this.ids = new Map();                    // 파일 → 세션 ID
  }

  _sessionIdFor(file) {
    if (this.ids.has(file)) return this.ids.get(file);
    const head = readFirstLine(file, GEMINI_HEAD_BYTES);
    const id = head && typeof head.sessionId === 'string' && SESSION_ID_PATTERN.test(head.sessionId) ? this.prefix + head.sessionId.toLowerCase() : null;
    if (id) this.ids.set(file, id);
    return id;
  }

  _fullScan(now) {
    for (const [file, info] of Array.from(this.files.entries())) {
      if (info.reader.mtimeMs && now - info.reader.mtimeMs > this.cfg.ACTIVE_FILE_WINDOW_MS) { this.files.delete(file); this.ids.delete(file); }
    }
    let projects;
    try {
      projects = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch (e) {
      if (e.code !== 'ENOENT') this.log(`Gemini 기록 폴더 읽기 실패 (${this.dir}): ${e.message}`);
      return;
    }
    for (const d of projects) {
      if (d.isDirectory()) this._scanDir(path.join(this.dir, d.name, 'chats'), now, (name) => GEMINI_FILE_PATTERN.test(name));
    }
  }
}

// 코덱스 세션 제목 파일(session_index.jsonl)을 이어 읽는다: [{ id, name }]
class CodexIndexReader {
  // opts: { file, config, log }
  constructor(opts) {
    const o = opts || {};
    this.file = o.file;
    this.cfg = Object.assign({}, DEFAULTS, o.config || {});
    this.log = typeof o.log === 'function' ? o.log : () => {};
    this.reader = null;
  }

  poll() {
    if (!this.reader) {
      let stat;
      try {
        stat = fs.statSync(this.file);
      } catch (e) {
        if (e.code !== 'ENOENT') this.log(`코덱스 제목 파일 확인 실패 (${this.file}): ${e.message}`);
        return [];
      }
      // 처음에는 끝부분만 읽는다 (최근 세션의 제목이면 충분하다)
      const offset = Math.max(0, stat.size - this.cfg.CODEX_INDEX_TAIL_BYTES);
      this.reader = new TailReader(this.file, {
        offset,
        skipPartial: offset > 0,
        maxReadBytes: this.cfg.MAX_READ_BYTES_PER_POLL,
        maxLineBytes: 64 * 1024,
      });
    }
    let lines;
    try {
      lines = this.reader.readLines();
    } catch (e) {
      this.log(e.message);
      return [];
    }
    if (this.reader.missing) { this.reader = null; return []; }
    const out = [];
    for (const line of lines) {
      let rec;
      try { rec = JSON.parse(line); } catch (_) { continue; }
      if (rec && typeof rec.id === 'string' && typeof rec.thread_name === 'string' && rec.thread_name.trim()) {
        out.push({ id: rec.id.toLowerCase(), name: rec.thread_name });
      }
    }
    return out;
  }
}

// 훅 스크립트가 쌓는 이벤트 파일을 이어 읽는다
class HookEventReader {
  // opts: { file, config, log }
  constructor(opts) {
    const o = opts || {};
    this.file = o.file;
    this.cfg = Object.assign({}, DEFAULTS, o.config || {});
    this.log = typeof o.log === 'function' ? o.log : () => {};
    this.reader = null;
    this.firstPoll = true;
  }

  // 새 훅 이벤트를 돌려준다
  poll() {
    if (!this.reader) {
      let stat = null;
      try {
        stat = fs.statSync(this.file);
      } catch (e) {
        if (e.code !== 'ENOENT') this.log(`훅 이벤트 파일 확인 실패 (${this.file}): ${e.message}`);
      }
      const startAtEnd = this.firstPoll;       // 시작 전에 쌓인 이벤트는 건너뛴다
      this.firstPoll = false;
      if (!stat) return [];
      this.reader = new TailReader(this.file, {
        offset: startAtEnd ? stat.size : 0,
        maxReadBytes: this.cfg.MAX_READ_BYTES_PER_POLL,
        maxLineBytes: this.cfg.MAX_LINE_BYTES,
      });
    }
    let lines;
    try {
      lines = this.reader.readLines();
    } catch (e) {
      this.log(e.message);
      return [];
    }
    if (this.reader.missing) { this.reader = null; return []; }
    const events = [];
    for (const line of lines) {
      let ev;
      try { ev = JSON.parse(line); } catch (e) { this.log(`훅 이벤트 줄 해석 실패 (길이 ${line.length}): ${e.message}`); continue; }
      if (!ev || typeof ev !== 'object' || typeof ev.event !== 'string' || typeof ev.session_id !== 'string') continue;
      events.push(ev);
    }
    return events;
  }
}

module.exports = { TailReader, TranscriptWatcher, HookEventReader, CodexWatcher, CodexIndexReader, GeminiWatcher, CODEX_FILE_PATTERN, GEMINI_FILE_PATTERN };
