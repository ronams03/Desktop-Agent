# AgentDesk — Complete Guide

> **What it is, what language it is written in, how to use it, and how to run it step by step.**
>
> Documentation for the project in `C:\xampp\htdocs\agentdesk`.

---

## 📸 Image Preview

### 1. The AgentDesk desktop

The dark "desktop" with the app dock on the left, the floating AI bubble on the
right edge, and the status bar (permission mode + clock) at the bottom.

![AgentDesk desktop](docs/preview.png)

### 2. The floating bubble chat

Click the glowing bubble on the right edge and the messenger-style chat panel
opens. This is where you talk to the agent, watch it work, and approve risky
actions inline.

![AgentDesk chat bubble and chat panel](docs/preview-chat.png)

### 3. The built-in Terminal app

One of the six desktop apps. It is sandboxed to the agent workspace and shows
both your commands and the commands the agent runs.

![AgentDesk terminal app](docs/preview-terminal.png)

> Screenshots above were captured from the running app (`npm run dev`) and live
> in the [`docs/`](docs/) folder. Re-capture them any time you want a fresh
> picture.

---

## ❓ What Is It?

**AgentDesk is a web desktop that is operated by a real AI agent.**

It is a browser-based "OS-style" workspace where an LLM can actually *do*
things on your machine — run shell commands, write and execute scripts, read
and edit files, browse web pages and open/close app windows — while a
guardrails system keeps it under control.

| | |
| --- | --- |
| **Name** | AgentDesk (v1.1.0) |
| **Type** | Next.js web app packaged as a Windows desktop app (Electron) |
| **Runs on** | Windows (also macOS/Linux for the web build) |
| **Needs a real model?** | Yes — it talks to a live OpenAI-compatible API. No canned/demo replies. |
| **API keys** | Stored server-side in `data/settings.json`, always masked before reaching the browser |
| **Desktop apps** | Terminal, Files, Browser, Editor, Audit Log, Settings |
| **Safety** | 3 permission modes + a hard-block checklist + full audit log |

### The pieces you see

- **Floating bubble chat** — always-on-top circle at the screen edge. Click it
  to open the chat, drag it anywhere, and it shows a badge for unread messages
  and wiggles when the agent needs your approval.
- **Desktop apps** — six windows in the dock: Terminal, Files, Browser,
  Editor, Audit Log, Settings.
- **Permission mode chip** — bottom right (`Ask first` / `Auto` / `Full access`).
  Click it to jump to Settings.
- **Guardrails** — destructive commands, privilege escalation and network
  commands from the terminal are hard-blocked in every mode.

### What the agent can actually do

| Tool | What it does |
| --- | --- |
| `terminal` | Runs shell commands (Git Bash on Windows, PowerShell fallback) — scripts, `python`, `node`, `git` |
| `read_file` / `write_file` / `list_dir` | Works with files inside the sandboxed workspace |
| `browse` | Opens a URL and reads it in reader mode (scripts/styles stripped) |
| `app_control` | Opens, focuses and closes desktop windows |

### Where your data lives

| Thing | Dev mode | Packaged `.exe` |
| --- | --- | --- |
| Settings + saved API key + audit log | `C:\xampp\htdocs\agentdesk\data\` | `%APPDATA%\AgentDesk\data\` |
| Agent sandbox (workspace) | `C:\xampp\htdocs\agentdesk\workspace\` | `%APPDATA%\AgentDesk\workspace\` |
| Runtime logs | – | `%APPDATA%\AgentDesk\logs\` |

---

## 🧬 What Language Is It Written In?

**Primary language: TypeScript (~100% of the application code).**

| Layer | Language / Technology | Where |
| --- | --- | --- |
| UI + app logic | **TypeScript 7.1.2** + **React 19.3** | `src/**/*.tsx` |
| Web framework | **Next.js 16.5.3** (App Router, Turbopack) | `next.config.ts`, `src/app/` |
| API backend | **TypeScript** (Next.js route handlers) | `src/app/api/*/route.ts` |
| Agent brain | **TypeScript** — OpenAI-compatible streaming client, tool calling, retries, risk classifier | `src/lib/agent/*.ts` |
| Styling | **CSS** (plain CSS with custom properties, no framework) | `src/app/globals.css` |
| Desktop shell | **JavaScript** (Electron main process) | `electron/main.js`, `electron/splash.html` |
| Build/packaging scripts | **JavaScript** (Node) | `scripts/build-portable.js`, `scripts/prepare-standalone.js` |
| Installer | **NSIS** script | `build/portable.nsi` |
| Icons | PNG / ICO | `build/icon.png`, `build/icon.ico` |
| Runtime | **Node.js ≥ 20.9** (Next.js 16 requirement) | — |

### Project layout

```
agentdesk/
├─ src/
│  ├─ app/
│  │  ├─ page.tsx            entry page
│  │  ├─ layout.tsx          root layout
│  │  ├─ globals.css         all styling
│  │  └─ api/                backend routes (chat, fs, browse, models, settings, audit, tools)
│  ├─ components/            desktop, windows, bubble chat, apps, settings
│  └─ lib/
│     ├─ agent/              guardrails, tools, llm client, store, types, defaults
│     └─ client/             client-side window manager + chat engine
├─ electron/                 Electron main process + splash screen
├─ scripts/                  standalone prep + portable .exe builder
├─ build/                    icons + NSIS installer script
├─ data/                     settings.json (saved provider key) + audit.jsonl
├─ workspace/                agent sandbox (seeded on first boot)
├─ docs/                     screenshots used by this guide
└─ package.json              scripts + dependencies
```

### API routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/chat` | POST | SSE agent loop — one step per request, real model only |
| `/api/tools/execute` | POST | Guardrail gate: classify → ask? → execute → audit |
| `/api/settings` | GET/POST | Persist settings (API key masked on GET) |
| `/api/models` | GET | Proxy for `GET {baseUrl}/models` (the "Fetch & test" button) |
| `/api/fs` | GET/POST/DELETE | Files + editor backend (sandboxed) |
| `/api/browse` | POST | Reader-mode web fetch |
| `/api/audit` | GET | Audit log entries |

---

## 🕹️ How to Use It (step by step)

### Step 1 — Start the app

Either run the web version (`npm run dev`, see next section) or double-click
`dist\AgentDesk.exe`. A dark splash appears while the embedded server boots.

### Step 2 — Connect an AI provider

AgentDesk has **no offline demo mode**. On a fresh install the chat says
*"No AI provider connected"* and links straight to the provider settings.

1. Click the **floating bubble** → **Settings** (gear icon in the chat header)
   *or* open the **Settings** app from the desktop dock → **AI Provider** tab.
2. Pick a **preset**:

   | Preset | Base URL | API key needed? | Notes |
   | --- | --- | --- | --- |
   | NVIDIA NIM (default) | `https://integrate.api.nvidia.com/v1` | Yes | Free key from [build.nvidia.com](https://build.nvidia.com) (`nvapi-…`) |
   | OpenAI | `https://api.openai.com/v1` | Yes | `sk-…` |
   | Groq | `https://api.groq.com/openai/v1` | Yes | Very fast inference |
   | Together AI | `https://api.together.ai/v1` | Yes | Open-weight models |
   | Ollama (local) | `http://localhost:11434/v1` | No | Start Ollama first |
   | LM Studio (local) | `http://localhost:1234/v1` | No | Start the local server first |
   | Custom OpenAI-compatible | *your URL* | Optional | Any `/chat/completions` + `/models` endpoint |

3. Paste the **API key**.
4. Press **Fetch & test** — this calls `{baseUrl}/models` and lists every model
   your key can actually use (availability changes over time, so always test).
5. Choose a **model** from the dropdown (default: `minimaxai/minimax-m3.1-flash`).
6. Press **Save**.

> **Zero-config alternative:** if no key is saved, the server picks one up from
> the environment and never writes it to disk:
> `AGENTDESK_API_KEY` (or a `DESKTOP_AGENT_PROVIDER_KEY*` variable), with the
> preset inferred from the key prefix (`nvapi-` → NVIDIA, `gsk_` → Groq,
> `sk-` → OpenAI). Optional overrides: `AGENTDESK_PRESET`, `AGENTDESK_BASE_URL`,
> `AGENTDESK_MODEL`. Saved settings always win over the environment.

### Step 3 — Pick a permission mode

**Settings → Agent & Access → Permission mode**

| Mode | Behaviour |
| --- | --- |
| **Ask first** | Confirms everything risky; read-only calls may still auto-run |
| **Auto** *(default)* | Safe actions run instantly, risky ones pop an approval card |
| **Full access** | No confirmations, maximum autonomy (hard blocks still apply) |

Also on that tab: **Max steps** (tool-calling rounds per instruction, default 12).

### Step 4 — Talk to the agent

1. Click the bubble → the chat panel opens.
2. Type in the box at the bottom (**Enter** sends, **Shift+Enter** = new line)
   or click one of the suggestion chips:
   - *List the files in the workspace*
   - *Analyse `data/stats.csv` and summarise the trends*
   - *Run `check.sh` and explain the output*
   - *Create a file called `ideas.md` with 3 project ideas*
   - *Browse example.com and tell me what it is*
3. Watch the tool calls stream in. Risky ones show an approval card with
   **Approve once**, **Always this session**, or **Deny**.

### Step 5 — Use the desktop apps

- **Terminal** — type commands directly; agent-run commands appear here too.
- **Files** — browse the sandboxed workspace, create/delete files.
- **Editor** — open, edit and save any workspace file.
- **Browser** — reader-mode web fetch.
- **Audit Log** — every tool call with decision, risk and duration.
- **Settings** — provider, access, guardrails, appearance, export/import.

### Step 6 — Review what happened

Open the **Audit Log** app (or `data\audit.jsonl`) to see every tool call the
agent made, whether it was allowed/asked/blocked, and how long it took.

---

## 🚀 How to Run It — Step by Step

### Prerequisites

| Requirement | Version | Check with |
| --- | --- | --- |
| Node.js | **≥ 20.9** (Next.js 16 needs it) | `node -v` |
| npm | 9+ (ships with Node) | `npm -v` |
| Git Bash *(optional)* | any recent Git for Windows | `C:\Program Files\Git\bin\bash.exe` |
| Python / Node *(optional)* | for running scripts the agent writes | `python --version` |

> **Note:** XAMPP/Apache is **not** required. Even though the project lives in
> `C:\xampp\htdocs\agentdesk`, it is a standalone Node.js application, not a
> PHP site. You can still serve it through Apache later with a proxy, but the
> normal way is `npm` or the packaged `.exe`.

---

### Option A — Development mode (browser at http://localhost:3000)

```powershell
# 1. Open PowerShell / CMD
cd C:\xampp\htdocs\agentdesk

# 2. Install dependencies (once, or after package.json changes)
npm install

# 3. Start the dev server (Turbopack, hot reload)
npm run dev

# 4. Open the browser
start http://localhost:3000
```

- The server listens on **http://localhost:3000**.
- Edit any file under `src/` and the page hot-reloads.
- Stop the server with **Ctrl + C**.

Useful variants:

```powershell
npm run build                # production build (standalone output)
npm run start                # serve the production build on port 3000
npm run prepare:standalone   # copy static assets + runtime node_modules for Electron
npm run desktop:dev          # build + prepare + run the Electron shell
npm run dist                 # build the portable Windows .exe
```

---

### Option B — Production build served by Next.js

```powershell
cd C:\xampp\htdocs\agentdesk
npm install
npm run build
npm run start
# → http://localhost:3000
```

`npm run build` emits a **standalone** server in `.next\standalone\`, which is
what the packaged desktop app embeds.

---

### Option C — Windows desktop app (`AgentDesk.exe`)

**Run the already-built one** (if `dist\AgentDesk.exe` exists):

```powershell
C:\xampp\htdocs\agentdesk\dist\AgentDesk.exe
```

Or just double-click it in Explorer. A dark splash shows while the embedded
server starts.

**Build it from source:**

```powershell
cd C:\xampp\htdocs\agentdesk
npm install
npm run dist
```

That single command runs: `next build` → `prepare:standalone` →
`electron-builder --win --x64 --dir` → `node scripts/build-portable.js`, and
produces `dist\AgentDesk.exe` (a single portable executable, ~375 MB).

**Developer workflow (step by step):**

```powershell
npm run build                                   # next build (standalone output)
npm run prepare:standalone                      # copy static/public + runtime node_modules
npm run desktop:dev                             # run Electron against .next/standalone
npx electron-builder --win --x64 --dir          # stage dist\win-unpacked
node scripts\build-portable.js                  # compile dist\AgentDesk.exe from win-unpacked
```

**How the packaged app behaves**

- Self-contained: no Node.js install needed on the target machine.
- First launch unpacks the runtime once into
  `%LOCALAPPDATA%\AgentDesk\<version-hash>\` (~15 s, silent); later launches
  start straight from there (~6 s).
- Launching it twice is safe — extraction is mutex-guarded and Electron's
  single-instance lock focuses the existing window.
- Old `<version-hash>` folders can be deleted while the app is closed.
- Settings, workspace and logs live in `%APPDATA%\AgentDesk`.
- The terminal tool uses **Git Bash** if installed, otherwise **PowerShell**.
- No code-signing certificate is configured, so Windows SmartScreen may show
  *"Windows protected your PC"* the first time → **More info → Run anyway**.

---

### Environment variables (optional)

| Variable | Purpose |
| --- | --- |
| `AGENTDESK_API_KEY` | Provider key used when no key is saved in Settings |
| `AGENTDESK_PRESET` | Force a preset (`nvidia`, `openai`, `groq`, `ollama`, …) |
| `AGENTDESK_BASE_URL` | Override the provider base URL |
| `AGENTDESK_MODEL` | Override the model id |
| `AGENTDESK_HOME` | Move `data/` + `workspace/` to another writable folder |

```powershell
# Example: run with an environment key, nothing saved to disk
$env:AGENTDESK_API_KEY = "nvapi-xxxxxxxx"
$env:AGENTDESK_PRESET = "nvidia"
$env:AGENTDESK_MODEL   = "minimaxai/minimax-m3.1-flash"
npm run dev
```

---

## 🛡️ Guardrails & Safety

**Hard-block checklist** (Settings → Guardrails) — enforced on **every** tool
call, regardless of permission mode:

- Destructive shell commands: `rm -rf`, `mkfs`, direct block-device writes,
  fork bombs, `shutdown`, …
- Privilege escalation: `sudo`, `su`, system package installs
- Network commands in the terminal: `curl`, `wget`, `http`, `ping`, `nc`,
  `telnet`, `ssh`, `scp`, `sftp`, `rsync`
- Filesystem sandboxing (the agent is confined to the workspace)
- Confirmation before file writes and before opening web pages
- Every action is written to the audit log

**Reliability**

- Transient upstream failures (HTTP 429/500/502/503/504, network errors) are
  retried up to 3 times with backoff. Deterministic errors (bad key, unknown
  model) fail immediately with the provider's own message.
- The agent loop stops when the model stops, an error occurs, or the step limit
  (default 12) is reached. An empty model reply produces an explicit note
  instead of a blank bubble.

---

## 🩺 Troubleshooting

| Symptom | Fix |
| --- | --- |
| Chat says *"No AI provider connected"* | Settings → AI Provider → preset + key → **Fetch & test** → **Save** |
| **Fetch & test** returns no models | Wrong base URL / expired key; confirm the endpoint exposes `/models` |
| Agent asks for approval on everything | Switch to **Auto** or **Full access** in Settings → Agent & Access |
| `terminal` tool says bash not found | Install Git for Windows, or let it fall back to PowerShell automatically |
| Port 3000 already in use | Stop the other process, or run `npx next dev -p 3001` |
| Packaged `.exe` shows SmartScreen warning | Expected — click **More info → Run anyway** (no signing cert) |
| First `.exe` launch is slow (~15 s) | Runtime unpacks once into `%LOCALAPPDATA%\AgentDesk\`; later launches are ~6 s |
| Agent can't see my files | The sandbox is `workspace\` only — put the files there (or in `%APPDATA%\AgentDesk\workspace\` for the `.exe`) |
| Want to reset everything | Close the app, delete `%APPDATA%\AgentDesk` (packaged) or `data\` + `workspace\` (dev), then relaunch |

---

## 📄 Related files

| File | What it holds |
| --- | --- |
| [`README.md`](README.md) | Original project README (architecture, guardrails, provider details) |
| [`docs/preview.png`](docs/preview.png) | Desktop screenshot used in this guide |
| [`docs/preview-chat.png`](docs/preview-chat.png) | Chat panel screenshot used in this guide |
| [`docs/preview-terminal.png`](docs/preview-terminal.png) | Terminal app screenshot used in this guide |
| [`AGENTS.md`](AGENTS.md) | Rules the Next.js CLI writes for AI agents working in this repo |
| `data/settings.json` | Saved settings (API key masked in the UI) |
| `workspace/` | The agent's sandboxed working directory |
