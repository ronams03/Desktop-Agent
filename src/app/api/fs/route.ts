import fs from "fs";
import path from "path";
import { WORKSPACE, appendAudit } from "@/lib/agent/store";
import { isInside } from "@/lib/agent/guardrails";
import { loadSettings } from "@/lib/agent/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Body {
  action: "list" | "read" | "write" | "mkdir" | "delete";
  path?: string;
  content?: string;
}

export async function POST(req: Request) {
  const { action, path: relPath, content } = (await req.json()) as Body;
  const settings = loadSettings();
  const rel = relPath ?? ".";
  const abs = path.resolve(WORKSPACE, rel);

  if (settings.guardrails.sandboxFilesystem && !isInside(WORKSPACE, rel)) {
    return Response.json(
      { error: "Outside sandboxed workspace (filesystem sandbox enabled)" },
      { status: 403 }
    );
  }

  try {
    switch (action) {
      case "list": {
        const entries = fs.readdirSync(abs, { withFileTypes: true }).map((e) => {
          const st = fs.statSync(path.join(abs, e.name));
          return {
            name: e.name,
            dir: e.isDirectory(),
            size: st.size,
            mtime: st.mtimeMs,
          };
        });
        entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
        return Response.json({ path: abs, entries });
      }
      case "read": {
        const stat = fs.statSync(abs);
        if (!stat.isFile()) throw new Error("Not a file");
        return Response.json({
          path: abs,
          content: fs.readFileSync(abs, "utf8").slice(0, 200000),
        });
      }
      case "write": {
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, content ?? "");
        appendAudit({
          source: "user",
          tool: "fs.write",
          args: { path: rel },
          risk: "risky",
          decision: "run",
          reasons: ["Manual edit in Files/Editor app"],
          ok: true,
          ms: 0,
          outPreview: `Wrote ${String(content ?? "").length} bytes to ${abs}`,
        });
        return Response.json({ ok: true, path: abs });
      }
      case "mkdir": {
        fs.mkdirSync(abs, { recursive: true });
        return Response.json({ ok: true, path: abs });
      }
      case "delete": {
        fs.rmSync(abs, { recursive: true, force: true });
        appendAudit({
          source: "user",
          tool: "fs.delete",
          args: { path: rel },
          risk: "risky",
          decision: "run",
          reasons: ["Manual delete in Files app"],
          ok: true,
          ms: 0,
          outPreview: `Deleted ${abs}`,
        });
        return Response.json({ ok: true });
      }
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 400 }
    );
  }
}
