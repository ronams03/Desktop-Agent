export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Reader-mode fetch for the desktop Browser app.
 * Returns sanitized readable text + (optionally) the raw html size.
 */
export async function POST(req: Request) {
  const { url } = (await req.json()) as { url: string };
  if (!url) return Response.json({ error: "url is required" }, { status: 400 });
  const target = /^https?:\/\//i.test(url) ? url : `https://${url}`;

  try {
    const res = await fetch(target, {
      signal: AbortSignal.timeout(15000),
      redirect: "follow",
      headers: {
        "User-Agent": "Mozilla/5.0 (AgentDesk Browser) AppleWebKit/537.36",
        Accept: "text/html,application/xhtml+xml,text/plain,*/*",
      },
    });
    const ctype = res.headers.get("content-type") || "";
    const body = await res.text();
    const isHtml = ctype.includes("html") || /^\s*<(!doctype|html)/i.test(body);
    const title = (isHtml ? body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "" : "").trim();

    const text = isHtml
      ? body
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
          .trim()
      : body;

    return Response.json({
      url: res.url,
      status: res.status,
      contentType: ctype,
      title,
      bytes: body.length,
      text: text.slice(0, 60000),
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof Error ? e.message : String(e) },
      { status: 502 }
    );
  }
}
