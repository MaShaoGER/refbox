import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { handleRouteError } from "@/lib/http";
import { getPublicSiteSettings, isInitialized } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const initialized = isInitialized();
    const user = initialized ? await getCurrentUser() : null;
    const site = getPublicSiteSettings();
    return NextResponse.json({ initialized, user, site });
  } catch (err) {
    return handleRouteError(err);
  }
}
