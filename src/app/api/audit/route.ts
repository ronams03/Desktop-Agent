import { readAudit, clearAudit } from "@/lib/agent/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ entries: readAudit(300) });
}

export async function DELETE() {
  clearAudit();
  return Response.json({ ok: true });
}
