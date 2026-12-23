import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { AuditEntry, ProviderSettings, Settings } from "./types";
import { DEFAULT_SETTINGS, PROVIDER_PRESETS } from "./defaults";

// AGENTDESK_HOME lets the packaged desktop app store its data in a writable
// per-user folder (e.g. %APPDATA%\AgentDesk) instead of the app directory.
export const AGENT_HOME = process.env.AGENTDESK_HOME?.trim() || process.cwd();
export const DATA_DIR = path.join(AGENT_HOME, "data");
export const WORKSPACE = path.join(AGENT_HOME, "workspace");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const AUDIT_FILE = path.join(DATA_DIR, "audit.jsonl");

function ensureDirs() {
  for (const d of [DATA_DIR, WORKSPACE]) fs.mkdirSync(d, { recursive: true });
}

// ─── Settings ──────────────────────────────────────────────────────────────

// Old default model that NVIDIA no longer serves for new accounts — migrate it
// to the current default so existing settings files keep working.
const LEGACY_NVIDIA_MODELS = new Set(["meta/llama-3.3-70b-instruct"]);

function readStoredSettings(): Settings {
  ensureDirs();
  let merged: Settings;
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    merged = deepMerge(DEFAULT_SETTINGS, raw) as unknown as Settings;
  } catch {
    merged = structuredClone(DEFAULT_SETTINGS);
  }
  if (
    merged.provider.preset === "nvidia" &&
    LEGACY_NVIDIA_MODELS.has(merged.provider.model)
  ) {
    merged.provider.model = DEFAULT_SETTINGS.provider.model;
  }
  return merged;
}

function envProviderKey(): string {
  const direct = process.env.AGENTDESK_API_KEY?.trim();
  if (direct) return direct;
  for (const [name, value] of Object.entries(process.env)) {
    if (name.startsWith("DESKTOP_AGENT_PROVIDER_KEY") && value?.trim()) {
      return value.trim();
    }
  }
  return "";
}

/**
 * Optional zero-config provider setup: when no API key has been saved yet, pick
 * one up from the environment (AGENTDESK_API_KEY, or a harness-provided
 * DESKTOP_AGENT_PROVIDER_KEY_* variable, optionally with AGENTDESK_PRESET /
 * AGENTDESK_BASE_URL / AGENTDESK_MODEL). It is never written back to disk.
 */
function applyEnvProvider(s: Settings): Settings {
  if (s.provider.apiKey) return s;
  const key = envProviderKey();
  if (!key) return s;

  const presetName = process.env.AGENTDESK_PRESET?.trim();
  const preset =
    presetName && presetName in PROVIDER_PRESETS
      ? (presetName as ProviderSettings["preset"])
      : undefined;
  const baseUrlEnv = process.env.AGENTDESK_BASE_URL?.trim();
  const modelEnv = process.env.AGENTDESK_MODEL?.trim();

  let inferred: { preset: ProviderSettings["preset"]; baseUrl: string; model?: string } | null = null;
  if (key.startsWith("nvapi-")) {
    inferred = { preset: "nvidia", baseUrl: PROVIDER_PRESETS.nvidia.baseUrl };
  } else if (key.startsWith("gsk_")) {
    inferred = { preset: "groq", baseUrl: PROVIDER_PRESETS.groq.baseUrl };
  } else if (key.startsWith("sk-")) {
    inferred = { preset: "openai", baseUrl: PROVIDER_PRESETS.openai.baseUrl, model: "gpt-4o-mini" };
  }

  const provider: ProviderSettings = { ...s.provider, apiKey: key };
  if (preset) {
    provider.preset = preset;
    provider.baseUrl = PROVIDER_PRESETS[preset].baseUrl || provider.baseUrl;
    const models = PROVIDER_PRESETS[preset].models;
    if (models.length && !models.includes(provider.model)) provider.model = models[0];
  } else if (inferred) {
    provider.preset = inferred.preset;
    provider.baseUrl = inferred.baseUrl;
    if (inferred.model) provider.model = inferred.model;
    const models = PROVIDER_PRESETS[inferred.preset].models;
    if (models.length && !models.includes(provider.model)) provider.model = models[0];
  }
  if (baseUrlEnv) provider.baseUrl = baseUrlEnv;
  if (modelEnv) provider.model = modelEnv;

  return { ...s, provider };
}

/** Effective settings: stored settings plus any environment-supplied provider. */
export function loadSettings(): Settings {
  return applyEnvProvider(readStoredSettings());
}

export function saveSettings(patch: unknown): Settings {
  ensureDirs();
  const current = readStoredSettings(); // merge onto disk state, not env fallback
  const next = deepMerge(current, patch) as unknown as Settings;
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  return applyEnvProvider(next);
}

// Never send the raw API key back to the browser.
export function maskSettings(s: Settings): Settings {
  const key = s.provider.apiKey || "";
  const masked =
    key.length > 8
      ? key.slice(0, 6) + "****" + key.slice(-4)
      : key
        ? "****"
        : "";
  return {
    ...s,
    provider: { ...s.provider, apiKey: masked },
  };
}

function deepMerge(base: unknown, patch: unknown): Record<string, unknown> {
  if (patch === null || patch === undefined) return base as Record<string, unknown>;
  if (typeof base !== "object" || base === null || Array.isArray(base))
    return patch as Record<string, unknown>;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v !== null && typeof v === "object" && !Array.isArray(v) && typeof out[k] === "object" && out[k] !== null && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

// ─── Audit log ─────────────────────────────────────────────────────────────

export function appendAudit(entry: Omit<AuditEntry, "ts" | "id">) {
  if (!loadSettings().guardrails.auditEverything) return;
  ensureDirs();
  const full: AuditEntry = {
    ...entry,
    ts: Date.now(),
    id: crypto.randomBytes(5).toString("hex"),
  };
  fs.appendFileSync(AUDIT_FILE, JSON.stringify(full) + "\n");
}

export function readAudit(limit = 200): AuditEntry[] {
  ensureDirs();
  try {
    const lines = fs.readFileSync(AUDIT_FILE, "utf8").trim().split("\n").filter(Boolean);
    return lines
      .slice(-limit)
      .map((l) => {
        try {
          return JSON.parse(l) as AuditEntry;
        } catch {
          return null;
        }
      })
      .filter(Boolean) as AuditEntry[];
  } catch {
    return [];
  }
}

export function clearAudit() {
  ensureDirs();
  try {
    fs.rmSync(AUDIT_FILE, { force: true });
  } catch {
    /* noop */
  }
}

// ─── Workspace seeding (first boot) ────────────────────────────────────────

const SEED: Record<string, string> = {
  "README.md": `# AgentDesk Workspace

This folder is the agent's working folder: the starting directory for its
terminal and the sandbox for its file tools while the "Filesystem sandbox"
guardrail is enabled.

Ask the agent things like:
- "List the files in the workspace"
- "Analyse data/stats.csv and tell me which month had the best margin"
- "Run check.sh and explain the output"
- "Create a file called todo.md with three items"
- "Browse https://example.com and summarise it"
`,
  "notes.txt": `Ideas
-----
1. Ask the agent to analyse data/stats.csv with a python script.
2. Ask the agent to run check.sh.
3. Ask the agent to open the browser and read a page.
`,
  "hello.py": `import sys, platform

print("Hello from AgentDesk!")
print("python:", sys.version.split()[0])
print("platform:", platform.platform())
`,
  "check.sh": `#!/usr/bin/env bash
echo "AgentDesk workspace check"
for i in 1 2 3; do
  echo "  step $i ok"
done
echo "cwd: $(pwd)"
`,
  "data/stats.csv": `month,revenue,expenses
Jan,12400,9800
Feb,13100,10200
Mar,15800,11000
Apr,14250,10750
May,16900,11800
Jun,18250,12300
`,
};

export function seedWorkspace() {
  ensureDirs();
  for (const [rel, content] of Object.entries(SEED)) {
    const p = path.join(WORKSPACE, rel);
    if (!fs.existsSync(p)) {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    }
  }
}
