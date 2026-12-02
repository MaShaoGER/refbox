import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { AiServiceError } from "@/lib/ai/service";
import { BatchServiceError, generateBatchItemWithAi } from "@/lib/batch/service";
import { handleRouteError, jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const generateSchema = z.object({
  providerId: z.string().trim().optional(),
  modelId: z.string().trim().optional(),
  extractMode: z.enum(["FULL", "PERSON", "OBJECT"]).optional(),
  extraInstruction: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (
      !hasPermission(auth.user, "batchImport") ||
      !hasPermission(auth.user, "aiAssist")
    ) {
      return jsonError("当前账号无权执行批量 AI 识图", 403, "PERMISSION_DENIED");
    }

    const { id } = await context.params;
    const raw = await request.text();
    const options = raw ? generateSchema.parse(JSON.parse(raw)) : {};

    try {
      const item = await generateBatchItemWithAi(auth.user, id, options);
      return NextResponse.json({ item });
    } catch (err) {
      if (err instanceof BatchServiceError || err instanceof AiServiceError) {
        return jsonError(err.message, err.status, err.code);
      }
      throw err;
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
