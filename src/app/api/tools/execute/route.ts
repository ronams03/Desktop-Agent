import { loadSettings, appendAudit } from "@/lib/agent/store";
import { classifyTool, decide } from "@/lib/agent/guardrails";
import { executeTool } from "@/lib/agent/tools";
import { WORKSPACE } from "@/lib/agent/store";
import type { ToolResult } from "@/lib/agent/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Body {
  name: string;
  args: Record<string, unknown>;
  source: "agent" | "user";
  /** classify = check guardrails only; execute = run the tool */
  phase: "classify" | "execute";
  approved?: boolean; // user clicked Approve on an "ask" decision
  sessionAllowed?: boolean; // "allow for the rest of this session"
  timeoutSec?: number;
}

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const settings = loadSettings();
  const g = settings.guardrails;

  const evaluation = classifyTool(body.name, body.args, g, WORKSPACE);
  const raw = decide(body.name, evaluation, settings.agent.permissionMode, g, {
    autoRunSafe: settings.agent.autoRunSafe,
    sessionAllowed: Boolean(body.sessionAllowed),
  });

  // User-typed commands never pop the approval modal — the user IS consenting.
  const decision =
    body.source === "user" && raw.decision === "ask"
      ? { ...raw, decision: "run" as const }
      : raw;

  const reasons = decision.reasons.length ? decision.reasons : evaluation.reasons;

  // ── Phase 1: classification only ──
  if (body.phase === "classify") {
    if (decision.decision === "block") {
      appendAudit({
        source: body.source,
        tool: body.name,
        args: body.args,
        risk: "blocked",
        decision: "block",
        reasons,
        ok: false,
        ms: 0,
        outPreview: "Blocked by guardrails: " + reasons.join("; "),
      });
      return Response.json({
        decision: "block",
        risk: "blocked",
        reasons,
        result: {
          ok: false,
          output: `⛔ Blocked by guardrails:\n- ${reasons.join("\n- ")}\n\nYou can adjust this in Settings → Guardrails.`,
          ms: 0,
        } satisfies ToolResult,
      });
    }
    return Response.json({
      decision: decision.decision,
      risk: decision.risk,
      reasons,
      result: null,
    });
  }

  // ── Phase 2: execution ──
  if (decision.decision === "block") {
    appendAudit({
      source: body.source,
      tool: body.name,
      args: body.args,
      risk: "blocked",
      decision: "block",
      reasons,
      ok: false,
      ms: 0,
      outPreview: "Blocked by guardrails: " + reasons.join("; "),
    });
    return Response.json({
      decision: "block",
      risk: "blocked",
      reasons,
      result: {
        ok: false,
        output: `⛔ Blocked by guardrails:\n- ${reasons.join("\n- ")}\n\nYou can adjust this in Settings → Guardrails.`,
        ms: 0,
      } satisfies ToolResult,
    });
  }

  if (decision.decision === "ask" && !body.approved) {
    return Response.json({
      decision: "ask",
      risk: decision.risk,
      reasons,
      result: null,
    });
  }

  const result = await executeTool(body.name, body.args, settings, {
    timeoutSec: body.timeoutSec,
    signal: req.signal,
  });

  appendAudit({
    source: body.source,
    tool: body.name,
    args: body.args,
    risk: decision.risk === "blocked" ? "risky" : decision.risk,
    decision: decision.decision,
    reasons,
    ok: result.ok,
    ms: result.ms,
    outPreview: result.output.slice(0, 400),
  });

  return Response.json({
    decision: decision.decision === "ask" ? "run" : decision.decision,
    risk: decision.risk,
    reasons,
    result,
  });
}
