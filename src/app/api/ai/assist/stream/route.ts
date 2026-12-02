import { jsonError, withOperationLimit } from "@/lib/http";
import { requireUser } from "@/lib/auth";
import { aiAssistSchema, handleAiRouteError } from "@/lib/ai/route-schemas";
import { AiServiceError, runAiAssistStream } from "@/lib/ai/service";
import { hasPermission } from "@/lib/permissions";
import type { AiAssistStreamEvent } from "@/types/api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (!hasPermission(user, "aiAssist")) {
      return jsonError("当前账号无权使用 AI 提示词辅助", 403, "PERMISSION_DENIED");
    }
    const body = await request.json();
    const parsed = aiAssistSchema.parse(body);

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        const send = (event: AiAssistStreamEvent) => {
          if (closed || request.signal.aborted) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
            );
          } catch {
            closed = true;
          }
        };

        try {
          await withOperationLimit("ai", () =>
            runAiAssistStream({
              user,
              input: parsed,
              signal: request.signal,
              onEvent: send,
            })
          );
        } catch (err) {
          if (!request.signal.aborted) {
            if (err instanceof AiServiceError) {
              send({ type: "error", message: err.message, code: err.code });
            } else {
              send({
                type: "error",
                message:
                  err instanceof Error && err.message
                    ? err.message
                    : "AI 流式辅助调用失败",
              });
            }
          }
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore close error on client abort
            }
          }
        }
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
