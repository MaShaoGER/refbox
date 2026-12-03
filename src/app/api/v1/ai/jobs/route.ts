import { NextResponse } from "next/server";
import { handleAiRouteError } from "@/lib/ai/route-schemas";
import { listUserGenerationJobs } from "@/lib/ai/service";
import { requirePatAuth } from "@/lib/pat";
import { withV1ApiLogging } from "@/lib/runtime-logs";
import type { GenerationMode } from "@/types/api";

export const dynamic = "force-dynamic";

const VALID_MODES = new Set<GenerationMode>(["COMPOSE", "TEXT2IMG", "EDIT"]);

export async function GET(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request, "ai:generate");
      if (auth.error) return auth.error;

      const url = new URL(request.url);
      const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10) || 1);
      const pageSize = Math.min(
        50,
        Math.max(1, parseInt(url.searchParams.get("pageSize") || "16", 10) || 16)
      );
      const rawMode = url.searchParams.get("mode") || "";
      const mode = VALID_MODES.has(rawMode as GenerationMode)
        ? (rawMode as GenerationMode)
        : undefined;

      const res = listUserGenerationJobs({
        userId: auth.user.id,
        page,
        pageSize,
        mode,
      });

      return NextResponse.json(res);
    } catch (err) {
      return handleAiRouteError(err);
    }
  });
}
