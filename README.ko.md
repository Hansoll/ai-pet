<p align="right">
  <a href="README.md"><img alt="English" src="https://img.shields.io/badge/English-57606a?style=for-the-badge"></a>
  <a href="README.ko.md"><img alt="한국어" src="https://img.shields.io/badge/%ED%95%9C%EA%B5%AD%EC%96%B4-e06a40?style=for-the-badge"></a>
</p>

# AI 펫

> **비공식 프로그램입니다.** 개인 프로젝트이며 Anthropic, OpenAI, Google이 만들거나 관여하거나 보증한 것이 아닙니다. "Claude"는 Anthropic, "Codex"는 OpenAI, "Gemini"는 Google의 상표입니다.

Claude Code, 코덱스(Codex), Gemini CLI 세션의 진행 상황을 화면 위 펫 하나로 함께 보여 주는 데스크톱 프로그램입니다.
작업 중인 내용을 말풍선으로 보여 주고, 끝나거나 승인이 필요하면 움직임과 소리로 알려 줍니다. 사용량 창에서는 Claude·코덱스·Gemini CLI의 사용 한도를 얼마나 썼는지 보고, 한도에 닿기 전에 알림을 받을 수 있습니다. 새 버전이 나오면 프로그램 안에서 바로 업데이트할 수 있습니다.

![상태별 모습](docs/images/ko/states.png)

<sub>왼쪽부터 작업 중 · 확인 필요 · 완료 · 오류</sub>

> 예전 이름은 **클로드 펫**(`claude-pet`)입니다. 옛 저장소 주소로 들어와도 이 페이지로 넘어옵니다.

---

## 내려받기

| 운영체제 | 파일 | 상태 |
|---|---|---|
| 윈도우 10 / 11 (x64) | `AIPet-<버전>-win-x64.zip` | ✅ [Releases에서 받기](../../releases/latest) |
| macOS (Apple 칩) | `AIPet-<버전>-mac-arm64.zip` | ✅ [Releases에서 받기](../../releases/latest) (1.1.1부터) |
| macOS (Intel) | `AIPet-<버전>-mac-x64.zip` | ✅ [Releases에서 받기](../../releases/latest) (1.1.1부터) |

Node.js 같은 다른 프로그램은 필요 없습니다. Release마다 파일별 SHA-256 값을 적어 두어, 받은 파일이 맞는지 확인할 수 있습니다.

### 윈도우

1. zip을 풀고 `AIPet.exe`를 실행합니다.
2. 코드 서명이 없는 프로그램이라 처음 한 번 **"Windows의 PC 보호"** 창이 뜰 수 있습니다. **추가 정보 → 실행**을 누릅니다.
   압축을 풀기 **전에** zip을 우클릭 → 속성 → **차단 해제**를 체크하면 이 창이 뜨지 않습니다.
3. 받은 파일을 확인하려면 Release에 적힌 값과 비교합니다.

   ```powershell
   Get-FileHash .\AIPet-<버전>-win-x64.zip
   ```

| 압축을 푼 폴더 | 프로그램 파일 (`resources\app`) |
|---|---|
| ![압축을 푼 폴더](docs/images/common/files-windows.png) | ![프로그램 파일](docs/images/common/files-app.png) |

`AIPet.exe`는 [Electron](https://www.electronjs.org/) 실행 파일의 이름만 바꾼 것이고, 프로그램 본체는 `resources\app` 폴더의 파일들입니다. 이 저장소의 소스와 같습니다. (위 그림은 이름을 바꾸기 전 판이라 파일 이름이 `ClaudePet`으로 보입니다.)

### macOS

Apple 칩 맥(macOS 26)에서 확인했습니다. Intel용은 Rosetta로 띄워 확인했습니다.

1. zip을 풀고 **`AI Pet.command`**를 두 번 눌러 실행합니다.
2. 코드 서명이 없는 프로그램이라 처음 한 번은 열 수 없다는 경고가 뜹니다. 경고를 닫고 이렇게 엽니다.
   - macOS 15 이상: **시스템 설정 → 개인정보 보호 및 보안** 아래쪽의 **그래도 열기**
   - macOS 14 이하: `AI Pet.command`를 우클릭 → **열기** → **열기**
3. 그 뒤에는 두 번 눌러 실행하면 됩니다. 터미널 창이 하나 뜨는데 닫아도 됩니다.
4. 받은 파일을 확인하려면 Release에 적힌 값과 비교합니다.

   ```bash
   shasum -a 256 AIPet-<버전>-mac-arm64.zip
   ```

`Electron.app`은 [Electron](https://www.electronjs.org/) 공식 배포 파일 그대로이고, 프로그램 본체는 옆의 `app` 폴더입니다. 폴더를 옮긴 뒤 다시 실행하면 알림 훅은 새 위치로 다시 등록됩니다. 자동 실행은 메뉴에서 껐다가 다시 켜야 합니다.

## 처음 실행하면

![처음 실행 창](docs/images/ko/welcome.png)

처음 실행 창은 도구별로 **세션 기록**, **세션 열기**, **알림 훅** 상태를 보여 줍니다. 설치되지 않은 도구는 "설치 안 됨"으로 접어 두고, 나중에 설치하면 자동으로 함께 보여 줍니다. 메뉴의 **연결 상태 보기…**로 언제든 다시 열 수 있습니다. 로그인이나 비밀번호 입력은 없습니다. 각 도구의 로그인 정보는 사용량 창에서 **조회 켜기**를 켰을 때만 읽습니다.

| 도구 | 세션 기록 | 세션 열기 | 알림 훅 |
|---|---|---|---|
| **Claude** | `~/.claude/projects` | Claude 데스크톱 앱에서 그 세션을 엽니다 | `~/.claude/settings.json` (승인 대기·완료) |
| **Codex** | `~/.codex/sessions` | 코덱스 앱에서 그 대화를 엽니다 | `~/.codex/hooks.json` (승인 요청 하나) |
| **Gemini CLI** | `~/.gemini/tmp/*/chats` | 여는 링크가 없어 완료 표시만 지웁니다 | `~/.gemini/settings.json` (턴 끝·승인 알림) |

- **훅**: 승인이 필요한 순간과 턴이 끝난 순간을 바로 알기 위해 등록합니다. 다른 도구가 등록한 훅은 그대로 두고, 바꾸기 전 설정을 백업합니다. 메뉴의 **승인 대기 알림 (훅)**을 끄면 펫이 넣은 훅만 지웁니다.
- **코덱스 훅 승인**: 코덱스는 새 훅을 코덱스 화면의 훅 검토에서 승인해야 실행합니다. 승인하기 전에도 세션 기록으로 작업 중·완료·질문 대기는 보입니다.
- **Gemini CLI 폴더**: `GEMINI_CLI_HOME` 환경 변수를 쓰면 그 아래의 `.gemini` 폴더를 읽습니다.
- **업데이트**: 하루 한 번 GitHub Releases를 확인합니다. 새 버전이 나오면 말풍선의 **업데이트**를 눌러 받고, SHA-256을 맞춰 본 뒤 **지금 다시 시작**으로 바꿉니다. 메뉴의 **새 버전 알림**으로 끌 수 있습니다.
- **화면 언어**: 컴퓨터 언어를 따릅니다(한국어 PC는 한국어, 그 밖은 영어). 메뉴나 펫 꾸미기 창에서 바꿀 수 있습니다.

## 쓰는 법

| 동작 | 하는 일 |
|---|---|
| 펫 클릭 | 지금 대표로 보이는 세션을 엽니다 (Claude는 Claude 앱, 코덱스는 코덱스 앱) |
| 말풍선 클릭 | 말풍선에 나온 세션을 엽니다. `+N`을 누르면 세션 목록이 나옵니다 |
| 세션 목록 | Claude, 코덱스, Gemini CLI 세션이 섞여 있으면 줄마다 도구 이름 표시가 붙습니다 |
| 펫 끌기 | 위치를 옮깁니다 (기억됨) |
| 우클릭 / 알림 영역 아이콘 | 메뉴: 펫 꾸미기, 사용량, 세션 목록, 말풍선·알림음, 자동 실행, 승인 대기 알림, 언어, 새 버전 알림, 지금 업데이트 확인, 연결 상태 보기, 펫 숨기기(알림 영역 아이콘이 있을 때만, **펫 보이기**로 다시 띄움), 종료 |

여러 세션이 동시에 돌면 확인 필요 → 오류 → 완료 → 작업 중 순서로 가장 급한 세션을 펫과 말풍선에 보여 줍니다.

턴이 끝나면 말풍선과 세션 목록에 마지막 답의 마지막 줄도 함께 보여 줍니다(마우스를 올리면 전체). 세션을 열지 않아도 "확인까지 끝남"인지 "고쳤으니 확인해 달라"인지 알 수 있습니다.

### 펫 꾸미기

| | |
|---|---|
| ![펫 꾸미기](docs/images/ko/settings.png) | ![색상 바꾸기](docs/images/ko/settings-color.png) |

- **미리보기**: "상태" 줄과 "동작" 줄로 펫의 동작 9개를 모두 볼 수 있습니다. 대기 상태에서는 마우스를 따라 바라봅니다.
- **크기와 색상**: 고르는 대로 실제 펫에 바로 반영됩니다. 색상은 3D 펫(모찌 3D)에서 바꿀 수 있습니다.
- **코덱스 펫 추가**: 목록의 **압축 파일에서 펫 추가**를 누르거나 창에 `.zip`을 끌어다 놓습니다. [codex-pets.net](https://codex-pets.net)에서 받은 파일을 그대로 넣으면 됩니다. 가져온 펫은 카드의 ×로 지웁니다.

### 사용량

| | |
|---|---|
| ![사용량 창](docs/images/ko/usage.png) | ![사용량 알림](docs/images/ko/usage-alert.png) |

메뉴의 **사용량…**을 누르거나 세션 목록의 사용량 줄을 누르면 사용량 창이 열립니다. 도구마다 카드 하나에 막대, 다시 채워지는 시각, 알림 기준, **목록에 표시**가 있습니다. Claude와 코덱스는 5시간·1주일, Gemini CLI는 그런 한도가 없어 모델별 하루 사용량(Pro, Flash)을 보여 줍니다. 기준은 도구와 창마다 따로 고르고(기본 80%, 끌 수 있음), 넘으면 창마다 한 번 알립니다. 코덱스는 세션 기록에서 읽습니다. Claude와 Gemini CLI는 처음에는 꺼져 있고, **조회 켜기**를 켜면 각 도구의 로그인 정보로 5분마다 `api.anthropic.com`이나 `cloudcode-pa.googleapis.com`에 묻습니다. 로그인 정보를 저장하거나 새로 받지 않습니다. Claude 로그인이 만료되면 `claude auth status`를 실행해 Claude Code가 스스로 새로 받게 하고, Gemini CLI 로그인이 만료되면 Gemini CLI를 다시 실행할 때까지 기다립니다.

## 이 프로그램이 하는 일 (보안)

| | 위치 | 내용 |
|---|---|---|
| 읽기 | `~/.claude/projects` | Claude Code 세션 기록 (진행 상태 판단용) |
| 읽기 | Claude 앱 데이터의 세션 목록 | 세션 열기용. 비밀번호·토큰은 읽지 않음 |
| 읽기 | `~/.codex/sessions`, `~/.codex/session_index.jsonl` | 코덱스 세션 기록과 제목 (코덱스가 있을 때만) |
| 읽기 | `~/.gemini/tmp/*/chats` | Gemini CLI 세션 기록 (Gemini CLI를 쓸 때만) |
| 쓰기 | `~/.claude/settings.json` | 승인 대기 알림 훅 (백업 후, 다른 도구 훅 유지) |
| 쓰기 | `~/.codex/hooks.json` | 코덱스 승인 요청 훅 하나 (백업 후, 다른 훅 유지) |
| 쓰기 | `~/.gemini/settings.json` | `hooks`에 Gemini CLI 훅 세 개 (백업 후, 다른 설정과 훅 유지) |
| 연결 | `api.github.com`, `github.com`, GitHub 내려받기 서버 | 새 버전 확인과 업데이트 받기만 |
| 연결 | `api.anthropic.com`, `cloudcode-pa.googleapis.com` | 사용량 창에서 **조회 켜기**를 켰을 때만 사용량 조회 (처음에는 꺼짐). 각 도구가 저장한 로그인 정보(`~/.claude/.credentials.json` 또는 맥 키체인, `~/.gemini/oauth_creds.json`)를 읽기만 함 |
| 쓰기 | `~/.claude-pet` | 설정, 로그, 가져온 펫, 훅 실행 파일 (예전 이름 그대로 씁니다) |
| 쓰기 | 윈도우: 레지스트리 `Run` 값 · macOS: `~/Library/LaunchAgents` | **컴퓨터 켤 때 자동 실행**을 켰을 때만 |

- **인터넷은 두 가지에만 씁니다.** `updater.js`가 https로 GitHub에만 연결해 새 버전을 확인하고, 요청 주소와 버전 말고는 보내지 않습니다. 사용량 창에서 **조회 켜기**를 켜면(처음에는 꺼짐) `usage.js`가 그 도구가 이 PC에 남긴 로그인 정보로 `api.anthropic.com`(Claude)이나 `cloudcode-pa.googleapis.com`(Gemini CLI)에 사용량을 묻습니다. 펫은 그 로그인 정보를 저장하거나 기록하거나 직접 새로 받지 않습니다. 시험(`tests/wiring.test.js`)이 다른 파일에 네트워크 코드와 외부 주소가 없는지 확인합니다. 받은 파일은 Release의 `SHA256SUMS.txt`와 맞춰 본 뒤에만 씁니다.
- **가져오는 펫 압축 파일**은 검사합니다. `pet.json`과 시트 그림 두 파일만 꺼내고, 실행 파일, 펫 폴더 밖을 가리키는 경로, 너무 큰 파일, 압축 폭탄은 받지 않습니다.
- **보안 문제를 찾았다면** 공개 이슈가 아니라 [SECURITY.md](SECURITY.md)에 적힌 방법으로 비공개로 알려 주세요.

## 지우기

1. 펫 메뉴에서 **승인 대기 알림 (훅)**과 **컴퓨터 켤 때 자동 실행**을 끕니다. Claude, 코덱스, Gemini CLI에 넣은 훅이 함께 지워집니다.
2. 메뉴에서 **종료**를 누릅니다.
3. 프로그램 폴더와 사용자 폴더의 `.claude-pet` 폴더를 지웁니다.

## 소스에서 실행하기

[Node.js](https://nodejs.org/) 18 이상이 필요합니다. Electron은 처음 실행할 때 `~/.claude-pet/runtime`에 자동으로 설치됩니다.

```powershell
node launch.js            # 실행 (맥에서는 "펫 실행.command"를 두 번 눌러도 됨)
node launch.js --demo     # 가짜 세션으로 미리보기
node --test               # 시험
node tools/package.js --platform=win      # 윈도우 zip과 업데이트용 zip 만들기 (~/.claude-pet/dist, 윈도우가 아니면 윈도우용 Electron 공식 파일을 한 번 받음)
node tools/package.js --platform=mac      # 맥 zip 만들기 (맥용 Electron 공식 파일을 한 번 받음)
```

새 버전을 낼 때는 `package.json`의 버전을 올리고 zip을 만든 뒤, Release에 `AIPet-<버전>-win-x64.zip`, `AIPet-<버전>-app.zip`, `SHA256SUMS.txt`를 함께 올립니다. `app.zip`과 `SHA256SUMS.txt`가 있어야 설치된 펫이 스스로 업데이트합니다.

자세한 구조와 동작은 [docs/DEVELOPMENT.ko.md](docs/DEVELOPMENT.ko.md)에 있습니다.

## 알아 둘 점

- **Claude**: Claude Code 세션(데스크톱 앱 Code 탭, CLI, IDE 확장)만 보여 줍니다. 일반 채팅은 볼 수 없습니다. 세션 열기는 Claude 데스크톱 앱에서 만든 세션에만 정확히 동작합니다.
- **Codex**: 코덱스 앱과 CLI의 세션 기록을 읽습니다. 며칠 지난 대화를 다시 이어 쓰면 펫이 찾기까지 1분쯤 걸릴 수 있습니다.
- **Gemini CLI**: Gemini CLI만 지원합니다. Antigravity 앱은 기록 형식이 달라 보여 주지 않습니다.
- 펫 화면은 한국어와 영어를 지원합니다. 세션 제목처럼 사용자가 쓴 글은 그대로 보입니다.
- 개인 프로젝트라 이슈 답변이 늦을 수 있습니다. 로그(`~/.claude-pet`)를 붙일 때는 세션 제목을 지워 주세요.

## 라이선스

[MIT](LICENSE). 모찌 펫을 포함해 이 저장소의 모든 파일에 적용됩니다.
