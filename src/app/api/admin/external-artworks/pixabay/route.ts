import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { getPixabayConfig, MAX_PIXABAY_SEARCH_PAGE, PixabayError, savePixabayKey, searchPixabay } from "@/lib/external-artworks/pixabay";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const searchSchema = z.object({
  q: z.string().trim().min(1, "请输入搜索词").max(100),
  page: z.coerce.number().int().min(1).max(MAX_PIXABAY_SEARCH_PAGE),
});
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const query = new URL(request.url).searchParams;
    if (!query.has("q")) {
      return NextResponse.json(getPixabayConfig(), { headers });
    }
    const { q, page } = searchSchema.parse({ q: query.get("q"), page: query.get("page") ?? "1" });
    return NextResponse.json(await searchPixabay(q, page), { headers });
  } catch (error) {
    if (error instanceof PixabayError) {
      return jsonError(error.message, error.status, error.code);
    }
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json().catch(() => null);
    const status = savePixabayKey(body?.key);
    logAudit({
      actorId: auth.user.id,
      action: "admin.pixabay.keyUpdated",
      targetType: "site_setting",
      ipAddress: getClientIp(request),
    });
    return NextResponse.json(status, { headers });
  } catch (error) {
    if (error instanceof PixabayError) {
      return jsonError(error.message, error.status, error.code);
    }
    return handleRouteError(error);
  }
}
