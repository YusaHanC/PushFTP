<div align="center">

# ⚡ PushFTP

**Deploy PHP, HTML, CSS, and web projects to FTP / FTPS / SFTP just like `git push`.**

*Only changed files are uploaded. Every push can carry a note like a commit message. Your live site reloads itself after `Ctrl+S`. AI assistants can deploy through the CLI or the built-in MCP server.*

<p>
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Electron-35-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/Protocols-FTP%20%7C%20FTPS%20%7C%20SFTP-22C55E?style=flat-square" alt="Protocols" />
  <img src="https://img.shields.io/badge/AI-CLI%20%2B%20MCP-8B5CF6?style=flat-square" alt="AI Ready: CLI and MCP" />
  <img src="https://img.shields.io/badge/Languages-TR%20%7C%20EN-F59E0B?style=flat-square" alt="Languages" />
  <img src="https://img.shields.io/badge/Telemetry-Zero-10B981?style=flat-square" alt="Zero Telemetry" />
  <img src="https://img.shields.io/badge/License-Non--Commercial-EF4444?style=flat-square" alt="Non-Commercial License" />
</p>

**[English](README.md)** · **[Türkçe (README.tr.md)](README.tr.md)** · **[License](LICENSE)** · **[Commercial Inquiry](mailto:support@yusahancig.com.tr)**

</div>

---

## In One Sentence

PushFTP looks at your project folder, finds the files you added, changed, or deleted since the last deploy, and sends **only those** to your hosting over FTP, FTPS, or SFTP. You can run it from the terminal, from a small desktop app, or let an AI assistant run it for you.

---

## 🎯 What Problem Does PushFTP Solve?

Platforms like Vercel or Netlify let Next.js/React developers publish in seconds with `git push`.
**But millions of websites still run on classic shared hosting (cPanel, Plesk, DirectAdmin, InfinityFree, etc.) with PHP, HTML, CSS, JavaScript, WordPress, or static files.** There, every small edit turns into a slow, error-prone routine:

| Classic FTP Pain Point | How PushFTP Solves It |
| :--- | :--- |
| Opening FileZilla and trying to remember which 3 files you edited | **SHA-256 + Git Diff Tracking:** finds **added (`+`), modified (`~`), and deleted (`-`)** files automatically. |
| Re-uploading thousands of unchanged assets and `vendor/` files | **Incremental Uploads:** unchanged files are skipped. |
| Accidentally uploading `.env`, `.git/`, or local secrets | **Built-in Ignore Safety:** `.git/`, `.env`, `.pushftp.credentials.json`, `.gitignore`, and `.ftpignore` rules are respected. |
| Wrong remote folder (creating `/public_html` on an `/htdocs` server) | **Read-Only Server Folder Detection:** inspects the real layout (`/htdocs`, `/public_html`, `/httpdocs`, `/www`, `/`) without creating folders. |
| "What did I deploy last Tuesday, and why?" | **Push Notes:** every push can carry a short note, like a commit message. History shows the note and the exact files that went out. |
| Pressing refresh in the browser after every upload | **Live Preview:** a preview window shows your real site and reloads itself after each automatic push. |
| Every project needs a different setup (WordPress, Laravel, Vite, Next…) | **Per-Project Detection:** a new project gets the right upload folder, build command, and ignore rules for its type. |
| Breaking production with no quick way back | **Git Commit Rollback:** syncs the server back to any earlier commit. |
| AI coding assistants unable to deploy to classic FTP hosting | **AI-Ready CLI (`--yes`, `--json`) and an MCP server (`pushftp mcp`):** Claude Code, Cursor, Antigravity, Codex, Windsurf, and others can inspect, dry-run, and deploy safely. |

---

## 🛠️ What Is It Used For?

- **PHP, HTML, CSS, JS, WordPress, and Laravel sites** on standard FTP, FTPS (TLS), or SFTP (SSH) hosting.
- **Projects with a build step** (Vite, Next.js static export, Nuxt generate, Astro, Angular, SvelteKit static, Gatsby, Eleventy, CRA, Vue CLI): PushFTP runs the build and uploads the output folder.
- **Solo developers and students** who want Git-like deployment speed without paying for cloud hosting or CI.
- **AI-assisted coding**, where an assistant edits files locally and pushes only what changed, with a note that says why.

---

## 🧭 Architecture Overview

```mermaid
flowchart LR
  A["Local Project<br/>(PHP / HTML / CSS / Git)"] -->|SHA-256 & Git Diff| B["PushFTP Core Engine"]
  B -->|CWD + STOR / DELE| D["FTP · FTPS · SFTP Server<br/>(/htdocs, /public_html, /)"]
  B -->|Dry Run / JSON| C["Terminal CLI"]
  B -->|stdio JSON-RPC| M["MCP Server<br/>(Claude Code, Cursor, …)"]
  B -->|AES-256-GCM Local Key| E["~/.pushftp/local.key"]
  A -.->|Ctrl+S Live Watch| B
  D -.->|reload after push| P["Live Preview window"]
```

---

## 📦 Installation

### Windows: one click

1. Install **Node.js 20 or newer** from [nodejs.org](https://nodejs.org).
2. Download or clone this repository.
3. Double-click **`PushFTP.bat`**.

The first run installs the dependencies and builds the app (a few minutes, once). After that the app opens in a second, and it rebuilds itself when the source changes. To open a specific website, **drag its folder onto `PushFTP.bat`**. Without a folder, the app reopens the project you used last.

For the terminal CLI and the MCP server, follow the manual steps below.

### 1. Prerequisites
- **Node.js `>= 20`** ([nodejs.org](https://nodejs.org))
- **Git** (optional: PushFTP also works in plain Folder Mode without Git)

### 2. Clone and Build

```bash
git clone https://github.com/<your-username>/pushftp.git
cd pushftp
npm install
npm run build
```

> **Windows / npm 11+ note:** if `npm` skipped Electron's postinstall (`electron.exe` was not downloaded), run:
> ```bash
> node node_modules/electron/install.js
> ```
> *(If you only want the terminal CLI and the MCP server, install with `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install`.)*

### 3. Make `pushftp` Available Everywhere (Optional)

```bash
npm link
pushftp --help
```

*(Without `npm link`, run `node path/to/pushftp/bin/pushftp.js …` instead.)*

---

## 🚀 Quick Start (2 minutes)

```bash
cd my-website
pushftp init                          # asks for host, user, password; detects the server folder and your project type
pushftp status                        # what changed since the last deploy?
pushftp push --dry-run                # preview, touches nothing
pushftp push -m "Update menu prices"  # upload only the changed files, with a note
pushftp history                       # notes, files, commits, timings
```

Prefer clicking? Run `pushftp ui` in the project folder.

---

## 💻 Terminal CLI

| Command | Flags | Description |
| :--- | :--- | :--- |
| `pushftp init` | `-d <dir>`, `-y`, `--json`, `--protocol`, `--host`, `--port`, `--user`, `--password`, `--key`, `--remote`, `--local`, `--site <url>`, `--delete-removed`, `--no-gitignore`, `--insecure-tls`, `--test` | Configure FTP/FTPS/SFTP for this project (interactive or headless). |
| `pushftp test` | `-d <dir>`, `--json` | Test the connection and detect web roots (`/htdocs`, `/public_html`, …) without creating folders. |
| `pushftp status` | `-d <dir>`, `--json` | Branch/commit info, last deploy time, pending file changes. |
| `pushftp diff` | `-d <dir>`, `--json` | The exact files waiting to be uploaded or deleted. |
| `pushftp push` *(alias `deploy`)* | `-d <dir>`, `-m <note>`, `-y`, `--dry-run`, `--force`, `--commit <ref>`, `--json` | Deploy changed files. `-m` stores a note in history; `--force` re-uploads every tracked file. |
| `pushftp watch` | `-d <dir>`, `-m <note>` | Deploy automatically on every save (`Ctrl+S`). `-m` is added to each automatic push. |
| `pushftp history` | `-d <dir>`, `--json` | Deploy history with notes, files, commit SHAs, counts, and duration. |
| `pushftp rollback <commit>` | `-d <dir>`, `-m <note>`, `-y`, `--json` | Sync the server back to an earlier Git commit. |
| `pushftp hook <install\|remove\|status> [type]` | `-d <dir>` | Manage automatic `post-commit` or `pre-push` Git hooks. |
| `pushftp mcp` | `-d <dir>` | Start the MCP server (stdio) for AI assistants. |
| `pushftp lang [tr\|en]` | — | Switch CLI and desktop UI language. |
| `pushftp ui [dir]` | — | Open the desktop UI for `[dir]`. |

> **Git Bash on Windows:** Git Bash rewrites arguments such as `/htdocs` into `C:/Program Files/Git/htdocs`. PushFTP undoes this for `--remote`. For other tools, prefix the command with `MSYS_NO_PATHCONV=1`.

---

## 📝 Push Notes (like commit messages)

Every push can carry a short note (up to 500 characters) that answers "what changed?". It is saved in `.pushftp.state.json` together with the list of files that went to the server (up to 200 per push).

- **Desktop UI:** type the note in the box above the push button. `Ctrl+Enter` pushes.
- **CLI:** `pushftp push -m "Fix contact form validation"`. In an interactive terminal without `-m`, PushFTP asks for a note (Enter skips it).
- **Watch mode:** `pushftp watch -m "Homepage redesign"` tags every automatic push of that session.
- **History:** `pushftp history` and the **History** tab show the note (or the Git commit message if there is no note), an `auto` tag for pushes started by a save, and the uploaded/deleted files.

---

## 🔄 Live Preview: your site refreshes itself

You save a file, the change goes to the server, and the page reloads. No FTP client, no refresh button.

1. Set the public address of your site: **Settings → Site URL** in the desktop UI, or `pushftp init --site https://example.com`.
2. On the **Deploy** tab, click **Live Preview**. A window opens with your real site and **Auto-Push** turns on.
3. Edit and press `Ctrl+S`. PushFTP uploads the changed files, then reloads the preview window with the cache bypassed. The window title shows the time of the last reload.

Live Preview is part of the desktop UI. In the terminal, `pushftp watch` pushes on every save, but you refresh the browser yourself. Links that leave your site open in your normal browser. Switching to another project turns Auto-Push off.

---

## 🧩 Settings That Fit Each Project

When a folder has no `pushftp.json` yet, PushFTP looks at the files and fills in the upload folder, the build command, and the ignore rules for that kind of project. The Settings tab shows what it found before you save. An existing `pushftp.json` is never overwritten, and FTP settings and credentials are stored per project.

| Detected project | Upload folder | Build | Also ignored |
| :--- | :--- | :--- | :--- |
| WordPress | `.` | — | `wp-config.php`, `wp-content/uploads/`, `wp-content/cache/`, `wp-content/upgrade/`, `wp-content/debug.log` |
| Laravel | `.` | — | `storage/logs/`, `storage/framework/{cache,sessions,views}/`, `tests/` |
| Next.js (static export) | `out` | `build` script | — |
| Nuxt | `.output/public` | `generate` (or `build`) | — |
| Vite / Vue CLI / Astro | `dist` | `build` script | — |
| Angular | `dist/<project>/browser` (from `angular.json`) | `build` script | — |
| SvelteKit (static) / CRA | `build` | `build` script | — |
| Gatsby | `public` | `build` script | — |
| Eleventy | `_site` | `build` script | — |
| Plain PHP or static HTML | `.` | — | `package.json`, `package-lock.json` (if present) |

Every project also ignores `node_modules/`, `.env`, and `.env.*`. Build commands use your package manager (`npm`, `pnpm`, `yarn`, or `bun`, picked from the lockfile).

Switching between projects is fast: as long as a file keeps its size and modification time, PushFTP reuses the hash from the last deploy instead of reading the file again. Files saved a moment ago are always read.

---

## 🤖 Using PushFTP with AI Assistants

An AI assistant (Claude Code, Cursor, Antigravity, Codex, Copilot, Windsurf, or a CI script) can deploy your site in two ways. Both use the same engine and the same safety rules.

| | **MCP server** (recommended) | **CLI with `--json` / `--yes`** |
| :--- | :--- | :--- |
| How the AI calls it | As tools: `pushftp_status`, `pushftp_push`, … | As shell commands: `pushftp push --yes --json` |
| Setup | Add `pushftp mcp` to the assistant once | Nothing, if the assistant can run a terminal |
| Push note | `message` is required for a real push | Pass `-m "…"` |
| Best for | Chat-based assistants and editors | Agents with a terminal, CI, scripts |

**Credentials never go through the AI.** You enter the FTP password once with `pushftp init` or the desktop UI (it is stored encrypted on your machine), or set `PUSHFTP_PASSWORD` in the environment. The assistant does not need to see it.

### Option A: MCP server (`pushftp mcp`)

`pushftp mcp` starts a [Model Context Protocol](https://modelcontextprotocol.io) server over stdio. The assistant gets these tools:

| Tool | What it does | Changes the server? |
| :--- | :--- | :--- |
| `pushftp_status` | Configuration summary and pending `+ / ~ / -` files | No |
| `pushftp_push` | Uploads changed files. `message` is required unless `dryRun: true`. `force: true` re-uploads everything. | Yes |
| `pushftp_history` | Recent deploys with notes and files (`limit`, default 10) | No |
| `pushftp_test_connection` | Logs in and lists likely web-root folders | No |
| `pushftp_rollback` | Syncs the server back to a Git commit (`commit`, optional `message`) | Yes |

Every tool takes an optional `dir`. Relative paths are resolved from the folder the server was started in (or from `--dir`).

**Claude Code** (run inside your website folder):

```bash
claude mcp add --transport stdio pushftp -- pushftp mcp
# Share it with the team through .mcp.json:
claude mcp add --scope project --transport stdio pushftp -- pushftp mcp
```

**Cursor** (`.cursor/mcp.json`), **Claude Desktop** (`claude_desktop_config.json`), **Antigravity**, **Windsurf**, and other MCP clients use the same JSON:

```json
{
  "mcpServers": {
    "pushftp": {
      "command": "pushftp",
      "args": ["mcp", "--dir", "/path/to/my-website"]
    }
  }
}
```

> **Windows:** some clients cannot start `pushftp.cmd` (the `npm link` shim) directly. Call Node instead:
> `"command": "node", "args": ["C:/path/to/pushftp/bin/pushftp.js", "mcp", "--dir", "C:/path/to/my-website"]`

Then simply ask: *"Deploy my changes to the hosting."* The assistant checks the status, can dry-run first, and pushes with a note that describes the change.

### Option B: CLI with `--json` and `--yes`

- Interactive prompts freeze automated shells: `--yes` (`-y`) skips them.
- Colored logs are hard to parse: `--json` prints clean JSON for `init`, `test`, `status`, `diff`, `push`, `history`, and `rollback`.
- A real push from a non-interactive shell needs `--yes`, so nothing is deployed by accident.

```bash
# 1. What changed since the last deploy?
pushftp status --json

# 2. Preview without touching the server
pushftp push --dry-run --json

# 3. Deploy with a note that says what changed
pushftp push --yes --json -m "Add pricing section to homepage"

# 4. If something breaks, go back to a known-good commit
pushftp rollback <commit-sha> --yes --json -m "Revert pricing section"
```

**First-time setup by an agent** (password from the environment, so it does not stay in shell history):

```bash
# PowerShell
$env:PUSHFTP_PASSWORD="your-ftp-password"
pushftp init --yes --protocol ftp --host ftp.example.com --user myuser --test --json

# Bash / Zsh
PUSHFTP_PASSWORD="your-ftp-password" pushftp init --yes --protocol ftp --host ftp.example.com --user myuser --remote /htdocs --site https://example.com --test --json
```

<details>
<summary><b><code>pushftp status --json</code> output</b></summary>

```json
{
  "initialized": true,
  "projectDir": "/path/to/my-php-site",
  "hasCredentials": true,
  "config": {
    "protocol": "ftp",
    "host": "ftp.example.com",
    "port": 21,
    "remotePath": "/htdocs",
    "localDir": "."
  },
  "changes": [
    { "path": "index.php", "kind": "modified", "size": 2048 },
    { "path": "assets/app.css", "kind": "added", "size": 1024 }
  ],
  "unchangedCount": 14,
  "uploadBytes": 3072
}
```

</details>

<details>
<summary><b><code>pushftp push --yes --json -m "…"</code> output (shortened)</b></summary>

```json
{
  "success": true,
  "dryRun": false,
  "uploaded": ["assets/app.css", "index.php"],
  "deleted": [],
  "skipped": 14,
  "bytesTransferred": 3072,
  "durationMs": 842,
  "historyEntry": {
    "message": "Add pricing section to homepage",
    "uploadedCount": 2,
    "deletedCount": 0,
    "files": [
      { "path": "assets/app.css", "kind": "added" },
      { "path": "index.php", "kind": "modified" }
    ]
  }
}
```

</details>

### Ready-to-Paste AI Rule (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`)

```markdown
## FTP Deployment (PushFTP)
- If the PushFTP MCP tools are available, use them: pushftp_status, then pushftp_push with a short `message`.
- Otherwise use the CLI: `pushftp status --json`, then `pushftp push --dry-run --json`.
- Deploy with a note that says what changed: `pushftp push --yes --json -m "<what changed>"`.
- If the project is not configured, ask me to run `pushftp init`. Never ask for the FTP password in chat.
- Never read, print, or commit `.pushftp.credentials.json` or `.pushftp.state.json`.
```

---

## 🖥️ Desktop UI

Start it with `PushFTP.bat` (Windows), `pushftp ui` in a project folder, or `npm start` from this repository.

- **Deploy:** live change list (`+` / `~` / `-`) that updates as you save, a note box, **Push**, **Dry Run**, **Push All**, **Auto-Push**, and **Live Preview**.
- **History:** every deploy with its note, an `auto` tag for save-triggered pushes, the files that were sent, and one-click **Rollback**.
- **Settings:** FTP / FTPS / SFTP setup, the detected project type, a **Detect** button that reads the server's folders without creating any, **Site URL** for Live Preview, `.gitignore` / `.ftpignore` support, and the Git hook toggle.

---

## 🔒 Security & Privacy

PushFTP collects **no data** and makes **no external network calls**. It only connects to the FTP/FTPS/SFTP server you configure (and, for Live Preview, opens the site URL you set).

- **Local encryption:** credentials are encrypted with `AES-256-GCM` using a key generated on your machine (`~/.pushftp/local.key`, `0600`) and stored in `.pushftp.credentials.json`.
- **Automatic `.gitignore` protection:** `.pushftp.credentials.json` and `.pushftp.state.json` are added to `.gitignore` and never uploaded.
- **Environment overrides:** `PUSHFTP_USERNAME`, `PUSHFTP_PASSWORD`, `PUSHFTP_PRIVATE_KEY`, `PUSHFTP_PASSPHRASE`.
- **MCP server:** tells assistants never to ask for passwords in chat or read the credentials file. It never returns credentials in tool results.

---

## 🛠️ Development

```bash
npm run typecheck   # Strict TypeScript checks (Node + React UI)
npm run build       # Compile Core/CLI/Electron/MCP + bundle the React renderer
npm test            # Unit, CLI, watcher, MCP, and localhost FTP server tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## 📜 License & Commercial Use

Copyright © 2026 **Yuşa Han Çığ**. All rights reserved.

- This project is published under a **Non-Commercial Source-Available License** ([`LICENSE`](LICENSE)).
- You may inspect, use, modify, and share it **strictly for personal, educational, and non-commercial purposes** while keeping the copyright notice.
- **Commercial use is prohibited** without a separate written commercial license.

📩 **For commercial licensing inquiries:** [support@yusahancig.com.tr](mailto:support@yusahancig.com.tr)

---

<div align="center">

<sub>Powered by <b>YusaHanC</b></sub>

</div>
