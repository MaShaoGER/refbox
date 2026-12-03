import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { collections } from "@/db/schema";
import { getClientIp, getCurrentUser, logAudit, requireUser } from "@/lib/auth";
import { getCollectionDetail, hydrateCollections } from "@/lib/collections-service";
import { handleRouteError, jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

const updateCollectionSchema = z.object({
  name: z.string().trim().min(1, "收藏夹名称不能为空").max(80).optional(),
  description: z.string().max(400).optional(),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const viewer = await getCurrentUser();
    const detail = getCollectionDetail(id, viewer);
    if (!detail) {
      return jsonError("收藏夹不存在或无权访问", 404, "NOT_FOUND");
    }
    return NextResponse.json(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { id } = await context.params;
    const db = getDb();
    const existing = db.select().from(collections).where(eq(collections.id, id)).get();
    if (!existing) {
      return jsonError("收藏夹不存在", 404, "NOT_FOUND");
    }
    if (existing.ownerId !== auth.user.id && auth.user.role !== "ADMIN") {
      return jsonError("无权编辑此收藏夹", 403, "FORBIDDEN");
    }

    const body = await request.json();
    const parsed = updateCollectionSchema.parse(body);

    db.update(collections)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description.trim() } : {}),
        ...(parsed.visibility !== undefined ? { visibility: parsed.visibility } : {}),
        updatedAt: Date.now(),
      })
      .where(eq(collections.id, id))
      .run();

    const updated = db.select().from(collections).where(eq(collections.id, id)).get()!;

    logAudit({
      actorId: auth.user.id,
      action: "collection.update",
      targetType: "collection",
      targetId: id,
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({
      collection: hydrateCollections([updated], auth.user)[0],
    });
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
    const db = getDb();
    const existing = db.select().from(collections).where(eq(collections.id, id)).get();
    if (!existing) {
      return jsonError("收藏夹不存在", 404, "NOT_FOUND");
    }
    if (existing.ownerId !== auth.user.id && auth.user.role !== "ADMIN") {
      return jsonError("无权删除此收藏夹", 403, "FORBIDDEN");
    }

    db.delete(collections).where(eq(collections.id, id)).run();

    logAudit({
      actorId: auth.user.id,
      action: "collection.delete",
      targetType: "collection",
      targetId: id,
      detail: { name: existing.name },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
