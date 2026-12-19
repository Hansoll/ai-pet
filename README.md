<p align="right">
  <a href="README.md"><img alt="English" src="https://img.shields.io/badge/English-e06a40?style=for-the-badge"></a>
  <a href="README.ko.md"><img alt="한국어" src="https://img.shields.io/badge/%ED%95%9C%EA%B5%AD%EC%96%B4-57606a?style=for-the-badge"></a>
</p>

# AI Pet

> **Unofficial.** AI Pet is a personal project. It is not made by, affiliated with, or endorsed by Anthropic, OpenAI, or Google. "Claude" is a trademark of Anthropic, "Codex" of OpenAI, and "Gemini" of Google.

A desktop pet that shows the progress of your Claude Code, Codex, and Gemini CLI sessions together.
It shows what each session is doing in a speech bubble, and tells you with motion and sound when a turn is done or needs your approval. The Usage window shows how much of your Claude, Codex, and Gemini CLI limits you have used, and the pet can warn you before you hit them. When a new version comes out, you can update from inside the app.

![Pet states](docs/images/en/states.png)

<sub>Left to right: Working · Needs your input · All done · Stopped with an error</sub>

> This project used to be called **Claude Pet** (`claude-pet`). Links to the old repository address still lead here.

---

## Download

| Platform | File | Status |
|---|---|---|
| Windows 10 / 11 (x64) | `AIPet-<version>-win-x64.zip` | ✅ [Download from Releases](../../releases/latest) |
| macOS (Apple silicon) | `AIPet-<version>-mac-arm64.zip` | ✅ [Download from Releases](../../releases/latest) (1.1.1 and later) |
| macOS (Intel) | `AIPet-<version>-mac-x64.zip` | ✅ [Download from Releases](../../releases/latest) (1.1.1 and later) |

No Node.js or other software is needed. Each release lists the SHA-256 of every file so you can check your download.

### Windows

1. Extract the zip and run `AIPet.exe`.
2. The program is not code-signed, so Windows may show **"Windows protected your PC"** the first time. Click **More info → Run anyway**.
   To avoid it, right-click the zip **before extracting** → Properties → check **Unblock**.
3. Optional: compare the hash with the release notes.

   ```powershell
   Get-FileHash .\AIPet-<version>-win-x64.zip
   ```

| Extracted folder | The program (`resources\app`) |
|---|---|
| ![Extracted folder](docs/images/common/files-windows.png) | ![Program files](docs/images/common/files-app.png) |

`AIPet.exe` is the [Electron](https://www.electronjs.org/) executable with a new name. The program itself is the files in `resources\app`, the same as the source in this repository. (The pictures show a build from before the rename, so the files are still called `ClaudePet`.)

### macOS

Tested on an Apple silicon Mac (macOS 26). The Intel build was tested under Rosetta.

1. Extract the zip and double-click **`AI Pet.command`**.
2. The program is not code-signed, so the first time macOS says it cannot be opened. Close the warning, then:
   - macOS 15 or later: **System Settings → Privacy & Security** → **Open Anyway** near the bottom
   - macOS 14 or earlier: right-click `AI Pet.command` → **Open** → **Open**
3. After that, double-click it to start. A Terminal window appears; you can close it.
4. Optional: compare the hash with the release notes.

   ```bash
   shasum -a 256 AIPet-<version>-mac-arm64.zip
   ```

`Electron.app` is the official [Electron](https://www.electronjs.org/) build, untouched. The program itself is the `app` folder next to it. If you move the folder, start the pet again and the hooks are registered for the new place. Turn start-at-login off and on again in the menu.

## First run

![First run window](docs/images/en/welcome.png)

The first run window shows the **History**, **Open**, and **Hooks** status for each tool. A tool that is not installed is folded into one line marked "Not installed", and shows up on its own once you install it. Open the window again any time with **Connection status…** in the menu. There is no sign-in or password. The pet reads a tool's saved sign-in only if you turn on **Check usage** in the Usage window.

| Tool | History | Open | Hooks |
|---|---|---|---|
| **Claude** | `~/.claude/projects` | Opens that session in the Claude desktop app | `~/.claude/settings.json` (waiting for approval, done) |
| **Codex** | `~/.codex/sessions` | Opens that thread in the Codex app | `~/.codex/hooks.json` (one approval hook) |
| **Gemini CLI** | `~/.gemini/tmp/*/chats` | No link to open; a click only clears the done mark | `~/.gemini/settings.json` (turn end, approvals) |

- **Hooks** tell the pet right away when a turn ends or needs your approval. Hooks from other tools are kept, and the original settings are backed up first. Turning off **Approval alerts (hooks)** in the menu removes only the pet's hooks.
- **Codex hook approval**: Codex runs a new hook only after you approve it in Codex's hook review. Before that, the pet still shows working, done, and waiting-for-an-answer from the session history.
- **Gemini CLI folder**: if you set `GEMINI_CLI_HOME`, the pet reads the `.gemini` folder under it.
- **Updates**: the pet checks GitHub Releases once a day. When a new version is out, press **Update** in the bubble; the pet checks the SHA-256 and then switches over with **Restart now**. Turn this off with **New version alerts** in the menu.
- **Language**: follows your computer (Korean on a Korean PC, English otherwise). Change it in the menu or in the Customize window.

## How to use

| Action | What it does |
|---|---|
| Click the pet | Opens the session it is showing (Claude sessions in the Claude app, Codex threads in the Codex app) |
| Click the bubble | Opens the session in the bubble. Click `+N` to see the session list |
| Session list | When Claude, Codex, and Gemini CLI sessions are mixed, each row shows which tool it is from |
| Drag the pet | Moves it (the position is remembered) |
| Right-click / tray icon | Menu: Customize, Usage, session list, bubble and sound, start at login, approval alerts, language, new version alerts, check for updates, connection status, hide pet (only with a tray icon; bring it back with **Show pet**), quit |

When several sessions run at once, the pet and bubble show the most urgent one, in this order: needs your input → error → done → working.

When a turn is done, the bubble and the session list also show the last line of the final reply (hover to see all of it). That way you can tell "done and checked" from "done, but please check it yourself" without opening the session.

### Customize

| | |
|---|---|
| ![Customize](docs/images/en/settings.png) | ![Change color](docs/images/en/settings-color.png) |

- **Preview**: the "State" and "Action" rows show all nine animations. While idle, the pet follows your mouse.
- **Size and color** apply to the real pet right away. Color works with the 3D pet (Mochi 3D).
- **Add a Codex pet**: press **Add pet from zip** in the list, or drop a `.zip` on the window. Files from [codex-pets.net](https://codex-pets.net) work as they are. Remove an imported pet with the × on its card.

### Usage

| | |
|---|---|
| ![Usage window](docs/images/en/usage.png) | ![Usage alert](docs/images/en/usage-alert.png) |

Open the Usage window with **Usage…** in the menu, or click the usage line in the session list. It has one card per tool with bars, reset times, alert thresholds, and **Show in list**. Claude and Codex show 5-hour and weekly usage; Gemini CLI has no such limits, so it shows daily usage per model (Pro, Flash). Each threshold is set separately (80% by default, or off), and the pet alerts once per window. Codex usage comes from its session history. Claude and Gemini CLI are off by default: when you turn on **Check usage**, the pet reads that tool's own sign-in and asks `api.anthropic.com` or `cloudcode-pa.googleapis.com` every 5 minutes. It never saves or renews your sign-in; if the Claude sign-in expires, it runs `claude auth status` so Claude Code renews it, and if the Gemini CLI sign-in expires, it waits until you run Gemini CLI again.

## What the program does (security)

| | Where | What |
|---|---|---|
| Read | `~/.claude/projects` | Claude Code session history (to tell the progress) |
| Read | Session list in the Claude app data | To open sessions. Passwords and tokens are not read |
| Read | `~/.codex/sessions`, `~/.codex/session_index.jsonl` | Codex session history and titles (only if Codex is installed) |
| Read | `~/.gemini/tmp/*/chats` | Gemini CLI session history (only if you use Gemini CLI) |
| Write | `~/.claude/settings.json` | Approval alert hooks (backed up first, other tools' hooks kept) |
| Write | `~/.codex/hooks.json` | One Codex approval hook (backed up first, other hooks kept) |
| Write | `~/.gemini/settings.json` | Three Gemini CLI hooks under `hooks` (backed up first, other settings and hooks kept) |
| Connect | `api.github.com`, `github.com`, GitHub download servers | Only to check for and download new versions |
| Connect | `api.anthropic.com`, `cloudcode-pa.googleapis.com` | Only to read usage, and only if you turn on **Check usage** in the Usage window (off by default). Reads the sign-in each tool saved (`~/.claude/.credentials.json` or the macOS keychain, `~/.gemini/oauth_creds.json`) and never changes it |
| Write | `~/.claude-pet` | Settings, log, imported pets, hook launchers (the folder keeps the old name) |
| Write | Windows: registry `Run` value · macOS: `~/Library/LaunchAgents` | Only if you turn on **Start at login** |

- **Internet use is limited to two things.** `updater.js` checks GitHub for new versions over HTTPS and sends nothing but the request and its version. If you turn on **Check usage** in the Usage window (off by default), `usage.js` asks `api.anthropic.com` (Claude) or `cloudcode-pa.googleapis.com` (Gemini CLI) for your usage with the sign-in that tool saved on your computer; the pet never stores, logs, or renews that sign-in itself. A test (`tests/wiring.test.js`) checks that no other file has network code or outside addresses. Downloads are checked against the release's `SHA256SUMS.txt` before anything changes.
- **Imported pet archives** are checked: only `pet.json` and the sprite sheet are extracted. Executables, paths that leave the pet folder, oversized files and zip bombs are rejected.
- **Found a security problem?** Please report it privately as described in [SECURITY.md](SECURITY.md), not in a public issue.

## Uninstall

1. In the pet menu, turn off **Approval alerts (hooks)** and **Start at login**. This removes the hooks from Claude, Codex, and Gemini CLI.
2. Choose **Quit**.
3. Delete the program folder and the `.claude-pet` folder in your user folder.

## Run from source

Requires [Node.js](https://nodejs.org/) 18 or later. On first run, Electron is installed into `~/.claude-pet/runtime`.

```powershell
node launch.js            # run (on macOS you can also double-click "펫 실행.command")
node launch.js --demo     # preview with fake sessions
node --test               # tests
node tools/package.js --platform=win      # build the Windows zip and the update zip into ~/.claude-pet/dist (on macOS, downloads the official Electron for Windows once)
node tools/package.js --platform=mac      # build the macOS zips (downloads the official Electron for macOS once)
```

To publish a new version, raise the version in `package.json`, build the zips, and attach `AIPet-<version>-win-x64.zip`, `AIPet-<version>-app.zip`, and `SHA256SUMS.txt` to the release. Installed pets update themselves only when `app.zip` and `SHA256SUMS.txt` are there.

The internal design notes are in Korean: [docs/DEVELOPMENT.ko.md](docs/DEVELOPMENT.ko.md).

## Good to know

- **Claude**: shows Claude Code sessions only (desktop app Code tab, CLI, IDE extensions). Regular chats are not shown. Opening a session works exactly only for sessions created in the Claude desktop app.
- **Codex**: reads session history from the Codex app and CLI. If you pick up a thread from days ago, the pet can take about a minute to find it.
- **Gemini CLI**: only Gemini CLI is supported. The Antigravity app stores its history in another format and is not shown.
- The pet's UI is available in English and Korean. Session titles you wrote stay as you wrote them.
- This is a personal project, so replies to issues can take some time. When you attach a log (`~/.claude-pet`), remove your session titles first.

## License

[MIT](LICENSE). This covers everything in this repository, including the Mochi pet.
