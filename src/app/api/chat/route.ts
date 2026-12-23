import { loadSettings, WORKSPACE } from "@/lib/agent/store";
import { llmStep } from "@/lib/agent/llm";
import { DEFAULT_SYSTEM_PROMPT } from "@/lib/agent/defaults";
import {
  providerConfigError,
  providerNotConfiguredMessage,
} from "@/lib/agent/provider";
import type { ApiMessage, ChatEvent } from "@/lib/agent/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Body {
  messages: ApiMessage[];
  desktopState?: string;
}

export async function POST(req: Request) {
  const body = (await req.json()) as Body;
  const settings = loadSettings();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (ev: ChatEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          /* client disconnected */
        }
      };

      try {
        // Real models only — never fake a response. If the provider isn't
        // configured, tell the user exactly how to fix it.
        if (providerConfigError(settings.provider)) {
          emit({ t: "error", v: providerNotConfiguredMessage(settings.provider) });
          controller.close();
          return;
        }

        const sysPrompt =
          settings.provider.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT;
        const envInfo = [
          `OS: ${process.platform === "win32" ? "Windows" : process.platform}`,
          `Workspace folder: ${WORKSPACE}`,
          `Date: ${new Date().toISOString().slice(0, 10)}`,
        ].join(" · ");
        const history = Array.isArray(body.messages) ? body.messages : [];
        const messages: ApiMessage[] = [
          {
            role: "system",
            content:
              sysPrompt +
              `\n\nEnvironment: ${envInfo}` +
              (body.desktopState ? `\nDesktop state: ${body.desktopState}` : "") +
              `\nPermission mode: ${settings.agent.permissionMode}`,
          },
          ...history,
        ];

        const { finish, toolCalls } = await llmStep({
          messages,
          settings,
          emit,
          // Abort the upstream model request when the user stops the run or
          // deletes the conversation.
          signal: req.signal,
        });
        for (const tc of toolCalls) emit({ t: "tool_call", call: tc });
        emit({
          t: "done",
          finish: finish === "tool_calls" && toolCalls.length ? "tool_calls" : "stop",
        });
        controller.close();
      } catch (e) {
        if (req.signal.aborted) {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
          return;
        }
        emit({
          t: "error",
          v: e instanceof Error ? e.message : String(e),
        });
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
