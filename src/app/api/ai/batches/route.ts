import { NextResponse } from "next/server";
import { getClientIp, requireUser } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";
import {
  createGenerationBatch,
  executeBatchAction,
  listGenerationBatches,
} from "@/lib/ai/batch-generate";
import {
  createGenerationBatchSchema,
  handleAiRouteError,
} from "@/lib/ai/route-schemas";
import type { GenerationBatchStatus } from "@/types/api";

export const dynamic = "force-dynamic";

const VALID_STATUSES = new Set<GenerationBatchStatus>([
  "DRAFT",
  "RUNNING",
  "PAUSED",
  "SUCCEEDED",
  "PARTIAL_FAILED",
  "CANCELLED",
]);

export async function GET(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
    const pageSize = Math.min(
      50,
      Math.max(1, parseInt(url.searchParams.get("pageSize") || "20", 10) || 20)
    );
    const rawStatus = url.searchParams.get("status") || "";
    const status = VALID_STATUSES.has(rawStatus as GenerationBatchStatus)
      ? (rawStatus as GenerationBatchStatus)
      : undefined;

    const result = listGenerationBatches({
      userId: auth.user.id,
      page,
      pageSize,
      status,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleAiRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const user = auth.user;
    if (!hasPermission(user, "aiGenerate")) {
      return jsonError("当前账号无权调用 AI 生图", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const parsed = createGenerationBatchSchema.parse(body);
    const batch = createGenerationBatch({ user, input: parsed });

    if (parsed.autoRun) {
      const started = await executeBatchAction({
        user,
        batchId: batch.id,
        action: "run",
        ipAddress: getClientIp(request),
      });
      return NextResponse.json(started, { status: started.started ? 202 : 201 });
    }

    return NextResponse.json({ batch }, { status: 201 });
  } catch (err) {
    return handleAiRouteError(err);
  }
}
