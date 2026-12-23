"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Send,
  ChevronDown,
  Settings as SettingsIcon,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  Terminal,
  FolderOpen,
  FileText,
  Globe,
  LayoutGrid,
  ScrollText,
  Loader2,
  CheckCircle2,
  XCircle,
  Ban,
  Hand,
  AlertTriangle,
  Zap,
  ListTree,
  Play,
  Square,
} from "lucide-react";
import { useDesk, type ChatItem, type ToolItem } from "@/lib/client/store";
import { providerConfigError } from "@/lib/agent/provider";

const TOOL_META: Record<string, { label: string; icon: React.ReactNode }> = {
  terminal: { label: "Terminal", icon: <Terminal size={13} /> },
  read_file: { label: "Read file", icon: <FileText size={13} /> },
  write_file: { label: "Write file", icon: <FileText size={13} /> },
  list_dir: { label: "List files", icon: <FolderOpen size={13} /> },
  browse: { label: "Browser", icon: <Globe size={13} /> },
  app_control: { label: "Desktop UI", icon: <LayoutGrid size={13} /> },
};

const SUGGESTIONS = [
  { text: "List the files in the workspace", icon: <FolderOpen size={14} /> },
  { text: "Analyse data/stats.csv and summarise the trends", icon: <Zap size={14} /> },
  { text: "Run check.sh and explain the output", icon: <Terminal size={14} /> },
  { text: "Create a file called ideas.md with 3 project ideas", icon: <FileText size={14} /> },
  { text: "Browse example.com and tell me what it is", icon: <Globe size={14} /> },
];

// ─── Markdown-ish renderer (safe: escapes HTML first) ──────────────────────

function renderInline(md: string): string {
  let html = md
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  html = html.replace(/\*([^*]+)\*/g, "<i>$1</i>");
  return html;
}

function MdText({ text }: { text: string }) {
  const parts = text.split(/```/);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <pre key={i}>{part.replace(/^\w*\n/, "")}</pre>
        ) : (
          <span
            key={i}
            dangerouslySetInnerHTML={{ __html: renderInline(part) }}
          />
        )
      )}
    </>
  );
}

// ─── FloatingBubble ────────────────────────────────────────────────────────

interface BubblePos {
  side: "left" | "right";
  y: number;
}

export function FloatingBubble() {
  const {
    bubbleMax,
    setBubbleMax,
    busy,
    pendingApproval,
    unread,
    items,
    settings,
  } = useDesk();

  const size = settings?.appearance.bubbleSize ?? 56;
  const [pos, setPos] = useState<BubblePos>({ side: "right", y: 260 });
  const dragState = useRef<{ startX: number; startY: number; moved: boolean; offsetY: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);

  // restore position
  useEffect(() => {
    try {
      const saved = localStorage.getItem("agentdesk.bubble");
      if (saved) setPos(JSON.parse(saved));
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);

  const persist = (p: BubblePos) => {
    setPos(p);
    try {
      localStorage.setItem("agentdesk.bubble", JSON.stringify(p));
    } catch {
      /* ignore */
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragState.current = {
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      offsetY: e.clientY - pos.y,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragState.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      setDragging(true);
      d.moved = true;
      // follow the pointer horizontally while dragging
      setPos((p) => ({ ...p, y: Math.max(70, Math.min(window.innerHeight - size - 60, e.clientY - d.offsetY)) }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragState.current;
    dragState.current = null;
    setDragging(false);
    if (!d) return;
    if (!d.moved) {
      setBubbleMax(true);
      return;
    }
    // snap to nearest edge
    const mid = window.innerWidth / 2;
    const side: "left" | "right" = e.clientX < mid ? "left" : "right";
    const y = Math.max(70, Math.min(window.innerHeight - size - 60, e.clientY - d.offsetY));
    persist({ side, y });
  };

  if (bubbleMax) return <ChatPanel />;

  return (
    <button
      className={`bubble ${busy ? "working" : ""}`}
      style={{
        [pos.side]: 14,
        top: pos.y,
        width: size,
        height: size,
        opacity: ready ? 1 : 0,
        transition: dragging
          ? "none"
          : "top 0.28s cubic-bezier(0.3,1,0.4,1), left 0.28s, right 0.28s, opacity 0.2s",
        position: "fixed",
      } as React.CSSProperties}
      title="AgentDesk — click to chat, drag to move"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      <Bot size={Math.max(20, size * 0.42)} />
      {pendingApproval && (
        <span className="bubble-approve">
          <Hand size={12} />
        </span>
      )}
      {!pendingApproval && unread > 0 && <span className="bubble-badge">{unread > 9 ? "9+" : unread}</span>}
    </button>
  );
}

// ─── Chat panel (maximized — messenger style, lower right) ─────────────────

export function ChatPanel() {
  const {
    items,
    busy,
    stopped,
    send,
    stop,
    resume,
    setBubbleMax,
    settings,
    approveItem,
    newChat,
    openApp,
  } = useDesk();
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [items]);

  const submit = () => {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    if (taRef.current) taRef.current.style.height = "auto";
    void send(text);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  const mode = settings?.agent.permissionMode ?? "auto";
  const ModeIcon = mode === "full" ? ShieldAlert : mode === "ask" ? ShieldQuestion : ShieldCheck;
  const configError = settings ? providerConfigError(settings.provider) : null;

  return (
    <div className="chat-panel">
      {/* header */}
      <div className="chat-head">
        <div className="chat-avatar">
          <Bot size={19} />
        </div>
        <div className="chat-id">
          <div className="chat-name">
            AgentDesk
            <span className={`mode-chip mode-${mode}`} style={{ height: 20, fontSize: 9.5 }} onClick={() => openApp("settings")}>
              <ModeIcon size={11} />
              {mode.toUpperCase()}
            </span>
          </div>
          <div className="chat-status">
            <span className={`status-dot ${busy ? "busy" : stopped ? "stopped" : configError ? "warn" : ""}`} />
            {busy
              ? "Working on the desktop…"
              : stopped
                ? "Stopped — ready to resume"
                : configError
                  ? "Not connected — open Settings"
                  : "Ready · " + settings?.provider.model}
          </div>
        </div>
        {busy ? (
          <button className="chat-head-btn stop" title="Stop the agent" onClick={stop}>
            <Square size={13} fill="currentColor" />
          </button>
        ) : stopped ? (
          <button className="chat-head-btn resume" title="Resume the agent" onClick={() => void resume()}>
            <Play size={14} fill="currentColor" />
          </button>
        ) : null}
        <button
          className="chat-head-btn"
          title="New chat — deletes this conversation and stops the agent"
          onClick={newChat}
        >
          <ListTree size={15} />
        </button>
        <button className="chat-head-btn" title="Settings" onClick={() => openApp("settings")}>
          <SettingsIcon size={15} />
        </button>
        <button className="chat-head-btn" title="Minimize to bubble" onClick={() => setBubbleMax(false)}>
          <ChevronDown size={17} />
        </button>
      </div>

      {/* messages */}
      <div className={`chat-scroll ${settings?.appearance.compactChat ? "compact" : ""}`} ref={scrollRef}>
        {!items.length ? (
          <div className="chat-empty">
            <div className="orb">
              <Bot size={26} />
            </div>
            <div className="ce-title">What should I do on your desktop?</div>
            <div className="ce-sub">
              I can run terminal commands, write scripts, read &amp; edit files,
              browse the web and drive every app — under your guardrails.
            </div>
            {configError ? (
              <div className="chat-setup-warn">
                <AlertTriangle size={15} />
                <div>
                  <b>No AI provider connected.</b> {configError}. Add an API key (or
                  connect a local model server) to start.
                  <button className="chat-setup-btn" onClick={() => openApp("settings")}>
                    Open AI Provider settings
                  </button>
                </div>
              </div>
            ) : (
              <div className="suggests" style={{ width: "100%", marginTop: 6 }}>
                {SUGGESTIONS.map((s) => (
                  <button key={s.text} className="suggest-chip" onClick={() => void send(s.text)}>
                    {s.icon}
                    {s.text}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          items.map((it) => <ChatRow key={it.id} item={it} />)
        )}
      </div>

      {/* input */}
      <div className="chat-input-wrap">
        {stopped && !busy && (
          <div className="run-stopped">
            <span>Agent run stopped.</span>
            <button className="resume-btn" onClick={() => void resume()}>
              <Play size={12} fill="currentColor" /> Resume
            </button>
          </div>
        )}
        <div className="chat-input-row">
          <textarea
            ref={taRef}
            className="chat-input"
            rows={1}
            value={input}
            placeholder={busy ? "Agent is working…" : "Tell the agent what to do…"}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 110) + "px";
            }}
            onKeyDown={onKeyDown}
            disabled={busy}
            autoFocus
          />
          <button className="send-btn" onClick={submit} disabled={busy || !input.trim()} title="Send (Enter)">
            <Send size={16} />
          </button>
        </div>
        <div className="chat-hint">Enter to send · Shift+Enter for a new line · the agent asks before risky actions</div>
      </div>
    </div>
  );
}

// ─── Chat rows ────────────────────────────────────────────────────────────

function ChatRow({ item }: { item: ChatItem }) {
  if (item.kind === "text") {
    if (item.role === "assistant" && !item.text && item.streaming) {
      return (
        <div className="msg assistant">
          <span className="typing-dots">
            <i />
            <i />
            <i />
          </span>
        </div>
      );
    }
    return <div className={`msg ${item.role === "system" ? "system" : item.role}`}><MdText text={item.text} /></div>;
  }
  return <ToolRow item={item} />;
}

function ToolRow({ item }: { item: ToolItem }) {
  const { approveItem } = useDesk();
  const [open, setOpen] = useState(false);
  const meta = TOOL_META[item.name] ?? { label: item.name, icon: <LayoutGrid size={13} /> };

  const argPreview = (() => {
    const a = item.args;
    if (a.command) return String(a.command);
    if (a.url) return String(a.url);
    if (a.path) return String(a.path);
    if (a.app) return `${a.action} ${a.app}`;
    return JSON.stringify(a).slice(0, 80);
  })();

  const state = item.status;
  const stateLabel =
    state === "needs-approval" ? "APPROVAL" :
    state === "pending" ? "QUEUED" :
    state === "running" ? "RUNNING" :
    state === "done" ? "DONE" :
    state === "blocked" ? "BLOCKED" :
    state === "denied" ? "DENIED" : "FAILED";
  const stateClass =
    state === "done" ? "run" :
    state === "needs-approval" ? "ask" :
    state === "pending" || state === "running" ? "pending" :
    state === "blocked" ? "blocked" : "error";

  const stateIcon =
    state === "done" ? <CheckCircle2 size={12} /> :
    state === "needs-approval" ? <Hand size={12} /> :
    state === "pending" || state === "running" ? <Loader2 size={12} className="spin" /> :
    state === "blocked" ? <Ban size={12} /> :
    state === "denied" ? <XCircle size={12} /> : <AlertTriangle size={12} />;

  const what = (() => {
    switch (item.name) {
      case "terminal":
        return `Run in terminal:\n$ ${item.args.command}`;
      case "read_file":
        return `Read file:\n${item.args.path}`;
      case "write_file":
        return `Write file ${item.args.path}:\n${String(item.args.content ?? "").slice(0, 400)}`;
      case "list_dir":
        return `List directory:\n${item.args.path || "(workspace root)"}`;
      case "browse":
        return `Open in browser:\n${item.args.url}`;
      case "app_control":
        return `${item.args.action} the ${item.args.app} window`;
      default:
        return JSON.stringify(item.args, null, 2);
    }
  })();

  const expanded = open || state === "needs-approval";

  return (
    <div className="tool-chip" onClick={() => setOpen((v) => !v)} style={state === "needs-approval" ? { borderColor: "rgba(251,191,36,0.5)" } : undefined}>
      <div className="tc-row">
        <div className="tc-icon">{meta.icon}</div>
        <div className="tc-main">
          <div className="tc-title">
            {meta.label}
            <span className={`tc-state ${stateClass}`}>
              {stateIcon} {stateLabel}
            </span>
          </div>
          <div className="tc-sub">{argPreview}</div>
        </div>
      </div>

      {state === "needs-approval" && (
        <div className="approval" onClick={(e) => e.stopPropagation()}>
          <div className="ap-title">
            <Hand size={14} /> The agent needs your permission
          </div>
          <div className="ap-what">{what}</div>
          {item.reasons?.length ? (
            <ul className="ap-reasons">
              {item.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          ) : null}
          <div className="ap-actions">
            <button className="ap-btn ok" onClick={() => approveItem(item.id, true, false)}>
              Approve once
            </button>
            <button className="ap-btn" onClick={() => approveItem(item.id, true, true)}>
              Always this session
            </button>
            <button className="ap-btn" onClick={() => approveItem(item.id, false, false)}>
              Deny
            </button>
          </div>
        </div>
      )}

      {expanded && state !== "needs-approval" && (
        <div className="tc-detail">
          {item.reasons?.length ? (
            <>
              <div style={{ color: item.status === "blocked" ? "#f87171" : "#94a3b8", marginBottom: 6 }}>
                {item.reasons.join("\n")}
              </div>
              <hr style={{ border: "none", borderTop: "1px dashed rgba(255,255,255,0.12)", margin: "6px 0" }} />
            </>
          ) : null}
          {item.result ? (
            <>
              <div style={{ opacity: 0.6, marginBottom: 4 }}>
                exit={item.result.exitCode ?? "-"} · {item.result.ms}ms{item.result.truncated ? " · truncated" : ""}
              </div>
              {item.result.output || "(no output)"}
            </>
          ) : (
            what
          )}
        </div>
      )}
    </div>
  );
}
