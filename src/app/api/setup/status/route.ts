import { NextResponse } from "next/server";
import { isInitialized } from "@/lib/settings";
import { handleRouteError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ initialized: isInitialized() });
  } catch (err) {
    return handleRouteError(err);
  }
}
