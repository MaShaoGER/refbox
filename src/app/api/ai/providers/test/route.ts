import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import {
  handleAiRouteError,
  testAiProviderSchema,
} from "@/lib/ai/route-schemas";
import { testAdHocAiProvider } from "@/lib/ai/service";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const body = await request.json();
    const parsed = testAiProviderSchema.parse(body);

    const result = await testAdHocAiProvider({
      scope: "USER",
      ownerId: auth.user.id,
      input: parsed,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleAiRouteError(err);
  }
}
