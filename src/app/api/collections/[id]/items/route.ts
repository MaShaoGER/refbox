import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { collectionItems, collections, prompts } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { hydrateCollections } from "@/lib/collections-service";
import { handleRouteError, jsonError } from "@/lib/http";
import { canViewPrompt } from "@/lib/permissions";
import { getPublicSiteSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";

const addItemSchema = z.object({
  promptId: z.string().trim().min(1, "缺少 promptId"),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const col = db.select().from(collections).where(eq(collections.id, id)).get();
    if (!col) {
      return jsonError("收藏夹不存在", 404, "NOT_FOUND");
    }
    if (col.ownerId !== auth.user.id && auth.user.role !== "ADMIN") {
      return jsonError("无权修改此收藏夹", 403, "FORBIDDEN");
    }

    const body = await request.json();
    const { promptId } = addItemSchema.parse(body);

    const promptRow = db.select().from(prompts).where(eq(prompts.id, promptId)).get();
    const site = getPublicSiteSettings();
    if (!promptRow || !canViewPrompt(auth.user, promptRow, site)) {
      return jsonError("参考条目不存在或无权查看", 404, "PROMPT_NOT_FOUND");
    }

    const now = Date.now();
    db.transaction((tx) => {
      tx.insert(collectionItems)
        .values({ collectionId: id, promptId, sortOrder: 0, addedAt: now })
        .onConflictDoNothing()
        .run();
      tx.update(collections).set({ updatedAt: now }).where(eq(collections.id, id)).run();
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const url = new URL(request.url);
    const promptId = (url.searchParams.get("promptId") || "").trim();
    if (!promptId) {
      return jsonError("缺少 promptId 参数", 400, "VALIDATION_ERROR");
    }

    const db = getDb();
    const col = db.select().from(collections).where(eq(collections.id, id)).get();
    if (!col) {
      return jsonError("收藏夹不存在", 404, "NOT_FOUND");
    }
    if (col.ownerId !== auth.user.id && auth.user.role !== "ADMIN") {
      return jsonError("无权修改此收藏夹", 403, "FORBIDDEN");
    }

    const now = Date.now();
    const updated = db.transaction((tx) => {
      tx.delete(collectionItems)
        .where(
          and(
            eq(collectionItems.collectionId, id),
            eq(collectionItems.promptId, promptId)
          )
        )
        .run();
      return tx.update(collections)
        .set({ updatedAt: now })
        .where(eq(collections.id, id))
        .returning()
        .get();
    });

    return NextResponse.json({
      ok: true,
      collection: updated ? hydrateCollections([updated], auth.user)[0] : null,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
