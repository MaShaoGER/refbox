import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireUser } from "@/lib/auth";
import {
  createCollectionForUser,
  listUserCollections,
} from "@/lib/collections-service";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

const createCollectionSchema = z.object({
  name: z.string().trim().min(1, "收藏夹名称不能为空").max(80, "名称最多 80 字"),
  description: z.string().max(400).optional().default(""),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional().default("PRIVATE"),
});

export async function GET(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const url = new URL(request.url);
    const promptId = (url.searchParams.get("promptId") || "").trim() || undefined;
    const items = listUserCollections(auth.user, promptId);

    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = createCollectionSchema.parse(body);
    const collection = createCollectionForUser(auth.user, parsed);

    logAudit({
      actorId: auth.user.id,
      action: "collection.create",
      targetType: "collection",
      targetId: collection.id,
      detail: { name: collection.name },
      ipAddress: getClientIp(request),
    });

    return NextResponse.json({ collection }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
