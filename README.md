# AgentDesk

A web desktop operated end-to-end by a **real AI agent** — with a guardrails
checklist, three permission modes, and a floating bubble chat.

The agent genuinely **does** things on the desktop: runs terminal commands,
writes & executes scripts, reads and edits files, browses web pages, and drives
every app window. Every model reply comes from a live model you configure — there
is no scripted demo fallback. If no provider is connected, the chat tells you
exactly what is missing and links straight to the provider settings.

## 📸 Preview

![AgentDesk desktop](docs/preview.png)

![AgentDesk chat bubble and chat panel](docs/preview-chat.png)

![AgentDesk terminal app](docs/preview-terminal.png)

> Screenshots live in [`docs/`](docs/). New to the project? Start with
> **[GUIDE.md](GUIDE.md)** — what AgentDesk is, what language it is written in,
> how to use it, and how to run it step by step.

## Quick start

1. Click the **floating bubble** (edge of the screen) to open the chat.
2. Make sure an AI provider is connected (see below). A fresh install with no
   saved key shows **"No AI provider connected"** with an *Open AI Provider
   settings* button instead of faking an answer.
3. Open **Settings → AI Provider** (or the button above), pick a preset, paste an
   API key, press **Fetch & test**, choose a model from the dropdown, then **Save**.
4. Ask the agent to do something — e.g. one of the suggestion chips.

### NVIDIA NIM (default preset)

- Preset: `NVIDIA NIM`
- Base URL: `https://integrate.api.nvidia.com/v1`
- API key: free one from <https://build.nvidia.com> (`nvapi-…`)
- Default model: `minimaxai/minimax-m3.1-flash` (fast, supports tool calls and
  streaming). Other verified models exposed by the key include
  `z-ai/glm-5.3-flash`, `nvidia/nemotron-3.5-super-vl-120b-a12b`,
  `qwen/qwen4-35b-a3b`, `nvidia/nemotron-3.5-lightning-30b-a3b`, and
  `moonshotai/kimi-k3.1-pro`. Always press **Fetch & test** to list the models
  your own key can use — availability changes over time.
- Older settings that pointed at `meta/llama-3.3-70b-instruct` (no longer served
  for new keys) are migrated automatically to the current default.

### Other providers

Any OpenAI-compatible endpoint works (OpenAI, Groq, Together, Ollama, LM Studio,
vLLM, LiteLLM, OpenRouter — anything exposing `/chat/completions` + `/models`).
Local presets (Ollama `http://localhost:11434/v1`, LM Studio
`http://localhost:1234/v1`) need no API key — just start the server and pick the
preset.

### Environment-supplied key (optional, zero-config)

If no key is saved in settings, the server picks one up from the environment and
never writes it to disk:

- `AGENTDESK_API_KEY`, or a harness-provided `DESKTOP_AGENT_PROVIDER_KEY*` variable
- The preset is inferred from the key prefix (`nvapi-` → NVIDIA, `gsk_` → Groq,
  `sk-` → OpenAI)
- Optional overrides: `AGENTDESK_PRESET`, `AGENTDESK_BASE_URL`, `AGENTDESK_MODEL`

Saved settings always take precedence over the environment.

## What the agent can do

| Tool | Capability |
| --- | --- |
| `terminal` | run bash commands (Git Bash on Windows, PowerShell fallback) — scripts, python, node, git… |
| `read_file` / `write_file` / `list_dir` | work with files in the workspace |
| `browse` | open a URL in the desktop browser, read the page |
| `app_control` | open / focus / close desktop windows |

## Guardrails

**Permission modes** (Settings → Agent & Access):

- **Ask first** — confirm everything risky; read-only can still auto-run
- **Auto** — safe actions run instantly, risky ones pop an approval card (default)
- **Full access** — no confirmations, maximum autonomy

**Hard-block checklist** (Settings → Guardrails) — enforced on every tool call
regardless of mode:

- Block destructive shell commands (`rm -rf /`, `mkfs`, `dd`, fork bombs, `shutdown`…)
- Block privilege escalation (`sudo`, `su`, system package installs)
- Block network commands in the terminal (`curl`, `wget`, `ssh`…)
- Sandbox the filesystem to the agent workspace
- Confirm before file writes
- Confirm before opening web pages
- Audit every action

Approvals appear **inline in the chat** with *Approve once*, *Always this
session*, or *Deny*.

## Reliability

- Transient upstream failures (HTTP 429/500/502/503/504 and network errors) are
  retried up to 3 times with backoff; deterministic errors (bad key, unknown
  model) fail immediately with the provider's own message.
- Step limit defaults to 12 tool-calling rounds per instruction (adjustable in
  Settings → Agent & Access → Max steps).
- The client-side agent loop runs until the model stops, returns an error, or
  hits the step limit; empty model replies produce an explicit note rather than
  a blank bubble.

## The floating bubble

- **Maximized** — a messenger-style chat panel docked in the lower right.
- **Minimized** — a circle that sticks to the screen edge; drag it anywhere,
  click to reopen. Shows a badge for unread messages and wiggles when the agent
  is waiting for your approval.

## Desktop apps

- **Terminal** — live output for both your commands and agent-run commands
- **Files** — browse the sandboxed workspace, create/delete files
- **Editor** — open, edit and save any workspace file
- **AgentDesk Browser** — reader-mode web fetch (scripts/styles stripped)
- **Audit Log** — every tool call with decision, risk and duration
- **Settings** — provider, access, guardrails, appearance, export/import

## Architecture

```
src/
  app/api/chat            SSE agent loop (one step per request, client-driven, real model only)
  app/api/tools/execute   guardrail gate: classify → (ask?) → execute → audit
  app/api/settings        persisted settings (masked key on GET)
  app/api/models          proxy for GET {baseUrl}/models
  app/api/fs              files/editor backend (sandboxed)
  app/api/browse          reader-mode fetch
  lib/agent/guardrails.ts risk classifier + decision engine
  lib/agent/tools.ts      tool executor (bash, fs, browse, app control)
  lib/agent/llm.ts        streaming OpenAI-compatible client with retries + tool calls
  lib/agent/provider.ts   shared provider readiness check + setup messages
  lib/agent/store.ts      settings, env-key fallback, audit log, workspace seed
  lib/client/store.tsx    window manager, chat engine, state
  components/             desktop, windows, bubble chat, settings
```

- Settings + audit log persist in `data/` (or `%APPDATA%\AgentDesk\data\` in the
  packaged app); the agent sandbox is `workspace/`
  (`%APPDATA%\AgentDesk\workspace\`).
- API keys are stored server-side and are always masked (`nvapi-****xxxx`) before
  being sent back to the browser.
- There is no `demo.ts` / offline playbook in the codebase.

## Run

```bash
npm install
npm run dev     # http://localhost:3000
```

## Windows desktop app (`.exe`)

```powershell
npm install
npm run dist    # builds dist\AgentDesk.exe — a single portable executable (~375 MB)
```

- `dist\AgentDesk.exe` is fully self-contained: double-click it to launch the
  AgentDesk window (a dark splash shows while the embedded server starts).
- The exe is a small custom NSIS launcher (`build/portable.nsi`, compiled by
  `scripts/build-portable.js`). The first launch of a build unpacks the runtime
  once into `%LOCALAPPDATA%\AgentDesk\<version-hash>\` (~15 s, silent); later
  launches start straight from there (~6 s). Launching it twice in a row is
  safe: extraction is mutex-guarded, and Electron's single-instance lock
  focuses the existing window. Old `<version-hash>` folders are left in place
  and can be deleted when the app is not running.
- Data persists in `%APPDATA%\AgentDesk`: `data\` (settings including the saved
  provider key + audit log), `workspace\` (agent sandbox), and `logs\`
  (`runtime.log`, `server.log`). Because the saved settings live there, the
  packaged app has a working model even when launched from Explorer without any
  environment variables.
- The terminal tool uses **Git Bash** when installed
  (`C:\Program Files\Git\bin\bash.exe`) and falls back to **PowerShell**. Python
  and Node scripts work out of the box.
- No code-signing certificate is configured, so Windows SmartScreen may show
  "Windows protected your PC" the first time — choose *More info → Run anyway*.

Developer workflow:

```powershell
npm run build                 # next build (standalone output)
npm run prepare:standalone    # copy static assets/public, verify runtime node_modules
npm run desktop:dev           # run the Electron shell against .next/standalone
npx electron-builder --win --x64 --dir   # stage dist\win-unpacked
node scripts/build-portable.js           # compile dist\AgentDesk.exe from win-unpacked
```
