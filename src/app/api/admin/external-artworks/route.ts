import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { ExternalArtworkError, MAX_EXTERNAL_ARTWORK_PAGE } from "@/lib/external-artworks/cleveland";
import { importExternalArtwork, searchExternalArtworks } from "@/lib/external-artworks/service";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const searchSchema = z.object({
  q: z.string().trim().min(1, "请输入搜索词").max(100),
  page: z.coerce.number().int().min(1).max(MAX_EXTERNAL_ARTWORK_PAGE),
});
const importSchema = z.object({
  artworkId: z.number().int().positive(),
  storageSourceId: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(40),
}).strict();

function routeError(error: unknown) {
  if (error instanceof ExternalArtworkError) {
    return jsonError(error.message, error.status, error.code);
  }
  return handleRouteError(error);
}

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const query = new URL(request.url).searchParams;
    const { q, page } = searchSchema.parse({ q: query.get("q") ?? "", page: query.get("page") ?? "1" });
    const result = await searchExternalArtworks(q, page);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return routeError(error);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const params = importSchema.parse(await request.json());
    const result = await importExternalArtwork({ ...params, actorId: auth.user.id });
    if (result.status === "IMPORTED") {
      logAudit({
        actorId: auth.user.id,
        action: "admin.externalArtwork.import",
        targetType: "prompt",
        targetId: result.promptId,
        detail: params,
        ipAddress: getClientIp(request),
      });
    }
    return NextResponse.json(result, { status: result.status === "IMPORTED" ? 201 : 200 });
  } catch (error) {
    return routeError(error);
  }
}
