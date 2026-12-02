# Security / 보안

## Reporting a problem

Please **do not** open a public issue for a security problem.
Use **Security → Report a vulnerability** on this repository instead. Only the maintainer can see the report.

Please include:

- The AI Pet version and your OS
- What can happen and how to reproduce it

Do not include your session titles, passwords, tokens or other private data.
This is a personal project, so a reply can take some days.

## Supported versions

Only the latest release gets fixes. A fix comes as a new release; published files are never replaced.

## Check your download

Download AI Pet only from this repository's [Releases](../../releases) page.
The program is not code-signed, so compare the SHA-256 in the release notes before you run it:

```powershell
Get-FileHash .\AIPet-<version>-win-x64.zip
```

## What the program does

See the security section of the [README](README.md#what-the-program-does-security).
In short: it reads the Claude Code, Codex, and Gemini CLI session history on your computer, adds hooks to their settings files (after a backup, keeping other hooks), and connects to the internet only to check GitHub for new versions and, if you turn on "Check usage" in the Usage window (off by default), to ask `api.anthropic.com` (Claude) or `cloudcode-pa.googleapis.com` (Gemini CLI) for your usage with the sign-in that tool saved on your computer. Downloaded updates are checked against the release's `SHA256SUMS.txt` before they are used.

---

## 보안 문제 알리기

보안 문제는 공개 이슈로 올리지 **마세요**. 이 저장소의 **Security → Report a vulnerability**로 알려 주세요. 관리자만 볼 수 있습니다.

버전과 운영체제, 무엇이 일어날 수 있는지와 재현 방법을 적어 주세요. 세션 제목, 비밀번호, 토큰 같은 개인 정보는 넣지 마세요.
개인 프로젝트라 답이 며칠 걸릴 수 있습니다.

최신 Release만 고칩니다. 고친 내용은 새 버전으로 올리고, 이미 올린 파일을 바꿔치기하지 않습니다.
프로그램은 이 저장소의 [Releases](../../releases)에서만 받고, Release에 적힌 SHA-256과 비교해 확인하세요.

프로그램은 이 PC의 Claude Code, 코덱스, Gemini CLI 세션 기록을 읽고, 각 도구의 설정 파일에 훅을 등록합니다(백업 후, 다른 훅 유지). 인터넷은 GitHub에서 새 버전을 확인하고 받을 때와, 사용량 창에서 "조회 켜기"를 켰을 때(처음에는 꺼짐) 그 도구가 이 PC에 남긴 로그인 정보로 `api.anthropic.com`(Claude)이나 `cloudcode-pa.googleapis.com`(Gemini CLI)에 사용량을 물을 때만 쓰며, 받은 파일은 Release의 `SHA256SUMS.txt`와 맞춰 본 뒤에만 씁니다.
