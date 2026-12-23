import { listModels } from "@/lib/agent/llm";
import { loadSettings } from "@/lib/agent/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Proxy for GET {baseUrl}/models so the browser never handles the raw key.
 * If the client can't send the key (it only has the masked version), fall
 * back to the stored settings.
 */
export async function POST(req: Request) {
  const { baseUrl, apiKey } = (await req.json()) as {
    baseUrl: string;
    apiKey?: string;
  };
  const stored = loadSettings();
  const effectiveKey =
    apiKey && !apiKey.includes("****") ? apiKey : stored.provider.apiKey;
  const effectiveBase = baseUrl || stored.provider.baseUrl;

  if (!effectiveBase) {
    return Response.json({ error: "baseUrl is required" }, { status: 400 });
  }
  try {
    const ids = await listModels(effectiveBase, effectiveKey);
    return Response.json({ models: ids });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 502 }
    );
  }
}
