"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Cpu,
  Bot,
  ShieldCheck,
  Palette,
  Info,
  Save,
  Download,
  Upload,
  RotateCcw,
  KeyRound,
  RefreshCw,
  Loader2,
  CheckCircle2,
  XCircle,
  Ban,
  ShieldAlert,
  ShieldQuestion,
  EyeOff,
  FolderLock,
  FilePen,
  Globe,
  ScrollText,
  Timer,
  Maximize,
  Zap,
  Sparkles,
  Volume2,
  MessageSquare,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import { useDesk } from "@/lib/client/store";
import { PROVIDER_PRESETS, DEFAULT_SYSTEM_PROMPT } from "@/lib/agent/defaults";
import { providerConfigError } from "@/lib/agent/provider";
import type { Settings } from "@/lib/agent/types";

type Tab = "provider" | "agent" | "guardrails" | "appearance" | "about";

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "provider", label: "AI Provider", icon: <Cpu size={15} /> },
  { id: "agent", label: "Agent & Access", icon: <Bot size={15} /> },
  { id: "guardrails", label: "Guardrails", icon: <ShieldCheck size={15} /> },
  { id: "appearance", label: "Appearance", icon: <Palette size={15} /> },
  { id: "about", label: "About", icon: <Info size={15} /> },
];

const ACCENTS = ["#22d3ee", "#8b5cf6", "#34d399", "#f59e0b", "#fb7185", "#60a5fa"];

export function SettingsApp() {
  const { settings, saveSettings, toast } = useDesk();
  const [tab, setTab] = useState<Tab>("provider");
  const [draft, setDraft] = useState<Settings | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    warn?: boolean;
    msg: string;
  } | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (settings && !draft) setDraft(structuredClone(settings));
  }, [settings, draft]);

  if (!draft) {
    return (
      <div style={{ display: "grid", placeItems: "center", flex: 1 }}>
        <Loader2 size={22} className="spin" style={{ color: "var(--text-faint)" }} />
      </div>
    );
  }

  const upd = (section: keyof Settings, key: string, value: unknown) => {
    setDraft((d) => {
      if (!d) return d;
      return {
        ...d,
        [section]: { ...d[section], [key]: value },
      } as Settings;
    });
    setTestResult(null);
  };

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);

  const save = () => void saveSettings(draft);

  const pickPreset = (preset: string) => {
    const p = PROVIDER_PRESETS[preset];
    setDraft((d) =>
      d
        ? {
            ...d,
            provider: {
              ...d.provider,
              preset: preset as Settings["provider"]["preset"],
              baseUrl: p.baseUrl || d.provider.baseUrl,
              model: p.models[0] ?? d.provider.model,
            },
          }
        : d
    );
    setFetchedModels([]);
    setTestResult(null);
  };

  const fetchModels = async () => {
    setFetchingModels(true);
    setTestResult(null);
    try {
      const apiKey = draft.provider.apiKey.includes("****") ? undefined : draft.provider.apiKey;
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl: draft.provider.baseUrl, apiKey }),
      });
      const data = await res.json();
      if (data.error) {
        setTestResult({ ok: false, msg: data.error });
      } else {
        const models: string[] = data.models ?? [];
        setFetchedModels(models);
        if (!models.length) {
          setTestResult({
            ok: true,
            warn: true,
            msg: "Connected — the endpoint returned no model list. Type the model name manually.",
          });
        } else if (!models.includes(draft.provider.model)) {
          setTestResult({
            ok: true,
            warn: true,
            msg: `Connected — ${models.length} models available, but "${draft.provider.model || "(none)"}" is not one of them. Pick one from the dropdown.`,
          });
        } else {
          setTestResult({ ok: true, msg: `Connected — ${models.length} models available` });
        }
      }
    } catch (e) {
      setTestResult({ ok: false, msg: (e as Error).message });
    } finally {
      setFetchingModels(false);
    }
  };

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "agentdesk-settings.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importSettings = (file: File) => {
    file.text().then((txt) => {
      try {
        const parsed = JSON.parse(txt);
        setDraft(parsed as Settings);
        toast("Settings file loaded — review and press Save", "warn");
      } catch {
        toast("Invalid settings file", "err");
      }
    });
  };

  const preset = PROVIDER_PRESETS[draft.provider.preset];
  const configError = providerConfigError(draft.provider);

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div className="settings">
        <div className="set-rail">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`set-tab ${tab === t.id ? "active" : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <div className="set-body">
          {/* ═══ AI PROVIDER ═══ */}
          {tab === "provider" && (
            <>
              <h2 className="set-section-title">AI Provider</h2>
              <p className="set-section-sub">
                AgentDesk speaks the OpenAI-compatible protocol, so it works with NVIDIA NIM,
                OpenAI, Groq, Together, Ollama, LM Studio — or any custom endpoint with
                /chat/completions and /models.
              </p>

              {configError && (
                <div className="banner warn">
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
                  <span>
                    <b>Not connected</b> — {configError}. Paste your API key (or point at a
                    local model server), press <b>Fetch &amp; test</b>, then <b>Save</b>.
                    The agent can&apos;t chat until a provider is configured.
                  </span>
                </div>
              )}

              <div className="set-card">
                <div className="set-label">Preset</div>
                <div className="mode-cards" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
                  {Object.entries(PROVIDER_PRESETS).map(([id, p]) => (
                    <button
                      key={id}
                      className={`mode-card ${draft.provider.preset === id ? "active" : ""}`}
                      onClick={() => pickPreset(id)}
                    >
                      <div className="mc-name" style={{ fontSize: 11 }}>{p.label}</div>
                    </button>
                  ))}
                </div>
                <div className="set-hint">{preset?.note}</div>
              </div>

              <div className="set-card">
                <div className="set-row">
                  <div>
                    <div className="set-label">Base URL</div>
                    <input
                      className="set-input"
                      value={draft.provider.baseUrl}
                      onChange={(e) => upd("provider", "baseUrl", e.target.value)}
                      placeholder="https://integrate.api.nvidia.com/v1"
                      spellCheck={false}
                    />
                  </div>
                </div>
                <div style={{ height: 12 }} />
                <div className="set-label">API Key</div>
                <input
                  className="set-input"
                  type="password"
                  value={draft.provider.apiKey}
                  onChange={(e) => upd("provider", "apiKey", e.target.value)}
                  placeholder={preset?.needsKey ? "nvapi-… / sk-…" : "optional for local servers"}
                  spellCheck={false}
                  style={{ fontFamily: "var(--mono)", fontSize: 12 }}
                />
                <div className="set-hint" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <KeyRound size={11} />
                  Stored server-side, never sent back to the browser.
                  {preset?.label === "NVIDIA NIM" && (
                    <>
                      {" "}· free keys at{" "}
                      <a href="https://build.nvidia.com" target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>
                        build.nvidia.com <ExternalLink size={10} style={{ verticalAlign: -1 }} />
                      </a>
                    </>
                  )}
                </div>
              </div>

              <div className="set-card">
                <div className="set-label">Model</div>
                <div className="set-row">
                  <input
                    className="set-input"
                    value={draft.provider.model}
                    onChange={(e) => upd("provider", "model", e.target.value)}
                    placeholder="minimaxai/minimax-m3.1-flash"
                    spellCheck={false}
                    list="model-list"
                  />
                  <datalist id="model-list">
                    {(fetchedModels.length ? fetchedModels : preset?.models ?? []).map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                  <button className="btn" style={{ flex: "0 0 auto" }} onClick={() => void fetchModels()} disabled={fetchingModels}>
                    {fetchingModels ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                    Fetch &amp; test
                  </button>
                </div>
                {testResult && (
                  <div className="set-hint" style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 8 }}>
                    {testResult.ok ? (
                      testResult.warn ? (
                        <AlertTriangle size={13} color="var(--warn)" style={{ flexShrink: 0, marginTop: 2 }} />
                      ) : (
                        <CheckCircle2 size={13} color="var(--ok)" style={{ flexShrink: 0, marginTop: 2 }} />
                      )
                    ) : (
                      <XCircle size={13} color="var(--err)" style={{ flexShrink: 0, marginTop: 2 }} />
                    )}
                    <span style={{ color: testResult.ok ? (testResult.warn ? "var(--warn)" : "var(--ok)") : "var(--err)" }}>{testResult.msg}</span>
                  </div>
                )}
                {fetchedModels.length > 0 && (
                  <div className="set-hint">
                    Pick from {fetchedModels.length} models in the dropdown above.
                  </div>
                )}

                <div style={{ height: 14 }} />
                <div className="set-row" style={{ alignItems: "flex-start" }}>
                  <div>
                    <div className="set-label">Temperature · {draft.provider.temperature.toFixed(2)}</div>
                    <input
                      type="range"
                      className="slider"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={draft.provider.temperature}
                      onChange={(e) => upd("provider", "temperature", Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="set-label">Top-P · {draft.provider.topP.toFixed(2)}</div>
                    <input
                      type="range"
                      className="slider"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={draft.provider.topP}
                      onChange={(e) => upd("provider", "topP", Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="set-label">Max tokens · {draft.provider.maxTokens}</div>
                    <input
                      type="range"
                      className="slider"
                      min={512}
                      max={8192}
                      step={256}
                      value={draft.provider.maxTokens}
                      onChange={(e) => upd("provider", "maxTokens", Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>

              <div className="set-card">
                <div className="set-label">System prompt</div>
                <textarea
                  className="set-textarea"
                  rows={7}
                  value={draft.provider.systemPrompt}
                  onChange={(e) => upd("provider", "systemPrompt", e.target.value)}
                />
                <div style={{ marginTop: 8 }}>
                  <button
                    className="tool-btn"
                    onClick={() => upd("provider", "systemPrompt", DEFAULT_SYSTEM_PROMPT)}
                  >
                    <RotateCcw size={12} /> Reset to default
                  </button>
                </div>
              </div>
            </>
          )}

          {/* ═══ AGENT & ACCESS ═══ */}
          {tab === "agent" && (
            <>
              <h2 className="set-section-title">Agent &amp; Access</h2>
              <p className="set-section-sub">
                How much freedom the agent gets when it acts on this desktop. Everything it does
                is recorded in the Audit Log.
              </p>

              {draft.agent.permissionMode === "full" && (
                <div className="banner warn">
                  <ShieldAlert size={16} />
                  <span>
                    <b>Full access</b> — the agent executes every action immediately, no
                    confirmations. Only your hard-block guardrails still apply.
                  </span>
                </div>
              )}

              <div className="set-card">
                <div className="set-label">Permission mode</div>
                <div className="mode-cards">
                  <button
                    className={`mode-card ${draft.agent.permissionMode === "ask" ? "active" : ""}`}
                    onClick={() => upd("agent", "permissionMode", "ask")}
                  >
                    <div className="mc-name">
                      <ShieldQuestion size={14} /> Ask first
                    </div>
                    <div className="mc-desc">Confirm before anything risky. Read-only can still auto-run.</div>
                  </button>
                  <button
                    className={`mode-card ${draft.agent.permissionMode === "auto" ? "active" : ""}`}
                    onClick={() => upd("agent", "permissionMode", "auto")}
                  >
                    <div className="mc-name">
                      <ShieldCheck size={14} /> Auto
                    </div>
                    <div className="mc-desc">Safe actions run instantly; risky ones ask you first.</div>
                  </button>
                  <button
                    className={`mode-card ${draft.agent.permissionMode === "full" ? "active" : ""}`}
                    onClick={() => upd("agent", "permissionMode", "full")}
                  >
                    <div className="mc-name">
                      <ShieldAlert size={14} /> Full access
                    </div>
                    <div className="mc-desc">No confirmations at all — maximum autonomy.</div>
                  </button>
                </div>
              </div>

              <div className="set-card">
                <ToggleRow
                  icon={<Zap size={15} />}
                  name="Auto-run safe actions in Ask mode"
                  desc="Read-only actions (ls, cat, pwd…) run without asking even in Ask-first mode."
                  value={draft.agent.autoRunSafe}
                  onChange={(v) => upd("agent", "autoRunSafe", v)}
                />
                <ToggleRow
                  icon={<Sparkles size={15} />}
                  name="Stream responses"
                  desc="Show the model's answer token-by-token as it thinks."
                  value={draft.agent.streamResponses}
                  onChange={(v) => upd("agent", "streamResponses", v)}
                />
                <ToggleRow
                  icon={<Maximize size={15} />}
                  name="Auto-open app windows"
                  desc="When the agent runs a terminal command or browses a page, that app window opens so you can watch."
                  value={draft.agent.autoOpenWindows}
                  onChange={(v) => upd("agent", "autoOpenWindows", v)}
                />
                <div style={{ padding: "12px 4px 2px" }}>
                  <div className="set-label">Max steps per task · {draft.agent.maxSteps}</div>
                  <input
                    type="range"
                    className="slider"
                    min={2}
                    max={16}
                    step={1}
                    value={draft.agent.maxSteps}
                    onChange={(e) => upd("agent", "maxSteps", Number(e.target.value))}
                  />
                  <div className="set-hint">
                    How many tool calls the agent may chain in one instruction before pausing.
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ═══ GUARDRAILS ═══ */}
          {tab === "guardrails" && (
            <>
              <h2 className="set-section-title">Guardrails checklist</h2>
              <p className="set-section-sub">
                Hard rules the agent can never talk its way around. Ticked items are enforced
                on every tool call, no matter the permission mode.
              </p>

              {draft.agent.permissionMode === "full" && (
                <div className="banner warn">
                  <ShieldAlert size={16} />
                  <span>
                    Full access mode skips the <i>confirmation</i> guardrails below — only the
                    hard blocks (destructive commands, sandbox, network) still apply. Consider
                    Auto mode for a safer balance.
                  </span>
                </div>
              )}

              <div className="set-card">
                <ToggleRow
                  icon={<Ban size={15} />}
                  name="Block destructive shell commands"
                  desc="rm -rf /, mkfs, dd of=/dev/…, fork bombs, chmod 777 /, shutdown, force-push — always refused."
                  value={draft.guardrails.blockDestructive}
                  onChange={(v) => upd("guardrails", "blockDestructive", v)}
                />
                <ToggleRow
                  icon={<ShieldAlert size={15} />}
                  name="Block privilege escalation"
                  desc="No sudo, su, or installing system packages from the agent terminal."
                  value={draft.guardrails.blockPrivilegeEscalation}
                  onChange={(v) => upd("guardrails", "blockPrivilegeEscalation", v)}
                />
                <ToggleRow
                  icon={<EyeOff size={15} />}
                  name="Block network commands in terminal"
                  desc="curl, wget, ssh, ping… blocked in the shell. (The Browser tool is unaffected.)"
                  value={draft.guardrails.blockNetworkCommands}
                  onChange={(v) => upd("guardrails", "blockNetworkCommands", v)}
                />
                <ToggleRow
                  icon={<FolderLock size={15} />}
                  name="Sandbox filesystem to workspace"
                  desc="File tools can only touch the agent workspace folder. Off = the whole disk is reachable."
                  value={draft.guardrails.sandboxFilesystem}
                  onChange={(v) => upd("guardrails", "sandboxFilesystem", v)}
                />
                <ToggleRow
                  icon={<FilePen size={15} />}
                  name="Confirm before file writes"
                  desc="write_file always shows an approval card first (unless Full access)."
                  value={draft.guardrails.requireConfirmationWrites}
                  onChange={(v) => upd("guardrails", "requireConfirmationWrites", v)}
                />
                <ToggleRow
                  icon={<Globe size={15} />}
                  name="Confirm before opening web pages"
                  desc="The browse tool asks before fetching an external URL (unless Full access)."
                  value={draft.guardrails.requireConfirmationBrowser}
                  onChange={(v) => upd("guardrails", "requireConfirmationBrowser", v)}
                />
                <ToggleRow
                  icon={<ScrollText size={15} />}
                  name="Audit every action"
                  desc="Append every tool call, decision and output preview to the audit log. Strongly recommended."
                  value={draft.guardrails.auditEverything}
                  onChange={(v) => upd("guardrails", "auditEverything", v)}
                />
              </div>

              <div className="set-card">
                <div className="set-row">
                  <div>
                    <div className="set-label" style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <Timer size={12} /> Command timeout · {draft.guardrails.maxCommandTimeoutSec}s
                    </div>
                    <input
                      type="range"
                      className="slider"
                      min={5}
                      max={120}
                      step={5}
                      value={draft.guardrails.maxCommandTimeoutSec}
                      onChange={(e) => upd("guardrails", "maxCommandTimeoutSec", Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="set-label">Max tool output · {draft.guardrails.maxOutputChars} chars</div>
                    <input
                      type="range"
                      className="slider"
                      min={2000}
                      max={100000}
                      step={2000}
                      value={draft.guardrails.maxOutputChars}
                      onChange={(e) => upd("guardrails", "maxOutputChars", Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ═══ APPEARANCE ═══ */}
          {tab === "appearance" && (
            <>
              <h2 className="set-section-title">Appearance</h2>
              <p className="set-section-sub">Make the desktop yours.</p>

              <div className="set-card">
                <div className="set-label">Theme</div>
                <div className="mode-cards" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
                  <button
                    className={`mode-card ${draft.appearance.theme === "dark" ? "active" : ""}`}
                    onClick={() => upd("appearance", "theme", "dark")}
                  >
                    <div className="mc-name">Dark</div>
                  </button>
                  <button
                    className={`mode-card ${draft.appearance.theme === "light" ? "active" : ""}`}
                    onClick={() => upd("appearance", "theme", "light")}
                  >
                    <div className="mc-name">Light</div>
                  </button>
                </div>
                <div style={{ height: 12 }} />
                <div className="set-label">Accent</div>
                <div className="swatches">
                  {ACCENTS.map((c) => (
                    <button
                      key={c}
                      className={`swatch ${draft.appearance.accent === c ? "active" : ""}`}
                      style={{ background: c }}
                      onClick={() => upd("appearance", "accent", c)}
                    />
                  ))}
                </div>
                <div style={{ height: 12 }} />
                <div className="set-label">Wallpaper</div>
                <div className="wp-cards">
                  {(["aurora", "grid", "sunset", "mono"] as const).map((w) => (
                    <button
                      key={w}
                      className={`wp-card wp-${w} ${draft.appearance.wallpaper === w ? "active" : ""}`}
                      onClick={() => upd("appearance", "wallpaper", w)}
                      title={w}
                    />
                  ))}
                </div>
              </div>

              <div className="set-card">
                <div className="set-row">
                  <div>
                    <div className="set-label">Bubble size · {draft.appearance.bubbleSize}px</div>
                    <input
                      type="range"
                      className="slider"
                      min={44}
                      max={72}
                      step={2}
                      value={draft.appearance.bubbleSize}
                      onChange={(e) => upd("appearance", "bubbleSize", Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <div className="set-label">Text scale · {draft.appearance.fontScale.toFixed(2)}×</div>
                    <input
                      type="range"
                      className="slider"
                      min={0.85}
                      max={1.25}
                      step={0.05}
                      value={draft.appearance.fontScale}
                      onChange={(e) => upd("appearance", "fontScale", Number(e.target.value))}
                    />
                  </div>
                </div>
                <div style={{ height: 6 }} />
                <ToggleRow
                  icon={<Volume2 size={15} />}
                  name="Sounds"
                  desc="Soft chime when a tool finishes and when the agent needs your approval."
                  value={draft.appearance.sounds}
                  onChange={(v) => upd("appearance", "sounds", v)}
                />
                <ToggleRow
                  icon={<MessageSquare size={15} />}
                  name="Compact chat"
                  desc="Tighter spacing in the floating chat panel."
                  value={draft.appearance.compactChat}
                  onChange={(v) => upd("appearance", "compactChat", v)}
                />
              </div>
            </>
          )}

          {/* ═══ ABOUT ═══ */}
          {tab === "about" && (
            <>
              <h2 className="set-section-title">AgentDesk</h2>
              <p className="set-section-sub">Your desktop, driven by any AI you choose. v1.1.0</p>

              <div className="set-card">
                <div className="set-label">What is this?</div>
                <p className="set-hint" style={{ fontSize: 12, lineHeight: 1.7 }}>
                  AgentDesk is a web desktop operated end-to-end by a real AI agent through
                  any OpenAI-compatible model endpoint. It can run terminal commands, write
                  and execute scripts, read and edit files, browse web pages and drive every
                  app window — from the floating bubble chat in the corner. There is no
                  scripted fallback: if no provider is configured, the agent tells you what
                  is missing instead of faking an answer. Every capability is gated by the
                  permission modes and the guardrails checklist, and everything is written to
                  the audit log.
                </p>
                <div className="set-hint" style={{ marginTop: 12, display: "grid", gap: 6 }}>
                  <div><b>Tools:</b> terminal (Git Bash / PowerShell) · read_file · write_file · list_dir · browse · app_control</div>
                  <div><b>Model APIs:</b> any OpenAI-compatible endpoint (NVIDIA NIM, OpenAI, Groq, Together, Ollama, LM Studio, custom)</div>
                  <div><b>Data (packaged app):</b> settings &amp; audit log in <code>%APPDATA%\AgentDesk\data\</code>, the agent sandbox in <code>%APPDATA%\AgentDesk\workspace\</code>, runtime logs in <code>%APPDATA%\AgentDesk\logs\</code></div>
                  <div><b>Data (dev):</b> <code>agentdesk/data/</code> and <code>agentdesk/workspace/</code></div>
                </div>
              </div>

              <div className="set-card">
                <div className="set-label">Quick start with NVIDIA</div>
                <p className="set-hint" style={{ fontSize: 12, lineHeight: 1.7 }}>
                  1. Create a free API key at build.nvidia.com (Get API Key).
                  2. Paste it under <b>AI Provider</b> — the NVIDIA NIM preset is default.
                  3. Press <b>Fetch &amp; test</b>, pick any model the key can use (the default
                     is <code>minimaxai/minimax-m3.1-flash</code>).
                  4. Save — the bubble agent is now live. You can also run a local model
                     server (Ollama, LM Studio) and pick that preset instead — no key needed.
                </p>
                <p className="set-hint" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 8 }}>
                  Advanced: instead of saving a key on disk you can supply one through the
                  environment (<code>AGENTDESK_API_KEY</code> or a harness key variable, with
                  optional <code>AGENTDESK_PRESET</code>, <code>AGENTDESK_BASE_URL</code>,
                  <code>AGENTDESK_MODEL</code>). Saved settings always take precedence.
                </p>
              </div>

              <div className="set-card">
                <div className="set-label">Reset</div>
                <button
                  className="btn danger"
                  onClick={() => {
                    if (window.confirm("Reset all settings to defaults?")) {
                      import("@/lib/agent/defaults").then(({ DEFAULT_SETTINGS }) => {
                        setDraft(structuredClone(DEFAULT_SETTINGS));
                        void saveSettings(DEFAULT_SETTINGS);
                      });
                    }
                  }}
                >
                  <RotateCcw size={13} /> Restore defaults
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="set-footer">
        <button className="btn" onClick={exportSettings}>
          <Download size={13} /> Export
        </button>
        <button className="btn" onClick={() => fileRef.current?.click()}>
          <Upload size={13} /> Import
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json"
          style={{ display: "none" }}
          onChange={(e) => e.target.files?.[0] && importSettings(e.target.files[0])}
        />
        <div className="spacer" />
        {dirty && <span style={{ fontSize: 11, color: "var(--warn)" }}>unsaved changes</span>}
        <button className="btn primary" onClick={save} disabled={!dirty}>
          <Save size={13} /> Save
        </button>
      </div>
    </div>
  );
}

// ─── bits ─────────────────────────────────────────────────────────────────

function ToggleRow({
  icon,
  name,
  desc,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  name: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="toggle-row" onClick={() => onChange(!value)}>
      <span className="t-icon">{icon}</span>
      <div style={{ flex: 1 }}>
        <div className="t-name">{name}</div>
        <div className="t-desc">{desc}</div>
      </div>
      <button className={`switch ${value ? "on" : ""}`} aria-pressed={value} />
    </div>
  );
}
