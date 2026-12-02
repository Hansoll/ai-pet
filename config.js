// AI 펫 설정 상수 모음. 모든 모듈이 이 파일만 보고 경로와 주기를 정한다.
'use strict';

const os = require('os');
const path = require('path');

const HOME = os.homedir();
const APP_DIR = __dirname;
// PC마다 따로 두는 데이터 폴더 (OneDrive로 동기화하지 않는다)
const DATA_DIR = path.join(HOME, '.claude-pet');   // 옛 이름(클로드 펫) 그대로 둔다. 등록된 훅 경로, 설정, 코덱스 훅 승인이 이 폴더를 가리킨다
// Claude Code 설정 폴더 (환경변수로 옮긴 경우를 따른다)
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
// Gemini CLI 설정 폴더. GEMINI_CLI_HOME은 홈 폴더를 바꾸는 값이고 그 아래에 .gemini가 붙는다
// (gemini-cli의 packages/core/src/utils/paths.ts의 homedir(). CODEX_HOME처럼 .gemini 자체를 가리키지 않는다)
const GEMINI_HOME = path.join(process.env.GEMINI_CLI_HOME || HOME, '.gemini');
// 코덱스 설정 폴더 (환경변수로 옮긴 경우를 따른다)
const CODEX_HOME = process.env.CODEX_HOME || path.join(HOME, '.codex');

module.exports = {
  // ── 기본 정보 ─────────────────────────────────────────────
  // 화면에 보이는 이름과 문구는 i18n.js에 있다 (한국어·영어)
  APP_ID: 'ai-pet',                   // 파일과 배포 묶음 이름에 쓰는 이름
  LANGUAGES: ['ko', 'en'],             // 고를 수 있는 화면 언어 (첫 번째가 문구가 빠졌을 때 쓰는 언어)
  ELECTRON_VERSION: '45.5.0',
  MIN_NODE_MAJOR: 18,

  // ── 경로 ─────────────────────────────────────────────────
  APP_DIR,
  DATA_DIR,
  RUNTIME_DIR: path.join(DATA_DIR, 'runtime'),
  ELECTRON_DATA_DIR: path.join(DATA_DIR, 'electron-data'),
  STATE_FILE: path.join(DATA_DIR, 'state.json'),
  LOG_FILE: path.join(DATA_DIR, 'pet.log'),
  HOOK_EVENTS_FILE: path.join(DATA_DIR, 'events.jsonl'),
  HOOK_SCRIPT_SOURCE: path.join(APP_DIR, 'hook-event.js'),
  HOOK_SCRIPT_INSTALLED: path.join(DATA_DIR, 'hook-event.js'),
  CLAUDE_DIR,
  CLAUDE_SETTINGS_FILE: path.join(CLAUDE_DIR, 'settings.json'),
  TRANSCRIPTS_DIR: path.join(CLAUDE_DIR, 'projects'),
  TRAY_ICON_FILE: path.join(APP_DIR, 'assets', 'tray.png'),   // 알림 영역 아이콘의 기본 그림 (tools/pet3d/build.js가 만든다)
  PROJECT_PETS_DIR: path.join(APP_DIR, 'pets'),
  PETS_USER_DIR: path.join(DATA_DIR, 'pets'),   // 압축 파일로 가져온 펫 (PC마다)
  CODEX_PETS_DIR: path.join(CODEX_HOME, 'pets'),
  CODEX_HOME,
  CODEX_SESSIONS_DIR: path.join(CODEX_HOME, 'sessions'),        // 코덱스 세션 기록: sessions/연/월/일/rollout-<시각>-<세션 ID>.jsonl
  CODEX_INDEX_FILE: path.join(CODEX_HOME, 'session_index.jsonl'),  // 코덱스 세션 제목 (id, thread_name, updated_at)
  CODEX_HOOKS_FILE: path.join(CODEX_HOME, 'hooks.json'),        // 코덱스 사용자 훅 설정. 펫은 여기에 PermissionRequest 훅 하나만 넣는다
  GEMINI_HOME,
  GEMINI_TMP_DIR: path.join(GEMINI_HOME, 'tmp'),               // Gemini CLI 세션 기록: tmp/<프로젝트>/chats/session-<시각>-<짧은 ID>.jsonl
  GEMINI_SETTINGS_FILE: path.join(GEMINI_HOME, 'settings.json'),  // Gemini CLI 사용자 설정. 펫은 여기의 hooks에 훅 세 개를 넣는다
  GEMINI_HOOK_LAUNCHER: path.join(DATA_DIR, process.platform === 'win32' ? 'gemini-hook.cmd' : 'gemini-hook.sh'),   // Gemini CLI 훅이 부르는 실행 파일
  CODEX_HOOK_LAUNCHER: path.join(DATA_DIR, process.platform === 'win32' ? 'codex-hook.cmd' : 'codex-hook.sh'),   // 코덱스 훅이 부르는 실행 파일 (경로가 바뀌지 않아야 코덱스의 훅 승인이 유지된다)
  DEFAULT_PET_ID: 'orange-pickle-3d',  // 처음 실행할 때와 저장된 펫을 못 찾을 때 쓰는 펫 (모찌 3D)
  FALLBACK_PET_ID: 'orange-pickle',    // 3D를 못 그릴 때 대신 뜨는 펫 (모찌 이미지판, 목록에는 숨김)
  INCLUDE_CODEX_PETS: false,           // true면 코덱스 펫 폴더(CODEX_PETS_DIR)의 펫도 목록에 넣는다 (2026-11-26 사용자 요청으로 끔)

  // ── 펫 가져오기 (코덱스 펫 압축 파일) ─────────────────────
  IMPORT_MAX_ZIP_BYTES: 40 * 1024 * 1024,      // 받아들이는 압축 파일 크기 (시험 펫 ribbon-momonga는 2.3MB)
  IMPORT_MAX_ENTRY_BYTES: 30 * 1024 * 1024,    // 꺼내는 파일 하나의 풀린 크기 한도 (압축 폭탄 방지)
  IMPORT_MAX_ENTRIES: 200,                     // 압축 파일 안 항목 수 한도
  IMPORT_ID_PATTERN: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/,   // 폴더 이름으로 쓸 수 있는 펫 id

  // ── 처음 실행과 훅 ───────────────────────────────────────
  HOOK_ARG: '--claude-pet-hook',       // 훅이 실행 파일을 부를 때 붙이는 인자 (Node.js가 없는 PC용). 우리 훅을 알아보는 표식도 된다
  CODEX_HOOK_ARG: '--codex',           // 코덱스 훅이 부를 때 함께 붙이는 인자 (이벤트에 출처를 적는다)
  CODEX_SESSION_PREFIX: 'codex:',      // 코덱스 세션을 Claude 세션과 구분하는 앞 글자
  GEMINI_HOOK_ARG: '--gemini',         // Gemini CLI 훅이 부를 때 함께 붙이는 인자
  GEMINI_SESSION_PREFIX: 'gemini:',    // Gemini CLI 세션을 구분하는 앞 글자
  WELCOME_WINDOW_WIDTH: 460,
  WELCOME_WINDOW_HEIGHT: 660,
  USAGE_WINDOW_WIDTH: 520,             // 사용량 창의 안쪽 크기 (usage.html의 배치가 이 크기에 맞춰져 있다)
  USAGE_WINDOW_HEIGHT: 650,

  // ── 감시 주기와 한도 ─────────────────────────────────────
  POLL_MS: 1000,                       // 추적 중인 기록 파일을 확인하는 주기
  FULL_SCAN_MS: 5000,                  // 새 기록 파일을 찾는 전체 탐색 주기
  ACTIVE_FILE_WINDOW_MS: 6 * 60 * 60 * 1000,   // 이 시간 안에 바뀐 기록만 추적
  STARTUP_REPLAY_WINDOW_MS: 15 * 60 * 1000,    // 시작 시 이 시간 안에 바뀐 기록은 끝부분을 되짚어 현재 상태를 복원
  STARTUP_TAIL_BYTES: 512 * 1024,      // 시작 시 되짚을 끝부분 크기
  MAX_READ_BYTES_PER_POLL: 8 * 1024 * 1024,    // 한 번에 읽는 최대 크기
  MAX_LINE_BYTES: 16 * 1024 * 1024,    // 이보다 긴 한 줄은 건너뜀
  LOG_MAX_BYTES: 1024 * 1024,          // 로그 파일 최대 크기
  HOOK_EVENTS_MAX_BYTES: 2 * 1024 * 1024,      // 훅 이벤트 파일 최대 크기

  // ── 상태 판정 시간 ───────────────────────────────────────
  END_GRACE_MS: 12 * 1000,             // 본문 없는 종료 표식 뒤 완료로 확정하기까지 기다리는 시간
  WORKING_TIMEOUT_MS: 30 * 60 * 1000,  // 작업 중인데 이 시간 동안 기록이 없으면 대기로 되돌림
  DONE_KEEP_MS: 30 * 60 * 1000,        // 완료/오류 표시를 유지하는 최대 시간
  SLOW_TOOL_MS: 30 * 1000,             // 도구 결과가 이보다 늦으면 "오래 걸리는 중" 표시
  SESSION_FORGET_MS: 6 * 60 * 60 * 1000, // 대기 상태로 이 시간이 지난 세션은 목록에서 지움
  LIST_MAX: 6,                         // 세션 목록에 보여 줄 최대 개수
  WATCH_CODEX: true,                   // 코덱스 세션도 읽어 목록에 함께 보여 준다
  WATCH_GEMINI: true,                  // Gemini CLI 세션도 읽어 목록에 함께 보여 준다
  CODEX_RECENT_DAYS: 3,                // 코덱스 기록 폴더 중 자주(FULL_SCAN_MS마다) 훑는 최근 날짜 수
  CODEX_DEEP_SCAN_MS: 60 * 1000,       // 오래된 날짜 폴더까지 훑는 주기 (예전 대화를 다시 이어 쓰는 경우)
  CODEX_INDEX_TAIL_BYTES: 256 * 1024,  // 시작할 때 읽는 코덱스 세션 제목 파일의 끝부분 크기

  // ── 업데이트 (인터넷에 연결하는 두 기능 중 하나. updater.js. 다른 하나는 사용량 알림의 usage.js) ─────
  UPDATE_REPO: 'Hansoll/ai-pet',       // 새 버전을 확인하는 GitHub 저장소 (Releases의 최신판)
  UPDATE_FIRST_CHECK_MS: 60 * 1000,    // 시작한 뒤 처음 확인하기까지 기다리는 시간
  UPDATE_CHECK_MS: 24 * 60 * 60 * 1000,  // 그 뒤 확인하는 주기
  UPDATE_TIMEOUT_MS: 15 * 1000,        // 확인 요청 한 번의 시간 한도
  UPDATE_DOWNLOAD_TIMEOUT_MS: 5 * 60 * 1000,  // 받기 한 번의 시간 한도
  UPDATE_MAX_ZIP_BYTES: 30 * 1024 * 1024,     // 받는 프로그램 묶음(app.zip)의 크기 한도
  UPDATE_MAX_ENTRIES: 300,             // 그 안의 항목 수 한도
  UPDATE_ALLOWED_HOSTS: ['api.github.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'],   // 연결해도 되는 곳 (받기는 github.com에서 이 두 곳으로 넘어간다)
  RELEASE_INFO_FILE: 'release.json',   // 배포판의 프로그램 폴더에만 있는 파일. 없으면 개발용 실행으로 보고 스스로 바꾸지 않는다

  // ── 사용량 알림 (Claude·Gemini CLI는 usage.js가 인터넷으로 묻고, 코덱스는 기록에서 읽는다) ─────
  USAGE_ALLOWED_HOSTS: ['api.anthropic.com', 'cloudcode-pa.googleapis.com'],   // usage.js가 연결해도 되는 곳 (Claude, Gemini CLI)
  USAGE_THRESHOLD_DEFAULT: 80,         // 알릴 기준 (%). 사용량 창에서 도구·창마다 바꾼다
  USAGE_THRESHOLD_CHOICES: [0, 50, 60, 70, 75, 80, 85, 90, 95],   // 고를 수 있는 기준 (0은 알리지 않음)
  USAGE_POLL_MS: 5 * 60 * 1000,        // Claude·Gemini 사용량을 묻는 주기
  USAGE_MANUAL_MIN_MS: 30 * 1000,      // 사용량 창의 "지금 확인"을 연달아 눌러도 이 간격 안에서는 다시 묻지 않는다
  CLAUDE_USAGE_TIMEOUT_MS: 15 * 1000,  // 요청 한 번의 시간 한도 (Gemini도 같은 값)
  CLAUDE_USAGE_BACKOFF_MS: 15 * 60 * 1000,   // 너무 잦은 요청(429)이라는 답을 받으면 쉬는 시간 (Gemini도 같은 값)
  CLAUDE_REFRESH_MIN_MS: 30 * 60 * 1000,     // 만료된 토큰 때문에 claude auth status를 돌리는 최소 간격
  CLAUDE_CLI_TIMEOUT_MS: 30 * 1000,    // claude auth status 한 번의 시간 한도

  // ── 화면 ─────────────────────────────────────────────────
  SCALE_MIN: 0.25,                     // 펫 크기 배율 범위 (1.0 = 한 칸 192x208 그대로)
  SCALE_MAX: 1.2,
  SCALE_STEP: 0.05,
  DEFAULT_SCALE: 0.7,
  LEGACY_SCALES: { small: 0.5, medium: 0.7, large: 1.0 },   // 예전 설정(작게/보통/크게)을 배율로 옮길 때 쓴다
  WINDOW_WIDTH: 300,                   // 창 너비 (말풍선 포함). 창은 항상 화면 안에 두고 펫이 그 안에서 좌우로 움직인다
  PANEL_SPACE: 330,                    // 펫 위(또는 아래)의 말풍선·목록 공간
  MIN_PANEL_SPACE: 150,                // 펫 위 공간이 이보다 좁으면 말풍선을 펫 아래에 둔다
  CURSOR_POLL_MS: 100,                 // 커서 위치 확인 주기 (바라보기용)
  LOOK_ACTIVE_MS: 3000,                // 커서가 멈춘 뒤 바라보기를 유지하는 시간
  DRAG_POLL_MS: 16,                    // 드래그 중 창 이동 주기
  DISABLE_GPU: false,                  // true면 GPU 가속을 끈다. 3D 펫은 목록에서 빠지고 이미지 펫만 쓴다 (투명 창이 이상하게 보이는 PC용)
  // 맥은 이미지 펫을 써도 GPU 가속을 켠다. 맥의 Electron은 GPU를 끄면 WebGL을 만들지 못해 펫 꾸미기 창의 3D 미리보기가 안 그려지고,
  // 켜도 CPU가 늘지 않는다 (2026-11-30 M4 실측: 이미지 펫 대기 30초 평균, 끔 19.6% → 켬 15.6%)
  GPU_ALWAYS_ON: process.platform === 'darwin',
  TRAY_ICON_SIZES: [16, 32],           // 알림 영역 아이콘 크기 (화면 배율 100%용, 200%용)
  TRAY_ICON_MAX_BYTES: 256 * 1024,     // 화면이 보내는 아이콘 그림의 최대 크기
  SEEN_IN_APP: true,                   // Claude 앱에서 세션을 직접 열어 보면 펫의 완료·오류 표시도 확인한 것으로 처리한다
  SETTINGS_WINDOW_WIDTH: 780,          // 펫 꾸미기 창의 안쪽 크기 (settings.html의 배치가 이 크기에 맞춰져 있다)
  SETTINGS_WINDOW_HEIGHT: 600,

  // ── 3D 펫 ────────────────────────────────────────────────
  CURSOR_POLL_3D_MS: 33,               // 3D 펫일 때 커서 위치 확인 주기 (눈이 끊김 없이 따라가게 자주 본다)
  FPS_3D_IDLE: 30,                     // 3D 펫이 평소에 초당 그리는 횟수
  FPS_3D_BUSY: 60,                     // 눈이 커서를 따라가거나 끌거나 뛸 때 초당 그리는 횟수
  COLOR_PRESETS: [                     // 펫 꾸미기 창에 미리 준비해 두는 색 (이름은 i18n.js의 color.<id>)
    { id: 'yellow', hex: '#f5c542' },
    { id: 'lime', hex: '#8ccf5a' },
    { id: 'mint', hex: '#4fc9b4' },
    { id: 'sky', hex: '#6ab7f5' },
    { id: 'blue', hex: '#4a8fe7' },
    { id: 'purple', hex: '#9a70e0' },
    { id: 'pink', hex: '#f48fb1' },
    { id: 'red', hex: '#e5484d' },
    { id: 'white', hex: '#f1efe9' },
    { id: 'charcoal', hex: '#45464d' },
  ],
};
