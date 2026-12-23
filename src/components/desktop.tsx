"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Terminal,
  FolderOpen,
  Globe,
  FileText,
  ScrollText,
  Settings as SettingsIcon,
  X,
  Minus,
  Square,
  Copy,
  Monitor,
  ShieldCheck,
  ShieldAlert,
  ShieldQuestion,
  LayoutGrid,
  MessageSquarePlus,
  Eraser,
} from "lucide-react";
import { useDesk, type AppId, type WinState } from "@/lib/client/store";
import { AppContent } from "@/components/apps";
import { FloatingBubble } from "@/components/bubble";

const APPS: { app: AppId; label: string; icon: React.ReactNode }[] = [
  { app: "terminal", label: "Terminal", icon: <Terminal size={22} /> },
  { app: "files", label: "Files", icon: <FolderOpen size={22} /> },
  { app: "browser", label: "Browser", icon: <Globe size={22} /> },
  { app: "editor", label: "Editor", icon: <FileText size={22} /> },
  { app: "audit", label: "Audit Log", icon: <ScrollText size={22} /> },
  { app: "settings", label: "Settings", icon: <SettingsIcon size={22} /> },
];

export default function Desktop() {
  const { mounted, settings, windows, openApp, focusWin, setWinState, closeAll, newChat } = useDesk();
  const [startOpen, setStartOpen] = useState(false);
  const [clock, setClock] = useState<string>("");

  useEffect(() => {
    const tick = () =>
      setClock(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      );
    tick();
    const t = setInterval(tick, 10000);
    return () => clearInterval(t);
  }, []);

  if (!mounted) {
    return (
      <div className="splash">
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div className="orb">
            <Bot size={30} />
          </div>
          <div className="s-label">AgentDesk</div>
        </div>
      </div>
    );
  }

  const mode = settings?.agent.permissionMode ?? "auto";
  const ModeIcon = mode === "full" ? ShieldAlert : mode === "ask" ? ShieldQuestion : ShieldCheck;

  return (
    <div className="desk">
      {/* Desktop icons */}
      <div className="desk-icons">
        {APPS.map((a) => (
          <button key={a.app} className="desk-icon" onClick={() => openApp(a.app)}>
            <span className="di-tile">{a.icon}</span>
            <span className="di-label">{a.label}</span>
          </button>
        ))}
      </div>

      {/* Windows */}
      {windows.map((w) => (
        <Window key={w.id} win={w} onFocus={() => focusWin(w.id)} />
      ))}

      {/* Start menu */}
      {startOpen && (
        <div className="start-menu" onMouseLeave={() => setStartOpen(false)}>
          <div className="sm-grid">
            {APPS.map((a) => (
              <button
                key={a.app}
                className="sm-app"
                onClick={() => {
                  openApp(a.app);
                  setStartOpen(false);
                }}
              >
                {a.icon}
                {a.label}
              </button>
            ))}
          </div>
          <div className="sm-foot">
            <button
              onClick={() => {
                newChat();
                setStartOpen(false);
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <MessageSquarePlus size={12} /> New chat
              </span>
            </button>
            <button
              onClick={() => {
                closeAll();
                setStartOpen(false);
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Eraser size={12} /> Close all
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Taskbar */}
      <div className="taskbar">
        <button
          className="tb-logo"
          title="Start"
          onClick={() => setStartOpen((v) => !v)}
        >
          <LayoutGrid size={17} />
        </button>
        {windows.map((w) => (
          <button
            key={w.id}
            className={`tb-btn ${w.minimized ? "" : "active"}`}
            onClick={() =>
              w.minimized ? focusWin(w.id) : setWinState(w.id, { minimized: true })
            }
            title={w.title}
          >
            {w.app === "terminal" && <Terminal size={14} />}
            {w.app === "files" && <FolderOpen size={14} />}
            {w.app === "browser" && <Globe size={14} />}
            {w.app === "editor" && <FileText size={14} />}
            {w.app === "audit" && <ScrollText size={14} />}
            {w.app === "settings" && <SettingsIcon size={14} />}
            <span style={{ maxWidth: 110, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {w.title}
            </span>
          </button>
        ))}
        <div className="tb-spacer" />
        <button
          className={`mode-chip mode-${mode}`}
          title="Permission mode — click to open Settings → Agent"
          onClick={() => openApp("settings")}
        >
          <ModeIcon size={13} />
          {mode === "ask" ? "ASK FIRST" : mode === "auto" ? "AUTO" : "FULL ACCESS"}
        </button>
        <span className="tb-clock">
          <Monitor size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
          {clock}
        </span>
      </div>

      <FloatingBubble />
      <Toasts />
    </div>
  );
}

// ─── Window chrome ────────────────────────────────────────────────────────

function Window({ win, onFocus }: { win: WinState; onFocus: () => void }) {
  const { closeWin, setWinState, focusWin } = useDesk();
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  const resizeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

  const onHeaderDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(".win-btn")) return;
    if (win.maximized) return;
    dragRef.current = { dx: e.clientX - win.x, dy: e.clientY - win.y };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    onFocus();
  };

  const onHeaderMove = (e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const nx = Math.max(-20, e.clientX - dragRef.current.dx);
    const ny = Math.max(0, e.clientY - dragRef.current.dy);
    setWinState(win.id, {
      x: nx,
      y: Math.min(ny, window.innerHeight - 60),
    });
  };

  const onHeaderUp = () => (dragRef.current = null);

  const onResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    resizeRef.current = { x: e.clientX, y: e.clientY, w: win.w, h: win.h };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    onFocus();
  };
  const onResizeMove = (e: React.PointerEvent) => {
    if (!resizeRef.current) return;
    const dx = e.clientX - resizeRef.current.x;
    const dy = e.clientY - resizeRef.current.y;
    setWinState(win.id, {
      w: Math.max(300, resizeRef.current.w + dx),
      h: Math.max(180, resizeRef.current.h + dy),
    });
  };
  const onResizeUp = () => (resizeRef.current = null);

  if (win.minimized) return null;

  const style: React.CSSProperties = win.maximized
    ? { left: 0, top: 0, width: "100%", height: "calc(100% - 46px)", zIndex: win.z }
    : { left: win.x, top: win.y, width: win.w, height: win.h, zIndex: win.z };

  return (
    <div
      className={`win ${win.maximized ? "win-max" : ""}`}
      style={style}
      onPointerDown={onFocus}
    >
      <div
        className="win-head"
        onPointerDown={onHeaderDown}
        onPointerMove={onHeaderMove}
        onPointerUp={onHeaderUp}
        onPointerCancel={onHeaderUp}
        onDoubleClick={() => setWinState(win.id, { maximized: !win.maximized })}
      >
        <div className="win-title">
          {win.app === "terminal" && <Terminal size={14} />}
          {win.app === "files" && <FolderOpen size={14} />}
          {win.app === "browser" && <Globe size={14} />}
          {win.app === "editor" && <FileText size={14} />}
          {win.app === "audit" && <ScrollText size={14} />}
          {win.app === "settings" && <SettingsIcon size={14} />}
          {win.title}
        </div>
        <div className="spacer" />
        <button
          className="win-btn"
          title="Minimize"
          onClick={() => setWinState(win.id, { minimized: true })}
        >
          <Minus size={14} />
        </button>
        <button
          className="win-btn"
          title="Maximize"
          onClick={() => setWinState(win.id, { maximized: !win.maximized })}
        >
          {win.maximized ? <Copy size={12} /> : <Square size={12} />}
        </button>
        <button className="win-btn close" title="Close" onClick={() => closeWin(win.id)}>
          <X size={14} />
        </button>
      </div>
      <div className="win-body">
        <AppContent win={win} />
        {!win.maximized && (
          <div
            className="win-resize"
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            onPointerCancel={onResizeUp}
          />
        )}
      </div>
    </div>
  );
}

// ─── Toasts ───────────────────────────────────────────────────────────────

function Toasts() {
  const { toasts } = useDesk();
  if (!toasts.length) return null;
  return (
    <div className="toast-wrap">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
