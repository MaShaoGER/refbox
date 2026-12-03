import { NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { requirePatAuth } from "@/lib/pat";
import { getUserQuotaSummary } from "@/lib/ai/service";
import { withV1ApiLogging } from "@/lib/runtime-logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withV1ApiLogging(request, async () => {
    try {
      const auth = await requirePatAuth(request);
      if (auth.error) return auth.error;

      return NextResponse.json({
        user: auth.user,
        token: {
          id: auth.pat.id,
          name: auth.pat.name,
          tokenPrefix: auth.pat.tokenPrefix,
          scopes: auth.pat.scopes,
          expiresAt: auth.pat.expiresAt,
        },
        quota: getUserQuotaSummary(auth.user),
      });
    } catch (err) {
      return handleRouteError(err);
    }
  });
}
