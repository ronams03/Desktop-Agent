import { loadSettings, saveSettings, maskSettings, seedWorkspace } from "@/lib/agent/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  seedWorkspace();
  return Response.json(maskSettings(loadSettings()));
}

export async function POST(req: Request) {
  const patch = await req.json();
  // If the key comes back masked/empty, keep the stored one.
  const patchObj = patch as { provider?: { apiKey?: string } };
  if (
    patchObj?.provider &&
    (patchObj.provider.apiKey === undefined ||
      patchObj.provider.apiKey.includes("****"))
  ) {
    delete patchObj.provider.apiKey;
  }
  const saved = saveSettings(patch);
  return Response.json(maskSettings(saved));
}
