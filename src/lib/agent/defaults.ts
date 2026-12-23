import type { Settings } from "./types";

export const PROVIDER_PRESETS: Record<
  string,
  { label: string; baseUrl: string; models: string[]; needsKey: boolean; note: string }
> = {
  nvidia: {
    label: "NVIDIA NIM",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    models: [
      "minimaxai/minimax-m3.1-flash",
      "z-ai/glm-5.3-flash",
      "moonshotai/kimi-k3.1-pro",
      "nvidia/nemotron-3.5-super-vl-120b-a12b",
      "qwen/qwen4-35b-a3b",
      "nvidia/nemotron-3.5-lightning-30b-a3b",
    ],
    needsKey: true,
    note: "OpenAI-compatible. Get a free key at build.nvidia.com, paste it here, then press Fetch & test to list every model your key can use.",
  },
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    models: ["gpt-4o", "gpt-4o-mini", "gpt-4.1", "o4-mini"],
    needsKey: true,
    note: "Standard OpenAI platform key (sk-...).",
  },
  groq: {
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"],
    needsKey: true,
    note: "Very fast inference, OpenAI-compatible endpoints.",
  },
  together: {
    label: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    models: [
      "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      "Qwen/Qwen2.5-72B-Instruct-Turbo",
    ],
    needsKey: true,
    note: "Open-weight models served with an OpenAI-compatible API.",
  },
  ollama: {
    label: "Ollama (local)",
    baseUrl: "http://localhost:11434/v1",
    models: ["llama3.2", "qwen2.5", "mistral"],
    needsKey: false,
    note: "Runs locally on your machine. No API key needed.",
  },
  lmstudio: {
    label: "LM Studio (local)",
    baseUrl: "http://localhost:1234/v1",
    models: ["local-model"],
    needsKey: false,
    note: "Start the LM Studio local server, then pick any loaded model.",
  },
  custom: {
    label: "Custom OpenAI-compatible",
    baseUrl: "",
    models: [],
    needsKey: false,
    note: "Any server exposing /chat/completions + /models (vLLM, LiteLLM, OpenRouter...).",
  },
};

export const DEFAULT_SYSTEM_PROMPT = `You are AgentDesk, an autonomous AI agent running on the user's Windows desktop.

You can genuinely operate this computer through tools:
- terminal: run bash (Git Bash) commands — scripts, python, node, git, inspecting files and system state
- read_file / write_file / list_dir: read, create and edit files (workspace-relative paths)
- browse: open a URL in the desktop browser and read the page title + text
- app_control: open, close or focus AgentDesk windows (terminal, files, browser, editor, audit, settings)

Rules:
1. Be proactive: when the user asks for something actionable, DO it with tools instead of only explaining how they could do it.
2. Take one step at a time: call a tool, inspect its result, then decide the next step. Never invent outputs — report only what the tools actually returned.
3. The terminal is bash (Git Bash on Windows) and starts in the workspace folder. Quote paths, avoid interactive or blocking commands, and use standard bash syntax.
4. File-tool paths are relative to the workspace. Use the terminal if you need to inspect files elsewhere on the machine, and respect the guardrails.
5. If a guardrail blocks an action or the user denies approval, explain clearly and adapt your plan.
6. When the task is finished, summarise concisely what you did and the key result.`;

export const DEFAULT_SETTINGS: Settings = {
  provider: {
    preset: "nvidia",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKey: "",
    model: "minimaxai/minimax-m3.1-flash",
    temperature: 0.4,
    topP: 0.9,
    maxTokens: 2048,
    systemPrompt: DEFAULT_SYSTEM_PROMPT,
  },
  agent: {
    permissionMode: "auto",
    autoRunSafe: true,
    maxSteps: 12,
    streamResponses: true,
    autoOpenWindows: true,
  },
  guardrails: {
    blockDestructive: true,
    blockPrivilegeEscalation: true,
    blockNetworkCommands: false,
    sandboxFilesystem: true,
    requireConfirmationWrites: true,
    requireConfirmationBrowser: true,
    maxCommandTimeoutSec: 30,
    maxOutputChars: 20000,
    auditEverything: true,
  },
  appearance: {
    theme: "dark",
    accent: "#22d3ee",
    wallpaper: "aurora",
    bubbleSize: 56,
    fontScale: 1,
    sounds: false,
    compactChat: false,
  },
};
