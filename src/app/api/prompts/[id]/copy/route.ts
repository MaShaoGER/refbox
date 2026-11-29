import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { prompts } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError, jsonError } from "@/lib/http";
import { canViewPrompt } from "@/lib/permissions";
import { incrementPromptCopyCount } from "@/lib/prompts-service";
import { getPublicSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const db = getDb();
    const row = db.select().from(prompts).where(eq(prompts.id, id)).get();
    if (!row) {
      return jsonError("参考卡片不存在", 404, "NOT_FOUND");
    }

    const user = await getCurrentUser();
    const site = getPublicSiteSettings();
    if (!canViewPrompt(user, row, site)) {
      return jsonError(
        user ? "无权访问该参考卡片" : "请登录后访问该参考卡片",
        user ? 403 : 401,
        user ? "FORBIDDEN" : "UNAUTHORIZED"
      );
    }

    const copyCount = incrementPromptCopyCount(id);
    return NextResponse.json({ copyCount });
  } catch (err) {
    return handleRouteError(err);
  }
}
