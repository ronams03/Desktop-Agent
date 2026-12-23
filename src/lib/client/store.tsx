"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  ApiMessage,
  Settings,
  ToolResult,
} from "@/lib/agent/types";

// ─── Window management types ───────────────────────────────────────────────

export type AppId =
  | "terminal"
  | "files"
  | "browser"
  | "editor"
  | "audit"
  | "settings";

export interface WinState {
  id: string;
  app: AppId;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
  maximized: boolean;
  payload?: { path?: string; url?: string };
}

export const APP_META: Record<
  AppId,
  { title: string; w: number; h: number; x: number; y: number }
> = {
  terminal: { title: "Terminal", w: 640, h: 400, x: 90, y: 70 },
  files: { title: "Files", w: 580, h: 430, x: 160, y: 110 },
  browser: { title: "AgentDesk Browser", w: 660, h: 470, x: 240, y: 90 },
  editor: { title: "Editor", w: 580, h: 430, x: 320, y: 130 },
  audit: { title: "Audit Log", w: 760, h: 430, x: 200, y: 120 },
  settings: { title: "Settings", w: 900, h: 580, x: 120, y: 60 },
};

// ─── Chat items ────────────────────────────────────────────────────────────

export interface TextItem {
  kind: "text";
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  streaming?: boolean;
}

export interface ToolItem {
  kind: "tool";
  id: string;
  callId: string;
  name: string;
  args: Record<string, unknown>;
  status:
    | "pending"
    | "running"
    | "needs-approval"
    | "done"
    | "denied"
    | "blocked"
    | "error";
  risk?: string;
  reasons?: string[];
  result?: ToolResult;
}

export type ChatItem = TextItem | ToolItem;

export interface ToastMsg {
  id: number;
  text: string;
  kind: "ok" | "warn" | "err";
}

// ─── Terminal feed ─────────────────────────────────────────────────────────

export interface TermLine {
  id: number;
  type: "cmd" | "out" | "info" | "err";
  text: string;
  source: "user" | "agent";
}

// ─── Context ───────────────────────────────────────────────────────────────

interface Ctx {
  mounted: boolean;
  settings: Settings | null;
  saveSettings: (patch: unknown) => Promise<void>;
  // windows
  windows: WinState[];
  openApp: (
    app: AppId,
    payload?: { path?: string; url?: string },
    opts?: { focusOnly?: boolean }
  ) => void;
  closeWin: (id: string) => void;
  focusWin: (id: string) => void;
  setWinState: (id: string, patch: Partial<WinState>) => void;
  closeAll: () => void;
  // chat
  items: ChatItem[];
  busy: boolean;
  stopped: boolean;
  send: (text: string) => Promise<void>;
  stop: () => void;
  resume: () => Promise<void>;
  newChat: () => void;
  approveItem: (itemId: string, approved: boolean, always: boolean) => void;
  pendingApproval: boolean;
  // terminal feed
  termLines: TermLine[];
  runInTerminal: (cmd: string) => Promise<void>;
  clearTerminal: () => void;
  // audit
  auditVersion: number;
  bumpAudit: () => void;
  // bubble
  bubbleMax: boolean;
  setBubbleMax: (v: boolean) => void;
  unread: number;
  // toasts
  toasts: ToastMsg[];
  toast: (text: string, kind?: ToastMsg["kind"]) => void;
  beep: (kind: "ok" | "ask" | "err") => void;
}

const AgentDeskCtx = createContext<Ctx | null>(null);

export function useDesk() {
  const ctx = useContext(AgentDeskCtx);
  if (!ctx) throw new Error("useDesk outside provider");
  return ctx;
}

let uidCounter = 1;
const uid = () => `id_${uidCounter++}_${Math.random().toString(36).slice(2, 7)}`;

// ─── Provider ──────────────────────────────────────────────────────────────

export function AgentDeskProvider({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [windows, setWindows] = useState<WinState[]>([]);
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [termLines, setTermLines] = useState<TermLine[]>([
    { id: 0, type: "info", text: "AgentDesk terminal — sandboxed to the agent workspace. Type 'help' for tips.", source: "user" },
  ]);
  const [auditVersion, setAuditVersion] = useState(0);
  const [bubbleMax, setBubbleMaxState] = useState(false);
  const [lastReadLen, setLastReadLen] = useState(0);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const rawRef = useRef<ApiMessage[]>([]);
  const sessionAllowedRef = useRef<Set<string>>(new Set());
  const approvalResolvers = useRef<Map<string, (ok: boolean, always: boolean) => void>>(new Map());
  const zRef = useRef(100);
  const audioRef = useRef<AudioContext | null>(null);
  // Run control: stop / resume / conversation deletion.
  const abortRef = useRef<AbortController | null>(null);
  const stopRequestedRef = useRef(false);
  const runTokenRef = useRef(0);
  const busyRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    fetch("/api/settings")
      .then((r) => r.json())
      .then(setSettings)
      .catch(() => setSettings(null));
  }, []);

  // Apply appearance to document root
  useEffect(() => {
    if (!settings) return;
    const a = settings.appearance;
    const root = document.documentElement;
    root.style.setProperty("--accent", a.accent);
    root.style.setProperty("--bubble-size", `${a.bubbleSize}px`);
    root.style.setProperty("--font-scale", String(a.fontScale));
    root.dataset.theme = a.theme;
    document.body.dataset.wallpaper = a.wallpaper;
  }, [settings]);

  const toast = useCallback((text: string, kind: ToastMsg["kind"] = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const beep = useCallback(
    (kind: "ok" | "ask" | "err") => {
      if (!settings?.appearance.sounds) return;
      try {
        if (!audioRef.current) audioRef.current = new AudioContext();
        const ctx = audioRef.current;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g);
        g.connect(ctx.destination);
        o.frequency.value = kind === "ok" ? 880 : kind === "ask" ? 520 : 300;
        g.gain.setValueAtTime(0.04, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
        o.start();
        o.stop(ctx.currentTime + 0.2);
      } catch {
        /* audio unavailable */
      }
    },
    [settings]
  );

  // ── Settings ──
  const saveSettings = useCallback(
    async (patch: unknown) => {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const saved = await res.json();
      setSettings(saved);
      toast("Settings saved", "ok");
    },
    [toast]
  );

  // ── Windows ──
  const focusWin = useCallback((id: string) => {
    zRef.current += 1;
    setWindows((ws) =>
      ws.map((w) => (w.id === id ? { ...w, z: zRef.current, minimized: false } : w))
    );
  }, []);

  const openApp = useCallback(
    (app: AppId, payload?: { path?: string; url?: string }) => {
      setWindows((ws) => {
        const existing = ws.find((w) => w.app === app);
        zRef.current += 1;
        if (existing) {
          return ws.map((w) =>
            w.id === existing.id
              ? {
                  ...w,
                  z: zRef.current,
                  minimized: false,
                  payload: payload ? { ...w.payload, ...payload } : w.payload,
                  title:
                    app === "editor" && payload?.path
                      ? `Editor — ${payload.path.split("/").pop()}`
                      : w.title,
                }
              : w
          );
        }
        const meta = APP_META[app];
        const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
        const vh = typeof window !== "undefined" ? window.innerHeight : 800;
        const w = Math.min(meta.w, vw - 40);
        const h = Math.min(meta.h, vh - 90);
        const x = Math.min(meta.x + ws.length * 22, Math.max(10, vw - w - 10));
        const y = Math.min(meta.y + ws.length * 16, Math.max(10, vh - h - 60));
        return [
          ...ws,
          {
            id: uid(),
            app,
            title:
              app === "editor" && payload?.path
                ? `Editor — ${payload.path.split("/").pop()}`
                : meta.title,
            x,
            y,
            w,
            h,
            z: zRef.current,
            minimized: false,
            maximized: false,
            payload,
          },
        ];
      });
    },
    []
  );

  const closeWin = useCallback((id: string) => {
    setWindows((ws) => ws.filter((w) => w.id !== id));
  }, []);

  const setWinState = useCallback((id: string, patch: Partial<WinState>) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  }, []);

  const closeAll = useCallback(() => setWindows([]), []);

  const bumpAudit = useCallback(() => setAuditVersion((v) => v + 1), []);

  // ── Terminal feed ──
  const pushTerm = useCallback((lines: Omit<TermLine, "id">[]) => {
    setTermLines((prev) => {
      const base = prev.length > 600 ? prev.slice(-600) : prev;
      return [...base, ...lines.map((l) => ({ ...l, id: prev.length + Math.random() }))];
    });
  }, []);

  const clearTerminal = useCallback(() => setTermLines([]), []);

  const runInTerminal = useCallback(
    async (cmd: string) => {
      pushTerm([{ type: "cmd", text: cmd, source: "user" }]);
      try {
        const res = await fetch("/api/tools/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: "terminal", args: { command: cmd }, source: "user", phase: "execute" }),
        });
        const data = await res.json();
        const out: string = data?.result?.output ?? data?.reasons?.join("\n") ?? "";
        pushTerm([
          {
            type: data?.result?.ok === false ? "err" : "out",
            text: out || "(no output)",
            source: "user",
          },
        ]);
        bumpAudit();
      } catch (e) {
        pushTerm([{ type: "err", text: `error: ${(e as Error).message}`, source: "user" }]);
      }
    },
    [pushTerm, bumpAudit]
  );

  // ── Chat engine ──

  const pushItem = useCallback((item: ChatItem) => {
    setItems((prev) => [...prev, item]);
  }, []);

  const patchItem = useCallback((id: string, patch: Partial<ToolItem>) => {
    setItems((prev) =>
      prev.map((it) => (it.kind === "tool" && it.id === id ? { ...it, ...patch } : it))
    );
  }, []);

  const patchText = useCallback((id: string, patch: Partial<TextItem>) => {
    setItems((prev) =>
      prev.map((it) => (it.kind === "text" && it.id === id ? { ...it, ...patch } : it))
    );
  }, []);

  const waitApproval = useCallback((itemId: string) => {
    return new Promise<{ ok: boolean; always: boolean }>((resolve) => {
      approvalResolvers.current.set(itemId, (ok, always) => {
        approvalResolvers.current.delete(itemId);
        resolve({ ok, always });
      });
    });
  }, []);

  const approveItem = useCallback(
    (itemId: string, approved: boolean, always: boolean) => {
      const resolver = approvalResolvers.current.get(itemId);
      if (resolver) resolver(approved, always);
    },
    []
  );

  const executeToolCall = useCallback(
    async (
      call: { id: string; name: string; args: Record<string, unknown> },
      source: "agent" | "user",
      signal?: AbortSignal
    ): Promise<ToolResult> => {
      const itemId = uid();
      pushItem({
        kind: "tool",
        id: itemId,
        callId: call.id,
        name: call.name,
        args: call.args,
        status: "pending",
      });

      const callExecute = async (extra: Record<string, unknown>) => {
        const res = await fetch("/api/tools/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: call.name,
            args: call.args,
            source,
            sessionAllowed: sessionAllowedRef.current.has(call.name),
            ...extra,
          }),
          signal,
        });
        return res.json();
      };

      // Aborted (stopped / conversation deleted) or failed before we could finish.
      const failItem = (e: unknown): ToolResult => {
        const aborted = (e as Error)?.name === "AbortError";
        const failure: ToolResult = {
          ok: false,
          output: aborted ? "Stopped by the user." : `error: ${(e as Error).message}`,
          ms: 0,
        };
        patchItem(itemId, { status: aborted ? "denied" : "error", result: failure });
        return failure;
      };
      const abortFailure = (): ToolResult => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        return failItem(err);
      };

      // 1. Classify (guardrails decide: run / ask / block) — no side effects
      let first: {
        decision?: string;
        risk?: string;
        reasons?: string[];
        result?: ToolResult;
      };
      try {
        first = await callExecute({ phase: "classify" });
      } catch (e) {
        return failItem(e);
      }
      if (signal?.aborted) return abortFailure();
      beep(first.decision === "ask" ? "ask" : "ok");

      if (first.decision === "ask") {
        patchItem(itemId, {
          status: "needs-approval",
          risk: first.risk,
          reasons: first.reasons,
        });
        const { ok, always } = await waitApproval(itemId);
        if (signal?.aborted) return abortFailure();
        if (!ok) {
          patchItem(itemId, { status: "denied" });
          return {
            ok: false,
            output: stopRequestedRef.current ? "Stopped by the user." : "User denied this action.",
            ms: 0,
          };
        }
        if (always) sessionAllowedRef.current.add(call.name);
      } else if (first.decision === "block") {
        patchItem(itemId, {
          status: "blocked",
          risk: "blocked",
          reasons: first.reasons,
          result: first.result,
        });
        return first.result as ToolResult;
      }

      // 2. Execute
      patchItem(itemId, { status: "running" });
      let second: { result?: ToolResult; reasons?: string[]; risk?: string };
      try {
        second = await callExecute({ approved: true, phase: "execute" });
      } catch (e) {
        return failItem(e);
      }
      if (signal?.aborted) return abortFailure();
      const result = (second.result ?? {
        ok: false,
        output: second.reasons?.join("\n") ?? "execution failed",
        ms: 0,
      }) as ToolResult;
      patchItem(itemId, {
        status: result.ok ? "done" : "error",
        risk: second.risk,
        result,
      });
      bumpAudit();

      // Feed agent-run commands into the visible Terminal window
      if (source === "agent" && call.name === "terminal") {
        pushTerm([
          { type: "cmd", text: String(call.args.command ?? ""), source: "agent" },
          { type: result.ok ? "out" : "err", text: result.output || "(no output)", source: "agent" },
        ]);
      }

      // 3. UI side effects for agent-driven actions
      if (source === "agent" && result.ui) {
        const ui = result.ui;
        const explicitUi = call.name === "app_control";
        if (explicitUi || settings?.agent.autoOpenWindows) {
          const apps: AppId[] = ["terminal", "files", "browser", "editor", "audit", "settings"];
          if (explicitUi && ui.arg === "close") {
            if (apps.includes(ui.app as AppId)) {
              setWindows((ws) => ws.filter((w) => w.app !== ui.app));
            }
          } else if (ui.app === "terminal") openApp("terminal");
          else if (ui.app === "files") openApp("files", ui.path ? { path: ui.path } : undefined);
          else if (ui.app === "browser") openApp("browser", ui.url ? { url: ui.url } : undefined);
          else if (ui.app === "editor") openApp("editor", ui.path ? { path: ui.path } : undefined);
          else if (ui.app === "audit" || ui.app === "settings") openApp(ui.app);
        }
      }
      return result;
    },
    [pushItem, patchItem, waitApproval, bumpAudit, openApp, settings, beep, pushTerm]
  );

  const runLoop = useCallback(async (token: number) => {
    const maxSteps = Math.min(Math.max(settings?.agent.maxSteps ?? 12, 1), 20);
    // A run is cancelled when the user presses Stop, or when the conversation
    // is deleted (which bumps the token) — either way we stop cleanly.
    const cancelled = () => stopRequestedRef.current || token !== runTokenRef.current;
    for (let step = 0; step < maxSteps; step++) {
      const assistantId = uid();
      pushItem({ kind: "text", id: assistantId, role: "assistant", text: "", streaming: true });

      let finish: "stop" | "tool_calls" | "error" | "stopped" = "stop";
      let errorText = "";
      let assistantText = "";
      const calls: { id: string; name: string; args: Record<string, unknown> }[] = [];

      try {
        const desktopState = `permissionMode=${settings?.agent.permissionMode ?? "auto"}; openWindows=[${windows.map((w) => w.app).join(",") || "none"}]`;
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: rawRef.current, desktopState }),
          signal: abortRef.current?.signal,
        });
        if (!res.ok || !res.body) throw new Error(`chat endpoint ${res.status}`);

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        let streamDone = false;
        while (!streamDone) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            const t = line.trim();
            if (!t.startsWith("data:")) continue;
            let ev: {
              t?: string;
              v?: string;
              finish?: "stop" | "tool_calls";
              call?: { id: string; name: string; args: Record<string, unknown> };
            };
            try {
              ev = JSON.parse(t.slice(5).trim());
            } catch {
              continue;
            }
            if (ev.t === "delta" && typeof ev.v === "string") {
              assistantText += ev.v;
              setItems((prev) =>
                prev.map((it) =>
                  it.kind === "text" && it.id === assistantId
                    ? { ...it, text: it.text + ev.v }
                    : it
                )
              );
            } else if (ev.t === "tool_call" && ev.call) {
              calls.push(ev.call);
            } else if (ev.t === "done") {
              finish = ev.finish ?? "stop";
              streamDone = true;
            } else if (ev.t === "error") {
              errorText = ev.v || "Unknown error";
              finish = "error";
              streamDone = true;
            }
          }
        }
      } catch (e) {
        if (cancelled()) {
          finish = "stopped";
        } else {
          errorText = (e as Error).message;
          finish = "error";
        }
      }

      // The conversation was deleted (or replaced by a newer run): drop this
      // turn silently instead of writing into the fresh conversation.
      if (token !== runTokenRef.current) return;

      if (finish === "stopped" || stopRequestedRef.current) {
        patchText(assistantId, {
          streaming: false,
          role: assistantText.trim() ? "assistant" : "system",
          text: assistantText.trim() || "Run stopped. Press Resume to continue.",
        });
        beep("ask");
        return;
      }

      if (finish === "error") {
        patchText(assistantId, {
          streaming: false,
          text: (assistantText ? assistantText + "\n\n" : "") + `⚠️ ${errorText}`,
          role: "system",
        });
        beep("err");
        return;
      }

      // Close out the streamed assistant text
      patchText(assistantId, { streaming: false });

      if (finish === "tool_calls" && calls.length) {
        // Push assistant message (with tool calls) into raw history
        rawRef.current.push({
          role: "assistant",
          content: assistantText || "",
          tool_calls: calls.map((c) => ({
            id: c.id,
            type: "function" as const,
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          })),
        });
        // Execute each call and append tool results
        for (let i = 0; i < calls.length; i++) {
          if (cancelled()) {
            // The conversation was deleted (or replaced by a newer run): do
            // not write stale results into the fresh history.
            if (token !== runTokenRef.current) return;
            // Keep the history valid: every tool_call needs a matching tool
            // result, even the ones we never ran.
            for (let j = i; j < calls.length; j++) {
              rawRef.current.push({
                role: "tool",
                tool_call_id: calls[j].id,
                content: JSON.stringify({
                  ok: false,
                  output: "Stopped by the user before this action ran.",
                  ms: 0,
                }),
              });
            }
            break;
          }
          const call = calls[i];
          const result = await executeToolCall(call, "agent", abortRef.current?.signal);
          if (token !== runTokenRef.current) return;
          rawRef.current.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(result),
          });
        }
        if (token !== runTokenRef.current) return;
        if (stopRequestedRef.current) {
          pushItem({
            kind: "text",
            id: uid(),
            role: "system",
            text: "Run stopped. Press Resume to continue.",
          });
          return;
        }
        continue; // next loop iteration → model reacts to results
      }

      if (!assistantText.trim()) {
        patchText(assistantId, {
          role: "system",
          text: "The model finished without returning any text or tool calls. Try rephrasing, or pick a different model in Settings → AI Provider.",
        });
      }
      return; // finish === stop → turn complete
    }
    if (token !== runTokenRef.current || stopRequestedRef.current) return;
    pushItem({
      kind: "text",
      id: uid(),
      role: "system",
      text: `Reached the step limit (${maxSteps}) for this turn. Raise it in Settings → Agent & Access → Max steps if the task needs more tool calls.`,
    });
  }, [settings, windows, pushItem, patchText, executeToolCall, beep]);

  // Start a run under a token so Stop / New chat can invalidate it.
  const startRun = useCallback(
    async (token: number) => {
      busyRef.current = true;
      setBusy(true);
      try {
        await runLoop(token);
      } finally {
        if (token === runTokenRef.current) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [runLoop]
  );

  const send = useCallback(
    async (text: string) => {
      if (busyRef.current || !text.trim()) return;
      setBubbleMaxState(true);
      setStopped(false);
      stopRequestedRef.current = false;
      runTokenRef.current += 1;
      const token = runTokenRef.current;
      abortRef.current = new AbortController();
      pushItem({ kind: "text", id: uid(), role: "user", text: text.trim() });
      rawRef.current.push({ role: "user", content: text.trim() });
      await startRun(token);
    },
    [pushItem, startRun]
  );

  // Stop the current run. Safe to call at any time; pending approvals are
  // released as denied so the loop can unwind immediately.
  const stop = useCallback(() => {
    if (!busyRef.current) return;
    stopRequestedRef.current = true;
    abortRef.current?.abort();
    for (const resolve of approvalResolvers.current.values()) resolve(false, false);
    approvalResolvers.current.clear();
    setStopped(true);
    toast("Stopping the agent…", "warn");
  }, [toast]);

  // Continue the same conversation from where it stopped.
  const resume = useCallback(async () => {
    if (busyRef.current) return;
    if (!rawRef.current.length) {
      setStopped(false);
      return;
    }
    setStopped(false);
    stopRequestedRef.current = false;
    runTokenRef.current += 1;
    const token = runTokenRef.current;
    abortRef.current = new AbortController();
    await startRun(token);
  }, [startRun]);

  const newChat = useCallback(() => {
    // Deleting the conversation also cancels any in-flight agent work.
    stopRequestedRef.current = true;
    runTokenRef.current += 1;
    abortRef.current?.abort();
    for (const resolve of approvalResolvers.current.values()) resolve(false, false);
    approvalResolvers.current.clear();
    rawRef.current = [];
    setItems([]);
    setStopped(false);
    busyRef.current = false;
    setBusy(false);
    toast("Started a new conversation", "ok");
  }, [toast]);

  // unread tracking
  const setBubbleMax = useCallback((v: boolean) => {
    setBubbleMaxState(v);
    if (v) setLastReadLen((_) => -1); // force zero via effect below
  }, []);

  const unread = bubbleMax ? 0 : Math.max(0, items.length - lastReadLen);
  useEffect(() => {
    if (bubbleMax) setLastReadLen(items.length);
    setLastReadLen((prev) => (prev === -1 ? items.length : prev));
  }, [bubbleMax, items]);

  const pendingApproval = items.some(
    (it) => it.kind === "tool" && it.status === "needs-approval"
  );

  const value = useMemo<Ctx>(
    () => ({
      mounted,
      settings,
      saveSettings,
      windows,
      openApp,
      closeWin,
      focusWin,
      setWinState,
      closeAll,
      items,
      busy,
      stopped,
      send,
      stop,
      resume,
      newChat,
      approveItem,
      pendingApproval,
      termLines,
      runInTerminal,
      clearTerminal,
      auditVersion,
      bumpAudit,
      bubbleMax,
      setBubbleMax,
      unread,
      toasts,
      toast,
      beep,
    }),
    [
      mounted, settings, saveSettings, windows, openApp, closeWin, focusWin,
      setWinState, closeAll, items, busy, stopped, send, stop, resume, newChat, approveItem,
      pendingApproval, termLines, runInTerminal, clearTerminal, auditVersion,
      bumpAudit, bubbleMax, setBubbleMax, unread, toasts, toast, beep,
    ]
  );

  return <AgentDeskCtx.Provider value={value}>{children}</AgentDeskCtx.Provider>;
}
