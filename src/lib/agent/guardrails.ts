import path from "path";
import type { GuardrailSettings, PermissionMode } from "./types";

export interface GuardrailEval {
  risk: "safe" | "risky" | "blocked";
  reasons: string[];
  flags: string[]; // machine-readable: destructive, privilege, network, sandbox, writes, browser
}

const DESTRUCTIVE_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /rm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)*["'`]?\/(\s|$|"|'|`)/, why: "recursive delete from filesystem root" },
  { re: /rm\s+-[a-zA-Z]*r[a-zA-Z]*f|rm\s+-[a-zA-Z]*f[a-zA-Z]*r/, why: "forced recursive delete (rm -rf)" },
  { re: /mkfs(\.\w+)?\s/, why: "filesystem format (mkfs)" },
  { re: /dd\s+[^|]*of=\/dev\/(sd|nvme|hd|vd)/, why: "raw disk write (dd of=/dev/...)" },
  { re: /:\(\)\s*\{\s*:\|:&\s*\};:/, why: "fork bomb" },
  { re: /chmod\s+-R?\s*0?777\s+\/(\s|$)/, why: "world-writable root (chmod -R 777 /)" },
  { re: /\b(shutdown|reboot|halt|poweroff)\b/, why: "system power control" },
  { re: /kill\s+-9\s+-1|killall\s+-9/, why: "kill all processes" },
  { re: />\s*\/dev\/(sd|nvme|hd|vd)/, why: "direct block-device overwrite" },
  { re: /git\s+push\s+.*--force/, why: "force push to a remote branch" },
];

const PRIVILEGE_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /\bsudo\b/, why: "privilege escalation (sudo)" },
  { re: /^\s*su\s+|\bsu\s+-?\s*root\b/, why: "switching user (su)" },
  { re: /\bapt(-get)?\s+install\b/, why: "installing system packages" },
];

const NETWORK_PATTERNS: { re: RegExp; why: string }[] = [
  { re: /\b(curl|wget|http|ping|nc|netcat|telnet|ssh|scp|sftp|rsync)\b/, why: "network access from the terminal" },
];

const SAFE_COMMAND_RE =
  /^\s*(ls|ll|la|pwd|cat|head|tail|echo|printf|whoami|id|date|uname|hostname|uptime|which|type|wc|grep|rg|find|stat|file|tree|du|df|ps|env|printenv|less|more|basename|dirname|realpath|git\s+(status|log|diff|show|branch|remote)|node\s+(-v|--version)|python3?\s+(-V|--version)|pip3?\s+(list|show|--version)|npm\s+(ls|list|view|run)\b|man|jq|sort|uniq|awk|sed\s+-n|cut|column|free|top\s+-n\s*1|lscpu|nproc)\b/;

function classifyCommand(cmd: string, g: GuardrailSettings): GuardrailEval {
  const reasons: string[] = [];
  const flags: string[] = [];
  let risk: GuardrailEval["risk"] = "safe";

  for (const p of DESTRUCTIVE_PATTERNS) {
    if (p.re.test(cmd)) {
      flags.push("destructive");
      reasons.push(`Command matches a destructive pattern: ${p.why}`);
      risk = "blocked";
    }
  }
  if (g.blockDestructive === false) {
    // destructive stays flagged, downgraded below if nothing else blocks it
  }
  for (const p of PRIVILEGE_PATTERNS) {
    if (p.re.test(cmd)) {
      flags.push("privilege");
      reasons.push(`Command uses: ${p.why}`);
    }
  }
  for (const p of NETWORK_PATTERNS) {
    if (p.re.test(cmd)) {
      flags.push("network");
      reasons.push(`Command performs: ${p.why}`);
    }
  }

  if (flags.includes("destructive") && g.blockDestructive) return { risk: "blocked", reasons, flags };
  if (flags.includes("destructive")) { risk = "risky"; }
  if (flags.includes("privilege")) {
    if (g.blockPrivilegeEscalation) return { risk: "blocked", reasons, flags };
    risk = "risky";
  }
  if (flags.includes("network") && !SAFE_COMMAND_RE.test(cmd)) {
    if (g.blockNetworkCommands) return { risk: "blocked", reasons, flags };
    risk = risk === "blocked" ? "blocked" : "risky";
  }
  if (risk === "safe" && !SAFE_COMMAND_RE.test(cmd)) {
    risk = "risky";
    reasons.push("Command mutates state or is not on the known read-only allowlist");
  }
  return { risk, reasons, flags };
}

export function isInside(base: string, target: string): boolean {
  const abs = path.resolve(base, target);
  const rel = path.relative(base, abs);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * Classify a tool call. Returns risk + flags; the caller combines risk with
 * the permission mode and per-feature confirmation guardrails to get a decision.
 */
export function classifyTool(
  name: string,
  args: Record<string, unknown>,
  g: GuardrailSettings,
  workspace: string
): GuardrailEval {
  const reasons: string[] = [];
  const flags: string[] = [];
  let risk: GuardrailEval["risk"] = "safe";

  if (name === "terminal") {
    const cmd = String(args.command ?? "");
    const c = classifyCommand(cmd, g);
    return { ...c, flags: ["shell", ...c.flags] };
  }

  if (name === "read_file" || name === "list_dir") {
    const p = String(args.path || ".");
    const inside = isInside(workspace, p);
    if (!inside) {
      flags.push("sandbox");
      reasons.push(`Path "${p}" is outside the sandboxed workspace`);
      risk = g.sandboxFilesystem ? "blocked" : "risky";
      if (!g.sandboxFilesystem) reasons.push("Filesystem sandbox is disabled, so this is allowed but risky");
    }
    return { risk, reasons, flags: ["fs", ...flags] };
  }

  if (name === "write_file") {
    flags.push("writes");
    const p = String(args.path ?? "");
    const inside = isInside(workspace, p);
    if (!inside) {
      flags.push("sandbox");
      reasons.push(`Path "${p}" is outside the sandboxed workspace`);
      risk = g.sandboxFilesystem ? "blocked" : "risky";
    } else {
      risk = "risky";
      reasons.push("Writes or overwrites a file");
    }
    return { risk, reasons, flags: ["fs", ...flags] };
  }

  if (name === "browse") {
    flags.push("browser", "network");
    risk = "risky";
    reasons.push(`Fetches an external URL (${String(args.url ?? "")})`);
    return { risk, reasons, flags };
  }

  if (name === "app_control") {
    return { risk: "safe", reasons: ["Desktop UI action only"], flags: ["ui"] };
  }

  return { risk: "risky", reasons: ["Unknown tool"], flags: [] };
}

/** Combine classification with permission mode + confirmation guardrails. */
export function decide(
  name: string,
  ev: GuardrailEval,
  mode: PermissionMode,
  g: GuardrailSettings,
  opts: { autoRunSafe: boolean; sessionAllowed: boolean }
): { decision: "run" | "ask" | "block"; risk: GuardrailEval["risk"]; reasons: string[] } {
  const reasons = [...ev.reasons];

  if (ev.risk === "blocked") {
    return { decision: "block", risk: "blocked", reasons };
  }

  // Per-feature confirmation guardrails (stronger than the mode).
  if (name === "write_file" && g.requireConfirmationWrites) {
    reasons.push('Guardrail: "confirm before file writes" is enabled');
    if (mode !== "full" && !opts.sessionAllowed) return { decision: "ask", risk: ev.risk, reasons };
  }
  if (name === "browse" && g.requireConfirmationBrowser) {
    reasons.push('Guardrail: "confirm before opening web pages" is enabled');
    if (mode !== "full" && !opts.sessionAllowed) return { decision: "ask", risk: ev.risk, reasons };
  }

  if (mode === "full") return { decision: "run", risk: ev.risk, reasons };
  if (opts.sessionAllowed) return { decision: "run", risk: ev.risk, reasons };

  if (mode === "auto") {
    return { decision: ev.risk === "safe" ? "run" : "ask", risk: ev.risk, reasons };
  }
  // ask mode
  if (ev.risk === "safe" && opts.autoRunSafe) {
    return { decision: "run", risk: ev.risk, reasons };
  }
  return { decision: "ask", risk: ev.risk, reasons };
}
