import type { ApiMessage, ChatEvent, Settings, ToolCall } from "./types";
import { TOOL_SCHEMAS } from "./types";

interface CallArgs {
  messages: ApiMessage[];
  settings: Settings;
  emit: (ev: ChatEvent) => void;
  signal?: AbortSignal;
}

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3;

/**
 * One agent step against any OpenAI-compatible endpoint.
 * Streams text deltas; accumulates tool_calls; emits ChatEvents.
 * Returns the assistant message to append to the conversation.
 */
export async function llmStep({
  messages,
  settings,
  emit,
  signal,
}: CallArgs): Promise<{
  assistant: ApiMessage;
  finish: "stop" | "tool_calls" | "error";
  toolCalls: ToolCall[];
}> {
  const { provider, agent } = settings;
  const url = joinUrl(provider.baseUrl, "/chat/completions");

  const body = {
    model: provider.model,
    messages,
    tools: TOOL_SCHEMAS,
    temperature: provider.temperature,
    top_p: provider.topP,
    max_tokens: provider.maxTokens,
    stream: agent.streamResponses,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (provider.apiKey) headers.Authorization = `Bearer ${provider.apiKey}`;

  const res = await postWithRetry(url, headers, body, signal);

  const contentType = res.headers.get("content-type") || "";
  let content = "";
  let finish: "stop" | "tool_calls" | "error" = "stop";
  const toolCalls: ToolCall[] = [];
  const acc: Record<number, { id: string; name: string; args: string }> = {};

  if (!agent.streamResponses || !contentType.includes("text/event-stream")) {
    const json = await res.json();
    const msg = json.choices?.[0]?.message ?? {};
    content = contentToText(msg.content);
    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      for (const tc of msg.tool_calls) {
        const idx = toolCalls.length;
        const id = tc.id ?? `call_${idx}`;
        toolCalls.push({
          id,
          name: tc.function?.name ?? "",
          args: safeParse(tc.function?.arguments ?? "{}"),
        });
      }
      finish = "tool_calls";
    }
    if (content) emit({ t: "delta", v: content });
  } else {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let done = false;
    while (!done) {
      const { value, done: rdDone } = await reader.read();
      if (rdDone) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") {
          done = true;
          break;
        }
        try {
          const json = JSON.parse(payload);
          const choice = json.choices?.[0];
          if (!choice) continue;
          const delta = choice.delta ?? {};
          const deltaText = contentToText(delta.content);
          if (deltaText) {
            content += deltaText;
            emit({ t: "delta", v: deltaText });
          }
          if (Array.isArray(delta.tool_calls)) {
            for (const tc of delta.tool_calls) {
              const i = tc.index ?? 0;
              if (!acc[i]) acc[i] = { id: "", name: "", args: "" };
              if (tc.id) acc[i].id = tc.id;
              if (tc.function?.name) acc[i].name += tc.function.name;
              if (tc.function?.arguments) acc[i].args += tc.function.arguments;
            }
          }
          if (choice.finish_reason === "tool_calls") finish = "tool_calls";
        } catch {
          // partial JSON line — ignore and wait for the rest
        }
      }
    }
    for (const i of Object.keys(acc)) {
      const a = acc[Number(i)];
      if (!a.name) continue;
      toolCalls.push({
        id: a.id || `call_${i}`,
        name: a.name,
        args: safeParse(a.args || "{}"),
      });
    }
    if (toolCalls.length) finish = "tool_calls";
  }

  const assistant: ApiMessage = {
    role: "assistant",
    content,
  };
  if (toolCalls.length) {
    assistant.tool_calls = toolCalls.map((tc) => ({
      id: tc.id,
      type: "function" as const,
      function: { name: tc.name, arguments: JSON.stringify(tc.args) },
    }));
  }

  return { assistant, finish, toolCalls };
}

export async function listModels(baseUrl: string, apiKey: string): Promise<string[]> {
  const url = joinUrl(baseUrl, "/models");
  const res = await fetch(url, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(formatHttpError(res.status, res.statusText, text, url));
  }
  const json = await res.json();
  const ids = (json.data ?? json.models ?? [])
    .map((m: { id?: string; name?: string }) => m.id ?? m.name)
    .filter(Boolean);
  return ids;
}

/**
 * POST with bounded retries for transient upstream failures (rate limits,
 * overloaded gateways, brief network blips). Deterministic 4xx errors (bad
 * key, unknown model) fail immediately with a readable message.
 */
async function postWithRetry(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal?: AbortSignal
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      const timeout = AbortSignal.timeout(120000);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: combined,
      });
    } catch (e) {
      lastError = e;
      if (signal?.aborted || attempt >= MAX_ATTEMPTS - 1) throw e;
      await sleep(800 * 2 ** attempt);
      continue;
    }

    if (res.ok) return res;

    const text = await res.text().catch(() => "");
    const retryable = RETRYABLE_STATUS.has(res.status) && attempt < MAX_ATTEMPTS - 1;
    if (retryable && !signal?.aborted) {
      await sleep(900 * (attempt + 1) * 2);
      continue;
    }
    throw new Error(formatHttpError(res.status, res.statusText, text, url));
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

function formatHttpError(
  status: number,
  statusText: string,
  text: string,
  url: string
): string {
  let detail = text.trim();
  try {
    const j = JSON.parse(text);
    const candidate =
      j?.error?.message ??
      j?.error?.detail ??
      (typeof j?.error === "string" ? j.error : undefined) ??
      j?.detail ??
      j?.message;
    if (typeof candidate === "string" && candidate.trim()) detail = candidate.trim();
  } catch {
    /* not JSON — keep the raw body */
  }
  if (detail.length > 600) detail = detail.slice(0, 600) + "…";
  const statusLabel = `${status}${statusText ? " " + statusText : ""}`;
  return `Model API returned ${statusLabel} from ${url}${detail ? `\n${detail}` : ""}`;
}

function contentToText(c: unknown): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) {
    return c
      .map((p) => {
        if (typeof p === "string") return p;
        if (p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string") {
          return (p as { text: string }).text;
        }
        return "";
      })
      .join("");
  }
  return "";
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function joinUrl(base: string, suffix: string): string {
  return base.replace(/\/+$/, "") + suffix;
}

function safeParse(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(s);
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}
