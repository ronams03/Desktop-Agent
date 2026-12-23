// ─── AgentDesk shared types ────────────────────────────────────────────────

export type PermissionMode = "ask" | "auto" | "full";
export type ProviderPreset =
  | "nvidia"
  | "openai"
  | "groq"
  | "together"
  | "ollama"
  | "lmstudio"
  | "custom";
export type Risk = "safe" | "risky" | "blocked";
export type Decision = "run" | "ask" | "block";

export interface ProviderSettings {
  preset: ProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  systemPrompt: string;
}

export interface AgentSettings {
  permissionMode: PermissionMode;
  autoRunSafe: boolean;
  maxSteps: number;
  streamResponses: boolean;
  autoOpenWindows: boolean;
}

export interface GuardrailSettings {
  blockDestructive: boolean;
  blockPrivilegeEscalation: boolean;
  blockNetworkCommands: boolean;
  sandboxFilesystem: boolean;
  requireConfirmationWrites: boolean;
  requireConfirmationBrowser: boolean;
  maxCommandTimeoutSec: number;
  maxOutputChars: number;
  auditEverything: boolean;
}

export interface AppearanceSettings {
  theme: "dark" | "light";
  accent: string;
  wallpaper: "aurora" | "grid" | "sunset" | "mono";
  bubbleSize: number;
  fontScale: number;
  sounds: boolean;
  compactChat: boolean;
}

export interface Settings {
  provider: ProviderSettings;
  agent: AgentSettings;
  guardrails: GuardrailSettings;
  appearance: AppearanceSettings;
}

// ─── Tool calls ────────────────────────────────────────────────────────────

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface GuardrailEvaluation {
  risk: Risk;
  decision: Decision;
  reasons: string[];
}

export interface ToolResult {
  ok: boolean;
  output: string;
  exitCode?: number;
  truncated?: boolean;
  ms: number;
  ui?: { app: string; url?: string; path?: string; arg?: string };
}

export interface AuditEntry {
  ts: number;
  id: string;
  source: "agent" | "user";
  tool: string;
  args: Record<string, unknown>;
  risk: Risk;
  decision: Decision;
  reasons: string[];
  ok: boolean;
  ms: number;
  outPreview: string;
}

// ─── Chat protocol (SSE events from /api/chat) ─────────────────────────────

export type ChatEvent =
  | { t: "delta"; v: string }
  | { t: "tool_call"; call: ToolCall }
  | { t: "done"; finish: "stop" | "tool_calls" }
  | { t: "error"; v: string };

export interface ApiMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
}

// ─── OpenAI-compatible tool schemas sent to the LLM ────────────────────────

export const TOOL_SCHEMAS = [
  {
    type: "function",
    function: {
      name: "terminal",
      description:
        "Execute a shell command inside the AgentDesk sandbox (bash). Use for running scripts, installing packages, inspecting the system, git, python, node, etc.",
      parameters: {
        type: "object",
        properties: {
          command: { type: "string", description: "The bash command to run." },
          timeout_sec: {
            type: "number",
            description: "Optional timeout in seconds (5-120).",
          },
        },
        required: ["command"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_file",
      description: "Read the text content of a file inside the workspace.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Absolute or workspace-relative path." },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "write_file",
      description:
        "Create or overwrite a text file inside the workspace (scripts, configs, code, notes).",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string" },
          content: { type: "string" },
        },
        required: ["path", "content"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "list_dir",
      description: "List the entries of a directory in the workspace.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Defaults to the workspace root." },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "browse",
      description:
        "Open a URL in the AgentDesk browser and return the page title and readable text content.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Full URL including https://" },
        },
        required: ["url"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "app_control",
      description:
        "Open, close or focus a desktop app window: terminal, files, browser, editor, audit, settings.",
      parameters: {
        type: "object",
        properties: {
          app: {
            type: "string",
            enum: ["terminal", "files", "browser", "editor", "audit", "settings"],
          },
          action: { type: "string", enum: ["open", "close", "focus"] },
        },
        required: ["app", "action"],
      },
    },
  },
] as const;

export const TOOL_NAMES = TOOL_SCHEMAS.map((t) => t.function.name);
