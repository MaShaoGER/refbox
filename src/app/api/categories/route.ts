import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { prompts } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth";
import { buildPromptVisibilityWhere } from "@/lib/permissions";
import { listCategories } from "@/lib/categories";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    const visible = getDb().selectDistinct({ key: prompts.category }).from(prompts)
      .where(buildPromptVisibilityWhere(user)).orderBy(prompts.category).all();
    return NextResponse.json({ items: listCategories(false, visible.map(({ key }) => key)) }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
