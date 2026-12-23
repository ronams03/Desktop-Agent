import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import { WORKSPACE } from "./store";
import { isInside } from "./guardrails";
import type { Settings, ToolResult } from "./types";

function cap(s: string, max: number): { text: string; truncated: boolean } {
  if (s.length <= max) return { text: s, truncated: false };
  return {
    text: s.slice(0, max) + `\n… [output truncated at ${max} chars]`,
    truncated: true,
  };
}

function safeJoin(p: string): string {
  return path.resolve(WORKSPACE, p || ".");
}

export function executeTool(
  name: string,
  args: Record<string, unknown>,
  settings: Settings,
  opts: { timeoutSec?: number; signal?: AbortSignal } = {}
): Promise<ToolResult> {
  const started = Date.now();
  if (opts.signal?.aborted) {
    return Promise.resolve({ ok: false, output: "Stopped by the user.", ms: 0 });
  }
  const g = settings.guardrails;
  const maxOut = Math.min(Math.max(g.maxOutputChars, 2000), 100_000);
  const timeout = Math.min(
    Math.max(opts.timeoutSec ?? g.maxCommandTimeoutSec, 3),
    120
  );

  const done = (r: Omit<ToolResult, "ms">): ToolResult => ({
    ...r,
    ms: Date.now() - started,
  });

  switch (name) {
    case "terminal":
      return runTerminal(String(args.command ?? ""), timeout, maxOut, opts.signal).then(done);

    case "read_file": {
      const p = safeJoin(String(args.path ?? ""));
      try {
        if (g.sandboxFilesystem && !isInside(WORKSPACE, String(args.path ?? ".")))
          return Promise.resolve(done({ ok: false, output: `Blocked: ${args.path} is outside the sandboxed workspace.` }));
        const stat = fs.statSync(p);
        if (!stat.isFile()) return Promise.resolve(done({ ok: false, output: `Not a file: ${p}` }));
        const raw = fs.readFileSync(p, "utf8");
        const { text, truncated } = cap(raw, maxOut);
        return Promise.resolve(
          done({ ok: true, output: text, truncated, ui: { app: "editor", path: p } })
        );
      } catch (e) {
        return Promise.resolve(done({ ok: false, output: `read_file failed: ${(e as Error).message}` }));
      }
    }

    case "write_file": {
      const rel = String(args.path ?? "");
      const p = safeJoin(rel);
      if (g.sandboxFilesystem && !isInside(WORKSPACE, rel))
        return Promise.resolve(done({ ok: false, output: `Blocked: ${rel} is outside the sandboxed workspace.` }));
      try {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, String(args.content ?? ""));
        return Promise.resolve(
          done({
            ok: true,
            output: `Wrote ${String(args.content ?? "").length} bytes to ${p}`,
            ui: { app: "editor", path: p },
          })
        );
      } catch (e) {
        return Promise.resolve(done({ ok: false, output: `write_file failed: ${(e as Error).message}` }));
      }
    }

    case "list_dir": {
      const rel = String(args.path || ".");
      const p = safeJoin(rel);
      if (g.sandboxFilesystem && !isInside(WORKSPACE, rel))
        return Promise.resolve(done({ ok: false, output: `Blocked: ${rel} is outside the sandboxed workspace.` }));
      try {
        const entries = fs.readdirSync(p, { withFileTypes: true });
        const lines = entries.map((e) => {
          const full = path.join(p, e.name);
          const st = fs.statSync(full);
          return `${e.isDirectory() ? "d" : "-"} ${String(st.size).padStart(8)}  ${e.name}${e.isDirectory() ? "/" : ""}`;
        });
        return Promise.resolve(
          done({ ok: true, output: `${p}\n${lines.join("\n") || "(empty)"}`, ui: { app: "files", path: p } })
        );
      } catch (e) {
        return Promise.resolve(done({ ok: false, output: `list_dir failed: ${(e as Error).message}` }));
      }
    }

    case "browse":
      return browseUrl(String(args.url ?? ""), maxOut, opts.signal).then((r) => ({
        ...r,
        ms: Date.now() - started,
      }));

    case "app_control": {
      const app = String(args.app ?? "");
      const action = String(args.action ?? "");
      const apps = ["terminal", "files", "browser", "editor", "audit", "settings"];
      if (!apps.includes(app)) {
        return Promise.resolve(done({ ok: false, output: `Unknown app: ${app || "(missing)"}. Valid apps: ${apps.join(", ")}` }));
      }
      if (!["open", "close", "focus"].includes(action)) {
        return Promise.resolve(done({ ok: false, output: `Unknown action: ${action || "(missing)"}. Valid actions: open, close, focus` }));
      }
      const verb = action === "open" ? "Opened" : action === "close" ? "Closed" : "Focused";
      return Promise.resolve(
        done({
          ok: true,
          output: `${verb} the ${app} window.`,
          ui: { app, arg: action },
        })
      );
    }

    default:
      return Promise.resolve(done({ ok: false, output: `Unknown tool: ${name}` }));
  }
}

interface ShellSpec {
  cmd: string;
  args: (command: string) => string[];
}

// Pick a working POSIX shell. On Windows, Git Bash is preferred (the bundled
// System32 bash.exe is a WSL launcher, which may be unavailable) and
// PowerShell is the fallback when Git Bash is not installed.
// -c without login profile startup keeps each command fast (~0.4s vs ~3s);
// the Git Bash wrapper still sets up the MSYS PATH.
function resolveShell(): ShellSpec {
  if (process.platform !== "win32") {
    return { cmd: "bash", args: (c) => ["-c", c] };
  }
  const override = process.env.AGENTDESK_SHELL?.trim();
  if (override) return { cmd: override, args: (c) => ["-c", c] };

  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const local = process.env.LOCALAPPDATA || "";
  const candidates = [
    path.join(pf, "Git", "bin", "bash.exe"),
    path.join(pf86, "Git", "bin", "bash.exe"),
    local ? path.join(local, "Programs", "Git", "bin", "bash.exe") : "",
  ].filter(Boolean);
  const bash = candidates.find((p) => fs.existsSync(p));
  if (bash) return { cmd: bash, args: (c) => ["-c", c] };

  const ps = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
  return {
    cmd: fs.existsSync(ps) ? ps : "powershell.exe",
    args: (c) => ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", c],
  };
}

function killProcessTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      process.kill(pid, "SIGKILL");
    }
  } catch {
    /* already gone */
  }
}

function runTerminal(
  command: string,
  timeout: number,
  maxOut: number,
  signal?: AbortSignal
): Promise<Omit<ToolResult, "ms">> {
  if (signal?.aborted) {
    return Promise.resolve({ ok: false, output: "Stopped by the user." });
  }
  return new Promise((resolve) => {
    const shell = resolveShell();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      TERM: "dumb",
      NO_COLOR: "1",
      AGENTDESK: "1",
    };
    // Never let the child think it is an Electron/Node helper process.
    delete env.ELECTRON_RUN_AS_NODE;

    const child = spawn(shell.cmd, shell.args(command), {
      cwd: WORKSPACE,
      env,
      windowsHide: true,
    });
    let out = "";
    let killedBy: "timeout" | "abort" | null = null;
    const timer = setTimeout(() => {
      if (!killedBy) killedBy = "timeout";
      killProcessTree(child.pid);
    }, timeout * 1000);
    const onAbort = () => {
      if (!killedBy) killedBy = "abort";
      killProcessTree(child.pid);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    child.stdout.on("data", (d) => (out += d.toString()));
    child.stderr.on("data", (d) => (out += d.toString()));
    child.on("error", (e) => {
      cleanup();
      resolve({ ok: false, output: `spawn failed (${shell.cmd}): ${e.message}` });
    });
    child.on("close", (code) => {
      cleanup();
      const { text, truncated } = cap(out || "(no output)", maxOut);
      const output =
        killedBy === "abort"
          ? `${text}\n[stopped by the user]`
          : killedBy === "timeout"
            ? `${text}\n[killed after ${timeout}s timeout]`
            : text;
      resolve({
        ok: code === 0 && !killedBy,
        output,
        exitCode: code ?? -1,
        truncated,
        ui: { app: "terminal", arg: command },
      });
    });
  });
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

async function browseUrl(
  url: string,
  maxOut: number,
  signal?: AbortSignal
): Promise<ToolResult> {
  const started = Date.now();
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const timeout = AbortSignal.timeout(15000);
  try {
    const res = await fetch(target, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (AgentDesk Browser) AppleWebKit/537.36",
        Accept: "text/html,application/xhtml+xml,text/plain,*/*",
      },
    });
    const ctype = res.headers.get("content-type") || "";
    const body = await res.text();
    const isHtml = ctype.includes("html") || /^\s*<(!doctype|html)/i.test(body);
    const titleMatch = isHtml ? body.match(/<title[^>]*>([\s\S]*?)<\/title>/i) : null;
    const content = isHtml ? stripHtml(body) : body;
    const text = cap(content, maxOut).text;
    const output =
      `URL: ${res.url}\nStatus: ${res.status} ${res.statusText}\nContent-Type: ${ctype}\nTitle: ${(titleMatch?.[1] ?? "").trim()}\nBytes: ${body.length}\n\n--- page text ---\n${text}`;
    return {
      ok: res.ok,
      output,
      truncated: content.length > text.length,
      ms: Date.now() - started,
      ui: { app: "browser", url: res.url },
    };
  } catch (e) {
    return {
      ok: false,
      output: signal?.aborted
        ? "Stopped by the user."
        : `browse failed for ${target}: ${(e as Error).message}`,
      ms: Date.now() - started,
      ui: { app: "browser", url: target },
    };
  }
}
