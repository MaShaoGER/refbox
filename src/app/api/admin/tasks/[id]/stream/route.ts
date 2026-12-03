import { requireAdmin } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { getBackgroundTask, subscribeBackgroundTask } from "@/lib/runtime-logs";
import type { BackgroundTaskDTO } from "@/types/api";

export const dynamic = "force-dynamic";

const TERMINAL_STATUSES = new Set(["SUCCEEDED", "FAILED", "CANCELLED"]);

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdmin();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  const initial = getBackgroundTask(id);
  if (!initial) {
    return jsonError("后台任务不存在", 404, "NOT_FOUND");
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const closeStream = () => {
        if (closed) return;
        closed = true;
        cleanup?.();
        cleanup = null;
        try {
          controller.close();
        } catch {
          // ignore already closed
        }
      };

      const sendSnapshot = (task: BackgroundTaskDTO) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: task\ndata: ${JSON.stringify(task)}\n\n`)
          );
          if (TERMINAL_STATUSES.has(task.status)) {
            closeStream();
          }
        } catch {
          closeStream();
        }
      };

      sendSnapshot(initial);
      if (TERMINAL_STATUSES.has(initial.status)) {
        return;
      }

      const unsubscribe = subscribeBackgroundTask(id, sendSnapshot);
      const heartbeat = setInterval(() => {
        if (closed) return;
        const latest = getBackgroundTask(id);
        if (!latest) {
          closeStream();
          return;
        }
        if (TERMINAL_STATUSES.has(latest.status)) {
          sendSnapshot(latest);
          return;
        }
        try {
          controller.enqueue(encoder.encode(`: heartbeat ${Date.now()}\n\n`));
        } catch {
          closeStream();
        }
      }, 1000);

      const onAbort = () => closeStream();
      request.signal.addEventListener("abort", onAbort, { once: true });

      cleanup = () => {
        unsubscribe();
        clearInterval(heartbeat);
        request.signal.removeEventListener("abort", onAbort);
      };
    },
    cancel() {
      cleanup?.();
      cleanup = null;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
