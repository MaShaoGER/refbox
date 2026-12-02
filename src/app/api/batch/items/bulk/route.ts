import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import {
  bulkUpdateBatchItems,
  deleteBatchItems,
} from "@/lib/batch/service";
import { handleRouteError, jsonError } from "@/lib/http";
import { hasPermission } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const bulkSchema = z.object({
  action: z.enum(["update", "delete"]).default("update"),
  ids: z.array(z.string().trim().min(1)).min(1).max(200),
  category: z.string().trim().min(1).max(40).optional(),
  visibility: z.enum(["PUBLIC", "AUTH_ONLY", "PRIVATE"]).optional(),
  isNsfw: z.boolean().optional(),
  addTags: z.array(z.string().trim()).max(20).optional(),
  removeTags: z.array(z.string().trim()).max(20).optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;
    if (!hasPermission(auth.user, "batchImport")) {
      return jsonError("当前账号无批量导入权限", 403, "PERMISSION_DENIED");
    }

    const body = await request.json();
    const data = bulkSchema.parse(body);

    if (data.action === "delete") {
      const res = await deleteBatchItems(auth.user, data.ids);
      return NextResponse.json(res);
    }

    const items = bulkUpdateBatchItems(auth.user, {
      ids: data.ids,
      category: data.category,
      visibility: data.visibility,
      isNsfw: data.isNsfw,
      addTags: data.addTags,
      removeTags: data.removeTags,
    });
    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}
