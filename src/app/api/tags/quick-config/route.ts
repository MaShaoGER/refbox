import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { getQuickTagsConfig } from "@/lib/quick-tags";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getCurrentUser();
    return NextResponse.json(getQuickTagsConfig(user), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
