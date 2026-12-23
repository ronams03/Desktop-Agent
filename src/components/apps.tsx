"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Terminal as TerminalIcon,
  FolderOpen,
  FileText,
  FilePlus,
  Trash2,
  RefreshCw,
  Globe,
  Play,
  Save,
  ArrowLeft,
  ScrollText,
  Loader2,
} from "lucide-react";
import { useDesk, type WinState, type TermLine } from "@/lib/client/store";
import { SettingsApp } from "@/components/settings-app";

export function AppContent({ win }: { win: WinState }) {
  switch (win.app) {
    case "terminal":
      return <TerminalApp />;
    case "files":
      return <FilesApp />;
    case "browser":
      return <BrowserApp win={win} />;
    case "editor":
      return <EditorApp win={win} />;
    case "audit":
      return <AuditApp />;
    case "settings":
      return <SettingsApp />;
    default:
      return null;
  }
}

// ─── Terminal ─────────────────────────────────────────────────────────────

function TerminalApp() {
  const { termLines, runInTerminal, clearTerminal } = useDesk();
  const [input, setInput] = useState("");
  const [history, setHistory] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState(-1);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [termLines]);

  const submit = async () => {
    const cmd = input.trim();
    if (!cmd) return;
    setInput("");
    setHistory((h) => [...h, cmd]);
    setHIdx(-1);
    if (cmd === "clear") {
      clearTerminal();
      return;
    }
    await runInTerminal(cmd);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void submit();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const idx = hIdx < 0 ? history.length - 1 : Math.max(0, hIdx - 1);
      if (history[idx]) {
        setInput(history[idx]);
        setHIdx(idx);
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const idx = hIdx + 1;
      if (idx >= history.length) {
        setInput("");
        setHIdx(-1);
      } else {
        setInput(history[idx]);
        setHIdx(idx);
      }
    }
  };

  const lineClass = (t: TermLine["type"]) =>
    t === "cmd" ? "term-cmd" : t === "err" ? "term-err" : t === "info" ? "term-info" : "term-out";

  return (
    <div className="term" onClick={() => inputRef.current?.focus()}>
      <div className="term-scroll" ref={scrollRef}>
        {termLines.map((l) => (
          <div key={l.id} className={`term-line ${lineClass(l.type)}`}>
            {l.text}
          </div>
        ))}
      </div>
      <div className="term-input-row">
        <span className="prompt">~workspace $</span>
        <input
          ref={inputRef}
          className="term-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="type a command… (try: ls, python3 hello.py, help)"
          spellCheck={false}
          autoFocus
        />
        <Play size={13} color="#34d399" style={{ cursor: "pointer" }} onClick={() => void submit()} />
      </div>
    </div>
  );
}

// ─── Files ────────────────────────────────────────────────────────────────

interface FsEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: number;
}

function FilesApp() {
  const { openApp, toast } = useDesk();
  const [dir, setDir] = useState("");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [stack, setStack] = useState<string[]>([]);

  const load = async (d: string) => {
    setLoading(true);
    try {
      const res = await fetch("/api/fs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "list", path: d || "." }),
      });
      const data = await res.json();
      if (data.error) toast(data.error, "err");
      else setEntries(data.entries ?? []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dir]);

  const openEntry = (e: FsEntry) => {
    const p = dir ? `${dir}/${e.name}` : e.name;
    if (e.dir) {
      setStack((s) => [...s, dir]);
      setDir(p);
    } else {
      openApp("editor", { path: p });
    }
  };

  const newFile = async () => {
    const name = window.prompt("New file name (e.g. notes.md)");
    if (!name) return;
    const p = dir ? `${dir}/${name}` : name;
    await fetch("/api/fs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "write", path: p, content: "" }),
    });
    void load(dir);
    toast(`Created ${p}`, "ok");
  };

  const remove = async (e: FsEntry) => {
    if (!window.confirm(`Delete ${e.name}?`)) return;
    const p = dir ? `${dir}/${e.name}` : e.name;
    await fetch("/api/fs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", path: p }),
    });
    void load(dir);
    toast(`Deleted ${p}`, "warn");
  };

  const fmtSize = (n: number) =>
    n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;

  return (
    <div className="files">
      <div className="files-toolbar">
        <button
          className="tool-btn"
          title="Up"
          disabled={!dir}
          onClick={() => {
            setDir(stack[stack.length - 1] ?? dir.split("/").slice(0, -1).join("/"));
            setStack((s) => s.slice(0, -1));
          }}
        >
          <ArrowLeft size={13} />
        </button>
        <div className="crumb">workspace/{dir || ""}</div>
        <button className="tool-btn" onClick={() => void load(dir)} title="Refresh">
          {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
        </button>
        <button className="tool-btn" onClick={() => void newFile()}>
          <FilePlus size={13} /> New
        </button>
      </div>
      <div className="files-list">
        {entries.map((e) => (
          <div key={e.name} className="file-row" onClick={() => openEntry(e)}>
            {e.dir ? (
              <FolderOpen size={15} className="dir" />
            ) : (
              <FileText size={15} />
            )}
            <span className="fname">{e.name}</span>
            <span className="fsize">{e.dir ? "dir" : fmtSize(e.size)}</span>
            <span
              className="tool-btn"
              style={{ height: 24, padding: "0 7px" }}
              title="Delete"
              onClick={(ev) => {
                ev.stopPropagation();
                void remove(e);
              }}
            >
              <Trash2 size={12} />
            </span>
          </div>
        ))}
        {!loading && !entries.length && (
          <div style={{ padding: 20, color: "var(--text-faint)", fontSize: 12, textAlign: "center" }}>
            Empty folder
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Browser ──────────────────────────────────────────────────────────────

function BrowserApp({ win }: { win: WinState }) {
  const { toast } = useDesk();
  const [url, setUrl] = useState(win.payload?.url || "https://example.com");
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState<{ title: string; text: string; url: string; status?: number; bytes?: number } | null>(null);
  const [error, setError] = useState("");

  const fetchPage = async (target: string) => {
    if (!target.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/browse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target }),
      });
      const data = await res.json();
      if (data.error) {
        setError(data.error);
        setPage(null);
      } else {
        setPage(data);
        setUrl(data.url);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (win.payload?.url) {
      setUrl(win.payload.url);
      void fetchPage(win.payload.url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.payload?.url]);

  return (
    <div className="browser">
      <div className="files-toolbar">
        <form
          style={{ flex: 1, display: "flex", gap: 8 }}
          onSubmit={(e) => {
            e.preventDefault();
            void fetchPage(url);
          }}
        >
          <input
            className="urlbar"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
            spellCheck={false}
          />
          <button className="tool-btn primary" type="submit" disabled={loading}>
            {loading ? <Loader2 size={13} className="spin" /> : <Globe size={13} />}
            Go
          </button>
        </form>
      </div>
      <div className="reader">
        {error && <div className="banner err">Failed to load: {error}</div>}
        {page ? (
          <>
            <h1 className="reader-title">{page.title || page.url}</h1>
            <div className="reader-meta">
              {page.url} · status {page.status ?? "ok"} · {page.bytes ?? 0} bytes · reader mode (scripts & styles stripped)
            </div>
            {page.text || "(empty page)"}
          </>
        ) : (
          !error &&
          !loading && (
            <div style={{ color: "var(--text-faint)", marginTop: 40, textAlign: "center", fontSize: 12 }}>
              Enter a URL and press Go — the agent also browses through here.
            </div>
          )
        )}
      </div>
      <div className="browser-status">
        {loading ? "Loading…" : page ? `Done · ${page.status ?? 200}` : "Idle"} · sandboxed fetch via AgentDesk server
      </div>
    </div>
  );
}

// ─── Editor ───────────────────────────────────────────────────────────────

function EditorApp({ win }: { win: WinState }) {
  const { toast } = useDesk();
  const [path, setPath] = useState(win.payload?.path || "");
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (win.payload?.path && win.payload.path !== path) {
      setPath(win.payload.path);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win.payload?.path]);

  useEffect(() => {
    if (!path) return;
    setLoading(true);
    fetch("/api/fs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "read", path }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) toast(d.error, "err");
        else setContent(d.content ?? "");
        setDirty(false);
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const save = async () => {
    if (!path) {
      const p = window.prompt("Save as (path within workspace)");
      if (!p) return;
      setPath(p);
      return;
    }
    await fetch("/api/fs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "write", path, content }),
    });
    setDirty(false);
    toast(`Saved ${path}`, "ok");
  };

  return (
    <div className="editor">
      <div className="files-toolbar">
        <div className="crumb">{path || "untitled (new file)"}</div>
        {loading && <Loader2 size={13} className="spin" style={{ color: "var(--text-faint)" }} />}
        <button className="tool-btn primary" onClick={() => void save()} disabled={!dirty}>
          <Save size={13} /> {dirty ? "Save*" : "Save"}
        </button>
      </div>
      <textarea
        className="editor-area"
        value={content}
        onChange={(e) => {
          setContent(e.target.value);
          setDirty(true);
        }}
        placeholder={path ? "Loading…" : "Open a file from the Files app, or just start typing and press Save"}
        spellCheck={false}
      />
    </div>
  );
}

// ─── Audit ────────────────────────────────────────────────────────────────

interface AuditEntryView {
  ts: number;
  id: string;
  source: string;
  tool: string;
  risk: string;
  decision: string;
  ok: boolean;
  ms: number;
  outPreview: string;
  args: Record<string, unknown>;
}

function AuditApp() {
  const { auditVersion, toast } = useDesk();
  const [entries, setEntries] = useState<AuditEntryView[]>([]);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    fetch("/api/audit")
      .then((r) => r.json())
      .then((d) => setEntries((d.entries ?? []).slice().reverse()))
      .finally(() => setLoading(false));
  };

  useEffect(load, [auditVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const clear = async () => {
    await fetch("/api/audit", { method: "DELETE" });
    load();
    toast("Audit log cleared", "warn");
  };

  const argSummary = (a: Record<string, unknown>) => {
    const s = a.command ?? a.path ?? a.url ?? (a.app ? `${a.action} ${a.app}` : "");
    return typeof s === "string" ? s : JSON.stringify(a).slice(0, 60);
  };

  const decisionPill = (d: string) =>
    d === "run" ? "pill-ok" : d === "ask" ? "pill-ask" : d === "block" ? "pill-block" : "pill-safe";

  return (
    <div className="audit">
      <div className="files-toolbar">
        <ScrollText size={14} style={{ color: "var(--accent)" }} />
        <span style={{ fontSize: 12, color: "var(--text-dim)" }}>
          Every action the agent (or you) takes on this desktop is recorded here.
        </span>
        <div style={{ flex: 1 }} />
        <button className="tool-btn" onClick={clear}>
          <Trash2 size={12} /> Clear
        </button>
        <button className="tool-btn" onClick={load}>
          {loading ? <Loader2 size={12} className="spin" /> : <RefreshCw size={12} />} Refresh
        </button>
      </div>
      <table className="audit-table">
        <thead>
          <tr>
            <th style={{ width: 70 }}>Time</th>
            <th style={{ width: 52 }}>By</th>
            <th style={{ width: 90 }}>Tool</th>
            <th>Detail</th>
            <th style={{ width: 74 }}>Decision</th>
            <th style={{ width: 62 }}>Risk</th>
            <th style={{ width: 52 }}>Took</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e) => (
            <tr key={e.id}>
              <td className="mono">{new Date(e.ts).toLocaleTimeString()}</td>
              <td className="mono">{e.source}</td>
              <td className="mono">{e.tool}</td>
              <td className="mono" style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {argSummary(e.args)}
              </td>
              <td>
                <span className={`pill ${decisionPill(e.decision)}`}>{e.decision.toUpperCase()}</span>
              </td>
              <td>
                <span className={`pill ${e.risk === "safe" ? "pill-safe" : e.risk === "blocked" ? "pill-block" : "pill-risky"}`}>
                  {e.risk.toUpperCase()}
                </span>
              </td>
              <td className="mono">{e.ms}ms</td>
            </tr>
          ))}
          {!entries.length && (
            <tr>
              <td colSpan={7} style={{ textAlign: "center", padding: 26, color: "var(--text-faint)" }}>
                No actions recorded yet — ask the agent to do something.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
