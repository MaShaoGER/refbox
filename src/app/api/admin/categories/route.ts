import { NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp, logAudit, requireAdmin } from "@/lib/auth";
import { CategoryConflict, changeCategory, listCategories } from "@/lib/categories";
import { handleRouteError, jsonError } from "@/lib/http";

const key = z.string().trim().min(1).max(40)
  .refine((value) => !["ALL", "NONE", "__CUSTOM__"].includes(value) && !Object.hasOwn(Object.prototype, value), "此标识为系统保留值");
const appearance = {
  key,
  label: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
};
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ...appearance }),
  z.object({ action: z.literal("edit"), source: key, ...appearance }),
  z.object({ action: z.literal("merge"), sources: z.array(key).min(1).max(200), target: key }),
  z.object({ action: z.literal("move"), key, direction: z.union([z.literal(-1), z.literal(1)]) }),
]);

export async function GET() {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    return NextResponse.json({ items: listCategories(true) });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;
    const change = schema.parse(await request.json());
    const items = changeCategory(change);
    logAudit({
      actorId: auth.user.id,
      action: `admin.category_${change.action}`,
      targetType: "prompt_category",
      targetId: change.action === "merge" ? change.target : change.key,
      detail: change,
      ipAddress: getClientIp(request),
    });
    return NextResponse.json({ items });
  } catch (err) {
    if (err instanceof CategoryConflict) return jsonError(err.message, 409, "CATEGORY_CONFLICT");
    return handleRouteError(err);
  }
}
