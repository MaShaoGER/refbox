import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import {
  handleAiRouteError,
  testAiProviderSchema,
} from "@/lib/ai/route-schemas";
import { testAdHocAiProvider } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = testAiProviderSchema.parse(body);

    const result = await testAdHocAiProvider({
      scope: "GLOBAL",
      ownerId: null,
      input: parsed,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
